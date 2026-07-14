"""Legal document templates — built-in types and tenant-scoped custom templates."""
from __future__ import annotations

import io
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from src.agents.doc_type_specs import DOC_TYPE_TO_DATASET
from src.models.orm import SchemaRegistry
from src.services.document_generator import DOC_TYPE_LABELS
from src.services.extraction_datasets import resolve_field_path

_KIND = "legal_document_template"
_PLACEHOLDER = re.compile(r"\{\{\s*([^}]+?)\s*\}\}")
_DOCX_MAGIC = b"PK\x03\x04"
_MAX_DOCX_BYTES = 10 * 1024 * 1024


def _docx_storage_key(tenant_id: uuid.UUID, template_id: uuid.UUID) -> str:
    return f"templates/{tenant_id}/{template_id}/template.docx"


def _validate_docx_bytes(data: bytes, filename: str) -> None:
    if not filename.lower().endswith(".docx"):
        raise ValueError("Only .docx Word templates are supported")
    if len(data) > _MAX_DOCX_BYTES:
        raise ValueError("Word template exceeds 10 MB limit")
    if not data.startswith(_DOCX_MAGIC):
        raise ValueError("Invalid Word document file")


def extract_docx_text(data: bytes) -> str:
    """Extract plain text from a .docx file for preview and compliance checks."""
    import io

    try:
        from docx import Document

        doc = Document(io.BytesIO(data))
        parts: list[str] = []
        for para in doc.paragraphs:
            if para.text.strip():
                parts.append(para.text)
        for table in doc.tables:
            for row in table.rows:
                for cell in row.cells:
                    if cell.text.strip():
                        parts.append(cell.text)
        return "\n".join(parts)
    except Exception:
        return ""


def extract_docx_placeholder_keys(data: bytes) -> list[str]:
    """Unique docxtpl keys found in Word body (paragraphs and tables)."""
    text = extract_docx_text(data)
    keys: list[str] = []
    seen: set[str] = set()
    for match in _PLACEHOLDER.finditer(text):
        raw = match.group(1).strip()
        key = raw.replace(".", "_").replace(" ", "_")
        if key and key not in seen:
            seen.add(key)
            keys.append(key)
    return keys


_BUILTIN_DOCX_CACHE: dict[str, bytes] = {}

_BUILTIN_DOC_TYPES = [
    "supply_contract",
    "service_contract",
    "lease_contract",
    "framework_agreement",
    "work_contract",
    "agency_agreement",
    "poa",
    "charter",
    "registration_certificate",
]


def _builtin_docx_filename(doc_type: str) -> str:
    return f"{doc_type.replace('_', '-')}.docx"


def _builtin_docx_storage_key(doc_type: str) -> str:
    return f"builtin:{doc_type}"


def _default_body_template(doc_type: str) -> str:
    return DEFAULT_BODY_TEMPLATES.get(
        doc_type,
        (
            f"Договор: {DOC_TYPE_LABELS.get(doc_type, doc_type)}\n\n"
            "{{parties[role=seller].legal_name}} — {{parties[role=buyer].legal_name}}"
        ),
    )


def body_template_text_to_docx(body_template: str, dataset_id: str) -> bytes:
    """Convert a plain-text template with {{field.path}} placeholders into a Word document."""
    from docx import Document

    from src.services.docxtpl_context import field_path_to_docxtpl_key

    doc = Document()

    def convert_placeholders(line: str) -> str:
        def repl(match: re.Match[str]) -> str:
            path = match.group(1).strip()
            key = field_path_to_docxtpl_key(path, dataset_id=dataset_id)
            return f"{{{{ {key} }}}}"

        return _PLACEHOLDER.sub(repl, line)

    for line in body_template.splitlines():
        converted = convert_placeholders(line)
        if not converted.strip():
            doc.add_paragraph("")
            continue
        if line == line.strip() and line.isupper() and len(line) < 120:
            doc.add_heading(converted, level=0)
        else:
            doc.add_paragraph(converted)

    buffer = io.BytesIO()
    doc.save(buffer)
    from src.services.docx_placeholders import highlight_placeholder_runs

    return highlight_placeholder_runs(buffer.getvalue())[0]


