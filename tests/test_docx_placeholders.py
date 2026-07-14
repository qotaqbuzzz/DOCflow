"""Tests for docx placeholder insertion and highlighting."""
import io

from docx import Document

from src.agents.placeholder_agent import run_placeholder_agent
from src.services.docx_placeholders import (
    highlight_placeholder_runs,
    highlight_text_spans,
    insert_placeholder_lines,
    insert_placeholders_inline,
    path_to_placeholder_token,
    replace_text_with_placeholders,
)
from src.services.docx_placeholder_scanner import scan_replacements_rules
from src.services.docx_text_match import locate_text_in_docx
from src.services.legal_templates import extract_docx_placeholder_keys, extract_docx_text


def _minimal_docx(text: str) -> bytes:
    doc = Document()
    doc.add_paragraph(text)
    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def test_path_to_placeholder_token():
    assert path_to_placeholder_token("admin.contract_id") == "{{ номер_договора }}"
    assert path_to_placeholder_token("parties[role=buyer].legal_name") == "{{ покупатель }}"


def test_highlight_existing_placeholders():
    raw = _minimal_docx("Договор № {{ номер_договора }} от {{ дата_подписания }}")
    updated, highlighted = highlight_placeholder_runs(raw)
    assert "номер_договора" in highlighted
    assert "дата_подписания" in highlighted
    keys = extract_docx_placeholder_keys(updated)
    assert "номер_договора" in keys


def test_highlight_text_spans_marks_literal_values():
    raw = _minimal_docx("ДОГОВОР № BTQA-0025-BV-0007\nПродавец: ТОО «Агро Казахстан»")
    updated, highlighted = highlight_text_spans(
        raw,
        ["BTQA-0025-BV-0007", "ТОО «Агро Казахстан»"],
    )
    assert "BTQA-0025-BV-0007" in highlighted
    assert "ТОО «Агро Казахстан»" in highlighted
    assert extract_docx_text(updated) == extract_docx_text(raw)


def test_placeholder_agent_highlight_mode_with_texts():
    raw = _minimal_docx("ДОГОВОР № 45/2024\nПродавец: ТОО «Агро Казахстан»")
    updated, report = run_placeholder_agent(
        raw,
        dataset_id="legal_trade_contract",
        mode="highlight",
        texts=["45/2024", "ТОО «Агро Казахстан»"],
    )
    assert report["highlighted_texts"]
    assert "45/2024" in report["highlighted_texts"]
    assert extract_docx_text(updated) == extract_docx_text(raw)


def test_insert_placeholder_lines_appends_yellow_tokens():
    raw = _minimal_docx("Текст договора")
    updated, inserted = insert_placeholder_lines(
        raw,
        [("parties[role=buyer].legal_name", "Покупатель")],
    )
    assert "покупатель" in inserted
    keys = extract_docx_placeholder_keys(updated)
    assert "покупатель" in keys


def test_insert_inline_in_document_body():
    raw = _minimal_docx("ДОГОВОР ПОСТАВКИ № _____________\nПродавец: _____________\nПокупатель: _____________")
    updated, inserted = insert_placeholders_inline(
        raw,
        [
            ("admin.contract_id", None),
            ("parties[role=seller].legal_name", None),
            ("parties[role=buyer].legal_name", None),
        ],
    )
    assert "номер_договора" in inserted
    assert "продавец" in inserted
    assert "покупатель" in inserted
    text = extract_docx_text(updated)
    assert "Плейсхолдеры автозаполнения" not in text


def test_locate_text_in_docx_fuzzy():
    raw = _minimal_docx("Продавец: ТОО «Агро  Казахстан»")
    match = locate_text_in_docx(raw, "ТОО «Агро Казахстан»")
    assert match.found
    assert "Агро" in match.resolved_find


def test_scan_finds_total_quantity_after_commodity_context():
    text = (
        "ДОГОВОР ПОСТАВКИ № 45/2024\n"
        "Товарная группа: Зерновые\n"
        "Общее количество Товара составляет 212,386 (Двести тонн) метрических тонн\n"
    )
    replacements = scan_replacements_rules(text, existing_keys=set())
    paths = {p for p, _, _, _ in replacements}
    assert "total_quantity" in paths
    qty = next(v for p, v, _, _ in replacements if p == "total_quantity")
    assert "212" in qty


def test_path_to_placeholder_token_total_quantity():
    assert path_to_placeholder_token("total_quantity") == "{{ кол_во }}"


def test_normalize_docx_placeholder_keys_rewrites_legacy_en():
    from src.services.docx_placeholders import normalize_docx_placeholder_keys

    raw = _minimal_docx(
        "{{ content }}\n"
        "Продавец: {{ party_seller_legal_name }}\n"
        "№ {{ admin_contract_id }} от {{ admin_signing_date }}"
    )
    updated, renamed, removed = normalize_docx_placeholder_keys(raw)
    keys = extract_docx_placeholder_keys(updated)
    assert "content" not in keys
    assert "party_seller_legal_name" not in keys
    assert "admin_contract_id" not in keys
    assert "продавец" in keys
    assert "номер_договора" in keys
    assert "дата_подписания" in keys
    assert removed == ["content"]
    assert any("admin_contract_id" in item for item in renamed)


def test_remove_opf_placeholders_strips_tokens_and_boxes():
    import io

    from docx import Document
    from src.services.docx_placeholders import apply_field_highlight_boxes, remove_opf_placeholders

    raw = _minimal_docx("Продавец: {{ ОПФ_продавца }} {{ Наименование_продавца }}")
    with_boxes = apply_field_highlight_boxes(raw, field_values=[])
    cleaned = remove_opf_placeholders(with_boxes)
    xml = Document(io.BytesIO(cleaned)).paragraphs[0]._p.xml
    assert "ОПФ" not in xml