def get_builtin_docx_bytes(doc_type: str) -> bytes:
    """Return cached Word bytes for a built-in legal template."""
    if doc_type in _BUILTIN_DOCX_CACHE:
        return _BUILTIN_DOCX_CACHE[doc_type]
    dataset_id = DOC_TYPE_TO_DATASET.get(doc_type, "legal_trade_contract")
    body = _default_body_template(doc_type)
    data = body_template_text_to_docx(body, dataset_id)
    _BUILTIN_DOCX_CACHE[doc_type] = data
    return data


def export_builtin_template_files(directory: str | Path) -> dict[str, Path]:
    """Write all built-in legal templates as .docx files to the given directory."""
    root = Path(directory)
    root.mkdir(parents=True, exist_ok=True)
    written: dict[str, Path] = {}
    for doc_type in _BUILTIN_DOC_TYPES:
        path = root / _builtin_docx_filename(doc_type)
        path.write_bytes(get_builtin_docx_bytes(doc_type))
        written[doc_type] = path
    return written


def make_starter_docx(doc_type: str) -> bytes:
    """Word template with docxtpl placeholders for the given document type."""
    return get_builtin_docx_bytes(doc_type)


def _append_yellow_placeholder_line(doc, *parts: str) -> None:
    from docx.enum.text import WD_COLOR_INDEX

    paragraph = doc.add_paragraph()
    for part in parts:
        if part.strip().startswith("{{") and part.strip().endswith("}}"):
            run = paragraph.add_run(part)
            run.font.highlight_color = WD_COLOR_INDEX.YELLOW
        else:
            paragraph.add_run(part)


def docx_template_compliance(
    *,
    body_text: str,
    placeholder_keys: list[str],
    dataset_id: str,
) -> dict[str, Any]:
    from src.services.docxtpl_context import field_path_to_docxtpl_key, placeholder_keys_for_path
    from src.services.extraction_datasets import load_dataset

    try:
        dataset = load_dataset(dataset_id)
    except FileNotFoundError:
        return {
            "score_pct": 0,
            "covered_fields": 0,
            "total_fields": 0,
            "missing_fields": [],
            "found_placeholders": placeholder_keys,
            "is_compliant": False,
        }

    found = set(placeholder_keys)
    haystack = body_text or ""

    required_paths: list[str] = []
    recommended_paths: list[str] = []
    for section in dataset.get("sections", []):
        for field in section.get("fields", []):
            path = field.get("path")
            if not path:
                continue
            if field.get("priority") == "required":
                required_paths.append(path)
            elif field.get("priority") == "recommended":
                recommended_paths.append(path)

    def path_covered(path: str) -> bool:
        keys = placeholder_keys_for_path(path, dataset_id=dataset_id)
        for key in keys:
            if key in found or key in haystack:
                return True
            token = f"{{{{ {key} }}}}"
            if token.replace(" ", "") in haystack.replace(" ", ""):
                return True
        return False

    covered = sum(1 for path in required_paths if path_covered(path))
    missing = [path for path in required_paths if not path_covered(path)]
    total = len(required_paths) or 1

    rec_covered = sum(1 for path in recommended_paths if path_covered(path))

    return {
        "dataset_id": dataset_id,
        "score_pct": round(100 * covered / total, 1),
        "covered_fields": covered,
        "total_fields": total,
        "missing_fields": missing,
        "recommended_covered": rec_covered,
        "recommended_total": len(recommended_paths),
        "found_placeholders": placeholder_keys,
        "is_compliant": covered == total and total > 0,
    }

DEFAULT_BODY_TEMPLATES: dict[str, str] = {
    "supply_contract": """ДОГОВОР ПОСТАВКИ № {{admin.contract_id}}

г. ____________  «{{admin.signing_date}}»

{{parties[role=seller].legal_name}}, именуемое в дальнейшем «Продавец», в лице {{parties[role=seller].signatory_name}}, с одной стороны, и
{{parties[role=buyer].legal_name}}, именуемое в дальнейшем «Покупатель», в лице {{parties[role=buyer].signatory_name}}, с другой стороны,
заключили настоящий договор о нижеследующем:

1. Предмет договора
Продавец обязуется поставить, а Покупатель принять и оплатить товар в соответствии со спецификацией.

2. Цена, НДС и расчёты
Расчёты производятся в валюте: {{financial.currency}}.
{% if construct_vat_mode == 'with_vat' %}
Стоимость товара по настоящему договору указывается с учётом налога на добавленную стоимость (НДС).
{% elif construct_vat_mode == 'without_vat' %}
Стоимость товара по настоящему договору указывается без учёта НДС.
{% elif construct_vat_mode == 'exempt' %}
Поставка товара по настоящему договору не облагается НДС.
{% elif construct_vat_mode == 'vat_on_top' %}
Цены в договоре указаны без учёта НДС; НДС начисляется дополнительно по ставке, установленной законодательством.
{% else %}
Условия налогообложения определяются действующим законодательством Республики Казахстан.
{% endif %}
{% if construct_payment_terms == 'full_prepay' %}
Оплата производится в размере 100% предоплаты до передачи товара Покупателю.
{% elif construct_payment_terms == 'partial_prepay' %}
Оплата производится частично в виде аванса до передачи товара и окончательным расчётом после приёмки товара.
{% elif construct_payment_terms == 'post_delivery' %}
Оплата производится в полном объёме после приёмки товара Покупателем.
{% elif construct_payment_terms == 'installment' %}
Оплата производится в рассрочку после приёмки товара на условиях, согласованных сторонами.
{% endif %}
{% if construct_payment_method == 'bank' %}
Расчёты осуществляются в безналичном порядке путём перечисления денег на расчётный счёт.
{% elif construct_payment_method == 'cash' %}
Расчёты осуществляются наличными денежными средствами.
{% elif construct_payment_method == 'any' %}
Расчёты могут осуществляться любым способом, не запрещённым законодательством.
{% endif %}

3. Ответственность сторон
{% if construct_liability_mode == 'percent' %}
За неисполнение или ненадлежащее исполнение обязательств стороны несут ответственность в виде неустойки в размере, определённом процентом от стоимости неисполненного обязательства.
{% elif construct_liability_mode == 'fixed' %}
За неисполнение или ненадлежащее исполнение обязательств стороны несут ответственность в виде неустойки в твёрдой денежной сумме.
{% else %}
Ответственность сторон определяется в соответствии с действующим законодательством Республики Казахстан.
{% endif %}

4. Форс-мажор
{% if construct_force_majeure_mode == 'detailed' %}
Стороны освобождаются от ответственности за частичное или полное неисполнение обязательств, если оно явилось следствием обстоятельств непреодолимой силы, перечень и порядок которых определены настоящим договором.
{% else %}
Обстоятельства непреодолимой силы и освобождение от ответственности определяются в соответствии с законодательством Республики Казахстан.
{% endif %}

5. Разрешение споров
{% if construct_pretrial_required == 'yes' %}
Споры подлежат обязательному досудебному урегулированию путём направления письменной претензии.
{% else %}
Стороны вправе обращаться в суд без обязательного соблюдения досудебного порядка, если иное не предусмотрено законом.
{% endif %}

6. Конфиденциальность
{% if construct_confidentiality == 'yes' %}
Стороны обязуются не разглашать конфиденциальную информацию, полученную в связи с исполнением настоящего договора.
{% else %}
Отдельные условия о конфиденциальности настоящим договором не устанавливаются.
{% endif %}

7. Срок действия
{% if construct_contract_term == 'fixed_date' %}
Договор действует до {{ construct_contract_end_date }} включительно.
{% else %}
Договор действует до полного исполнения сторонами своих обязательств.
{% endif %}

ПОДПИСИ СТОРОН:

Продавец: _________________          Покупатель: _________________""",
    "service_contract": """ДОГОВОР ОКАЗАНИЯ УСЛУГ № {{admin.contract_id}}

г. ____________  «{{admin.signing_date}}»

Исполнитель: {{parties[role=seller].legal_name}}
Заказчик: {{parties[role=buyer].legal_name}}

1. Предмет договора
Исполнитель обязуется оказать услуги, а Заказчик принять и оплатить их.

2. Стоимость услуг
Расчёты в валюте: {{financial.currency}}.

ПОДПИСИ СТОРОН:

Исполнитель: _________________       Заказчик: _________________""",
    "lease_contract": """ДОГОВОР АРЕНДЫ № {{admin.contract_id}}

г. ____________  «{{admin.signing_date}}»

Арендодатель: {{parties[role=seller].legal_name}}
Арендатор: {{parties[role=buyer].legal_name}}

1. Предмет аренды
Арендодатель передаёт, а Арендатор принимает во временное владение и пользование имущество.

2. Арендная плата
Расчёты в валюте: {{financial.currency}}.

ПОДПИСИ СТОРОН:

Арендодатель: _________________      Арендатор: _________________""",
    "framework_agreement": """РАМОЧНЫЙ ДОГОВОР № {{admin.contract_id}}

г. ____________  «{{admin.signing_date}}»

{{parties[role=seller].legal_name}}, именуемое в дальнейшем «Сторона 1», и
{{parties[role=buyer].legal_name}}, именуемое в дальнейшем «Сторона 2»,
заключили настоящий рамочный договор о нижеследующем:

1. Предмет рамочного договора
Стороны обязуются в течение срока действия договора заключать отдельные соглашения (спецификации) на поставку товаров, оказание услуг или выполнение работ.

2. Порядок заключения сделок
Условия каждой сделки определяются в спецификации, подписываемой обеими сторонами.

3. Расчёты
Расчёты производятся в валюте: {{financial.currency}}.

ПОДПИСИ СТОРОН:

Сторона 1: _________________          Сторона 2: _________________""",
    "work_contract": """ДОГОВОР ПОДРЯДА № {{admin.contract_id}}

г. ____________  «{{admin.signing_date}}»

Подрядчик: {{parties[role=seller].legal_name}}
Заказчик: {{parties[role=buyer].legal_name}}

1. Предмет договора
Подрядчик обязуется выполнить работы, а Заказчик принять и оплатить их.

2. Стоимость работ
Расчёты в валюте: {{financial.currency}}.

3. Сроки выполнения
Сроки выполнения работ определяются в приложениях к настоящему договору.

ПОДПИСИ СТОРОН:

Подрядчик: _________________         Заказчик: _________________""",
    "agency_agreement": """АГЕНТСКИЙ ДОГОВОР № {{admin.contract_id}}

г. ____________  «{{admin.signing_date}}»

Принципал: {{parties[role=seller].legal_name}}
Агент: {{parties[role=buyer].legal_name}}

1. Предмет договора
Принципал поручает, а Агент обязуется за вознаграждение совершать от имени и за счёт Принципала юридические и иные действия.

2. Вознаграждение агента
Размер вознаграждения и порядок расчётов определяются в валюте: {{financial.currency}}.

ПОДПИСИ СТОРОН:

Принципал: _________________         Агент: _________________""",
    "poa": """ДОВЕРЕННОСТЬ

г. ____________  «{{admin.signing_date}}»

{{parties[role=principal].legal_name}} настоящей доверенностью уполномочивает {{parties[role=agent].legal_name}}
представлять интересы доверителя и совершать от его имени следующие действия:
___________________________________________________________________________

Доверенность выдана сроком на _____________ без права передоверия.

Подпись доверителя: _________________""",
    "charter": """УСТАВ
{{parties[role=company].legal_name}}

1. Общие положения
Настоящий устав определяет правовой статус, цели, предмет деятельности и порядок управления обществом.

2. Наименование и местонахождение
Полное наименование: {{parties[role=company].legal_name}}
Юридический адрес: {{parties[role=company].legal_address}}""",
    "registration_certificate": """СВИДЕТЕЛЬСТВО О РЕГИСТРАЦИИ

Наименование: {{parties[role=company].legal_name}}
БИН: {{parties[role=company].bin}}
Дата регистрации: {{admin.signing_date}}

Настоящим подтверждается государственная регистрация юридического лица.""",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _builtin_templates() -> list[dict[str, Any]]:
    result = []
    for doc_type in _BUILTIN_DOC_TYPES:
        dataset_id = DOC_TYPE_TO_DATASET.get(doc_type)
        result.append({
            "id": f"builtin:{doc_type}",
            "title": DOC_TYPE_LABELS.get(doc_type, doc_type.replace("_", " ").title()),
            "description": "Встроенный шаблон",
            "doc_type": doc_type,
            "dataset_id": dataset_id,
            "body_template": _default_body_template(doc_type),
            "template_format": "docx",
            "docx_filename": _builtin_docx_filename(doc_type),
            "docx_storage_key": _builtin_docx_storage_key(doc_type),
            "is_builtin": True,
            "tenant_id": None,
            "created_at": None,
            "updated_at": None,
        })
    return result


def resolve_template_dataset_id(tpl: dict[str, Any]) -> str:
    from src.agents.doc_type_specs import DOC_TYPE_TO_DATASET

    doc_type = tpl.get("doc_type")
    if isinstance(doc_type, str) and doc_type in DOC_TYPE_TO_DATASET:
        return DOC_TYPE_TO_DATASET[doc_type]
    stored = tpl.get("dataset_id")
    if isinstance(stored, str) and stored:
        return stored
    return "legal_trade_contract"


def _entry_to_template(entry: SchemaRegistry) -> dict[str, Any]:
    spec = entry.schema_json or {}
    return {
        "id": str(entry.id),
        "title": spec.get("title") or entry.schema_name,
        "description": spec.get("description"),
        "doc_type": spec.get("doc_type"),
        "dataset_id": spec.get("dataset_id"),
        "body_template": spec.get("body_template", ""),
        "template_format": spec.get("template_format", "text"),
        "docx_filename": spec.get("docx_filename"),
        "docx_storage_key": spec.get("docx_storage_key"),
        "is_builtin": False,
        "tenant_id": str(entry.tenant_id) if entry.tenant_id else None,
        "created_at": str(entry.created_at) if entry.created_at else None,
        "updated_at": spec.get("updated_at"),
    }


def _resolve_placeholder(fields: dict[str, Any], path: str) -> str:
    path = path.strip()
    if not path:
        return ""
    if "." in path or "[" in path:
        val = resolve_field_path(fields, path)
    else:
        val = fields.get(path)
    if val is None or val == "":
        return "___________"
    if isinstance(val, (dict, list)):
        return "___________"
    return str(val)


def render_template_body(body_template: str, fields: dict[str, Any]) -> str:
    if not body_template.strip():
        return ""

    def repl(match: re.Match[str]) -> str:
        return _resolve_placeholder(fields, match.group(1))

    return _PLACEHOLDER.sub(repl, body_template)


def get_template_body(
    db: Session,
    template_id: str | None,
    doc_type: str,
    fields: dict[str, Any],
) -> str | None:
    if not template_id:
        return None
    tpl = get_template(db, template_id, fields.get("_tenant_id"))
    if not tpl:
        return None
    return render_template_body(tpl.get("body_template", ""), fields)


def resolve_template_id_for_doc_type(
    db: Session,
    tenant_id: uuid.UUID,
    doc_type: str,
    preferred: str | None = None,
) -> str | None:
    if preferred:
        tpl = get_template(db, preferred, tenant_id)
        if tpl and tpl.get("doc_type") == doc_type:
            return preferred
    matching = [tpl for tpl in list_templates(db, tenant_id) if tpl.get("doc_type") == doc_type]
    docx = [tpl for tpl in matching if tpl.get("template_format") == "docx" and not tpl.get("is_builtin")]
    if docx:
        return docx[0]["id"]
    custom = [tpl for tpl in matching if not tpl.get("is_builtin")]
    if custom:
        return custom[0]["id"]
    builtin_docx = [tpl for tpl in matching if tpl.get("is_builtin") and tpl.get("template_format") == "docx"]
    if builtin_docx:
        return builtin_docx[0]["id"]
    return None


def list_templates(db: Session, tenant_id: uuid.UUID | None = None) -> list[dict[str, Any]]:
    q = db.query(SchemaRegistry).filter(
        SchemaRegistry.category == "legal",
        SchemaRegistry.is_active.is_(True),
    )
    rows = q.all()
    custom = [
        _entry_to_template(row)
        for row in rows
        if (row.schema_json or {}).get("kind") == _KIND
        and (row.tenant_id is None or tenant_id is None or row.tenant_id == tenant_id)
    ]
    merged: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for tpl in _builtin_templates() + custom:
        tid = str(tpl.get("id") or "")
        if not tid or tid in seen_ids:
            continue
        seen_ids.add(tid)
        merged.append(tpl)
    return merged


def get_template(
    db: Session,
    template_id: str | uuid.UUID,
    tenant_id: uuid.UUID | str | None = None,
) -> dict[str, Any] | None:
    if isinstance(template_id, uuid.UUID):
        template_id = str(template_id)
    elif not isinstance(template_id, str):
        template_id = str(template_id)
    if template_id.startswith("builtin:"):
        for tpl in _builtin_templates():
            if tpl["id"] == template_id:
                return tpl
        return None

    try:
        tid = uuid.UUID(template_id)
    except ValueError:
        return None

    entry = db.query(SchemaRegistry).filter(SchemaRegistry.id == tid).first()
    if not entry or (entry.schema_json or {}).get("kind") != _KIND:
        return None
    if entry.tenant_id and tenant_id and entry.tenant_id != uuid.UUID(str(tenant_id)):
        return None
    return _entry_to_template(entry)


def create_template(
    db: Session,
    tenant_id: uuid.UUID,
    *,
    title: str,
    doc_type: str,
    body_template: str = "",
    description: str | None = None,
    dataset_id: str | None = None,
    template_format: str = "text",
    docx_filename: str | None = None,
    docx_storage_key: str | None = None,
) -> dict[str, Any]:
    if doc_type not in DOC_TYPE_TO_DATASET:
        raise ValueError(f"Unsupported doc_type for legal template: {doc_type}")
    fmt = (template_format or "text").lower()
    if fmt not in ("text", "docx"):
        raise ValueError("template_format must be 'text' or 'docx'")
    if fmt == "text" and not body_template.strip():
        raise ValueError("body_template is required for text templates")
    if fmt == "docx" and not docx_storage_key:
        raise ValueError("Word template file is required")
    resolved_dataset = dataset_id or DOC_TYPE_TO_DATASET[doc_type]
    now = _now_iso()
    spec = {
        "kind": _KIND,
        "title": title.strip(),
        "description": description,
        "doc_type": doc_type,
        "dataset_id": resolved_dataset,
        "body_template": body_template,
        "template_format": fmt,
        "docx_filename": docx_filename,
        "docx_storage_key": docx_storage_key,
        "updated_at": now,
    }
    entry = SchemaRegistry(
        tenant_id=tenant_id,
        category="legal",
        schema_name=f"legal_tpl_{uuid.uuid4().hex[:12]}",
        schema_json=spec,
        version=1,
        is_active=True,
    )
    db.add(entry)
    db.flush()
    return _entry_to_template(entry)


def update_template(
    db: Session,
    template_id: uuid.UUID,
    tenant_id: uuid.UUID,
    *,
    title: str | None = None,
    doc_type: str | None = None,
    body_template: str | None = None,
    description: str | None = None,
    dataset_id: str | None = None,
) -> dict[str, Any]:
    entry = db.query(SchemaRegistry).filter(
        SchemaRegistry.id == template_id,
        SchemaRegistry.tenant_id == tenant_id,
    ).first()
    if not entry or (entry.schema_json or {}).get("kind") != _KIND:
        raise ValueError("Template not found")
    spec = dict(entry.schema_json or {})
    if title is not None:
        spec["title"] = title.strip()
    if description is not None:
        spec["description"] = description
    if doc_type is not None:
        if doc_type not in DOC_TYPE_TO_DATASET:
            raise ValueError(f"Unsupported doc_type: {doc_type}")
        spec["doc_type"] = doc_type
        if dataset_id is None:
            spec["dataset_id"] = DOC_TYPE_TO_DATASET[doc_type]
    if dataset_id is not None:
        spec["dataset_id"] = dataset_id
    if body_template is not None:
        spec["body_template"] = body_template
    spec["updated_at"] = _now_iso()
    entry.schema_json = spec
    db.flush()
    return _entry_to_template(entry)


def delete_template(db: Session, template_id: uuid.UUID, tenant_id: uuid.UUID) -> None:
    entry = db.query(SchemaRegistry).filter(
        SchemaRegistry.id == template_id,
        SchemaRegistry.tenant_id == tenant_id,
    ).first()
    if not entry or (entry.schema_json or {}).get("kind") != _KIND:
        raise ValueError("Template not found")
    entry.is_active = False
    db.flush()


def get_template_docx_bytes(
    db: Session,
    template_id: str | uuid.UUID,
    tenant_id: uuid.UUID | str | None = None,
) -> bytes | None:
    tpl = get_template(db, template_id, tenant_id)
    if not tpl or tpl.get("template_format") != "docx":
        return None
    if tpl.get("is_builtin"):
        doc_type = tpl.get("doc_type")
        return get_builtin_docx_bytes(doc_type) if isinstance(doc_type, str) else None
    key = tpl.get("docx_storage_key")
    if not key:
        return None
    from src.services.storage import storage

    return storage.download(key)


def create_template_with_docx(
    db: Session,
    tenant_id: uuid.UUID,
    *,
    title: str,
    doc_type: str,
    file_data: bytes,
    filename: str,
    description: str | None = None,
    dataset_id: str | None = None,
) -> dict[str, Any]:
    _validate_docx_bytes(file_data, filename)
    body_text = extract_docx_text(file_data)
    entry_id = uuid.uuid4()
    storage_key = _docx_storage_key(tenant_id, entry_id)
    from src.services.storage import storage

    storage.upload(
        file_data,
        storage_key,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    if doc_type not in DOC_TYPE_TO_DATASET:
        raise ValueError(f"Unsupported doc_type for legal template: {doc_type}")
    resolved_dataset = dataset_id or DOC_TYPE_TO_DATASET[doc_type]
    now = _now_iso()
    spec = {
        "kind": _KIND,
        "title": title.strip(),
        "description": description,
        "doc_type": doc_type,
        "dataset_id": resolved_dataset,
        "body_template": body_text,
        "template_format": "docx",
        "docx_filename": filename,
        "docx_storage_key": storage_key,
        "updated_at": now,
    }
    entry = SchemaRegistry(
        id=entry_id,
        tenant_id=tenant_id,
        category="legal",
        schema_name=f"legal_tpl_{uuid.uuid4().hex[:12]}",
        schema_json=spec,
        version=1,
        is_active=True,
    )
    db.add(entry)
    db.flush()
    return _entry_to_template(entry)


def template_onlyoffice_session_key(file_data: bytes, template_id: uuid.UUID | str) -> str:
    import hashlib

    if file_data:
        return hashlib.sha256(file_data).hexdigest()[:32]
    return hashlib.sha256(str(template_id).encode()).hexdigest()[:32]


def set_template_onlyoffice_session_key(
    db: Session,
    template_id: uuid.UUID,
    tenant_id: uuid.UUID,
    session_key: str,
) -> None:
    entry = db.query(SchemaRegistry).filter(
        SchemaRegistry.id == template_id,
        SchemaRegistry.tenant_id == tenant_id,
    ).first()
    if not entry or (entry.schema_json or {}).get("kind") != _KIND:
        raise ValueError("Template not found")
    spec = dict(entry.schema_json or {})
    spec["onlyoffice_session_key"] = session_key
    entry.schema_json = spec
    db.flush()


def upload_template_docx(
    db: Session,
    template_id: uuid.UUID,
    tenant_id: uuid.UUID,
    file_data: bytes,
    filename: str,
) -> dict[str, Any]:
    _validate_docx_bytes(file_data, filename)
    entry = db.query(SchemaRegistry).filter(
        SchemaRegistry.id == template_id,
        SchemaRegistry.tenant_id == tenant_id,
    ).first()
    if not entry or (entry.schema_json or {}).get("kind") != _KIND:
        raise ValueError("Template not found")
    storage_key = _docx_storage_key(tenant_id, template_id)
    from src.services.storage import storage

    storage.upload(
        file_data,
        storage_key,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    spec = dict(entry.schema_json or {})
    spec["template_format"] = "docx"
    spec["docx_filename"] = filename
    spec["docx_storage_key"] = storage_key
    spec["body_template"] = extract_docx_text(file_data)
    spec["onlyoffice_session_key"] = template_onlyoffice_session_key(file_data, template_id)
    spec["updated_at"] = _now_iso()
    entry.schema_json = spec
    db.flush()
    return _entry_to_template(entry)