def test_render_docx_skips_opf_boxes():
    import io

    from docx import Document
    from src.services.template_renderer import _render_docxtpl

    doc = Document()
    doc.add_paragraph("{{ ОПФ_продавца }} {{ Наименование_продавца }}")
    buf = io.BytesIO()
    doc.save(buf)
    out = _render_docxtpl(buf.getvalue(), {
        "doc_type": "supply_contract",
        "_dataset_id": "legal_supply_contract",
        "parties": [{"role": "seller", "legal_name": "ТОО Grainox"}],
    })
    assert out
    xml = Document(io.BytesIO(out)).paragraphs[0]._p.xml
    assert "ОПФ" not in xml
    assert "Grainox" in xml
    assert "ТОО" in xml


def test_validate_find_rejects_bad_llm_spans():
    from src.services.docx_placeholder_scanner import validate_find_for_path

    labels = {"parties[role=buyer].bin": "БИН покупателя", "financial.incoterms": "Инкотермс"}
    assert not validate_find_for_path("financial.incoterms", "Элеватор", labels=labels)
    assert not validate_find_for_path("parties[role=buyer].bin", "KZ838562203232936900", labels=labels)
    assert not validate_find_for_path("parties[role=buyer].bin", "БИН", labels=labels)
    assert not validate_find_for_path("parties[role=buyer].contact_email", "e-mail:", labels=labels)
    assert not validate_find_for_path("financial.currency", "тенге", labels=labels)
    assert validate_find_for_path("parties[role=seller].bin", "0708 4000 2826", labels=labels)
    assert validate_find_for_path("parties[role=buyer].bin", "220740001781", labels=labels)
    assert validate_find_for_path("financial.currency", "KZT", labels=labels)
    assert validate_find_for_path("financial.incoterms", "FCA", labels=labels)


def test_scan_replacements_rules_finds_party_names():
    text = (
        "ДОГОВОР ПОСТАВКИ № 45/2024\n"
        "г. Алматы «15» января 2025 г.\n"
        "Продавец: ТОО «Агро Казахстан»\n"
        "Покупатель: ТОО «Покупатель KZ»\n"
        "Договор действует до 31.12.2025"
    )
    replacements = scan_replacements_rules(text, existing_keys=set())
    paths = {p for p, _, _, _ in replacements}
    assert "admin.contract_id" in paths
    assert "parties[role=seller].legal_name" in paths
    assert "parties[role=buyer].legal_name" in paths
    assert "lifecycle.expiration_date" in paths


def test_replace_text_with_placeholders_in_docx():
    raw = _minimal_docx(
        "ДОГОВОР № 45/2024\n"
        "Продавец: ТОО «Агро Казахстан»\n"
        "Покупатель: ТОО «Покупатель KZ»"
    )
    updated, inserted, failed = replace_text_with_placeholders(
        raw,
        [
            ("admin.contract_id", "45/2024"),
            ("parties[role=seller].legal_name", "ТОО «Агро Казахстан»"),
            ("parties[role=buyer].legal_name", "ТОО «Покупатель KZ»"),
        ],
    )
    assert "номер_договора" in inserted
    assert "продавец" in inserted
    assert "покупатель" in inserted
    text = extract_docx_text(updated)
    assert "45/2024" not in text
    assert "Агро Казахстан" not in text
    assert "номер_договора" in extract_docx_placeholder_keys(updated)


def test_build_placeholder_suggestions_validates_matches():
    from src.services.docx_placeholder_scanner import build_placeholder_suggestions

    raw = _minimal_docx(
        "ДОГОВОР ПОСТАВКИ № 45/2024\n"
        "Продавец: ТОО «Агро Казахстан»\n"
        "Покупатель: ТОО «Покупатель KZ»"
    )
    suggestions, meta = build_placeholder_suggestions(
        raw, "legal_trade_contract", use_llm=False,
    )
    assert meta["total"] >= 2
    matched = [s for s in suggestions if s.status == "match"]
    assert len(matched) >= 2
    for item in matched:
        assert item.context


def test_placeholder_agent_auto_only_applies_matched():
    raw = _minimal_docx(
        "ДОГОВОР ПОСТАВКИ № 45/2024\n"
        "г. Алматы «15» января 2025 г.\n"
        "Продавец: ТОО «Агро Казахстан»\n"
        "Покупатель: ТОО «Покупатель KZ»\n"
        "Договор действует до 31.12.2025"
    )
    updated, report = run_placeholder_agent(
        raw,
        dataset_id="legal_trade_contract",
        mode="auto",
        highlight_existing=True,
        use_llm=False,
    )
    assert report["mode"] == "auto"
    assert len(report.get("replaced") or []) >= 2
    keys = extract_docx_placeholder_keys(updated)
    assert len(keys) >= 2


def test_placeholder_agent_missing_mode():
    raw = _minimal_docx(
        "ДОГОВОР № _____________\n"
        "г. Алматы «___________»\n"
        "Продавец: _____________\n"
        "Покупатель: _____________\n"
        "Действует до _____________"
    )
    updated, report = run_placeholder_agent(
        raw,
        dataset_id="legal_trade_contract",
        mode="missing",
        highlight_existing=True,
    )
    assert report["mode"] == "missing"
    assert len(report["inserted"]) >= 1
    assert len(report.get("inline") or []) >= 1
    keys = extract_docx_placeholder_keys(updated)
    assert len(keys) >= len(report["inserted"])
