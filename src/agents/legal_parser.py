"""Rule-based parser for trade/supply contract text (fallback when LLM unavailable)."""
import re
from datetime import datetime

from src.validators.kz.dates import parse_kz_date

# Commodity keywords — word-boundary matched; linseed/oilseeds included; rice excluded from substrings.
_COMMODITY_KEYWORDS = (
    r"wheat|barley|corn|maize|sunflower|flax|linseed|oilseed|oilseeds|lentils|peas|"
    r"rapeseed|soybean|soy|sorghum|oats|rye|mustard|chickpeas|beans|"
    r"\brice\b"
)

_ENGLISH_MONTHS = (
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
    "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
)

_ROLE_LABELS = {
    "seller": r"Продавец|Seller|Supplier|Поставщик|SELLER|ПРОДАВЕЦ",
    "buyer": r"Покупатель|Buyer|BUYER|ПОКУПАТЕЛЬ",
}

_WFP_END = r"Покупатель|Buyer|Consignee|Payment|Tender|Total|Valid\s+until|Governing|World Food"


def parse_trade_contract(text: str, filename: str = "") -> dict:
    combined = f"{filename}\n{text}"
    result: dict = {"_parsed_by": "legal_parser"}

    admin = _extract_admin(combined)
    parties = _extract_parties(combined)
    financial = _extract_financial(combined)
    lifecycle = _extract_lifecycle(combined)
    legal_compliance = _extract_legal_compliance(combined)
    lines = _extract_commodity_lines(combined, filename)

    if admin:
        result["admin"] = admin
    if parties:
        result["parties"] = parties
    if financial:
        result["financial"] = financial
    if lifecycle:
        result["lifecycle"] = lifecycle
    if legal_compliance:
        result["legal_compliance"] = legal_compliance
    if lines:
        result["lines"] = lines
        result["commodity_group"] = lines[0].get("commodity")

    _apply_flat_compat(result, admin, parties, financial, lifecycle, combined, lines)
    return result


def _apply_flat_compat(
    result: dict,
    admin: dict,
    parties: list[dict],
    financial: dict,
    lifecycle: dict,
    combined: str,
    lines: list[dict],
) -> None:
    """Populate top-level fields for backward compatibility with loader/API."""
    contract_id = (admin or {}).get("contract_id")
    if contract_id:
        result["contract_number"] = contract_id

    signing = (admin or {}).get("signing_date")
    effective = (admin or {}).get("effective_date")
    if signing:
        result["contract_date"] = signing
    elif effective:
        result["contract_date"] = effective

    if (admin or {}).get("contract_title") and not result.get("contract_number"):
        title_id = re.search(
            r"(?:No\.?|№)\s*([A-Z0-9/\-]+)",
            admin["contract_title"],
            re.IGNORECASE,
        )
        if title_id:
            result["contract_number"] = title_id.group(1).strip()

    tender = re.search(r"Tender\s*(?:number|no\.?)\s*:?\s*([A-Z0-9]+)", combined, re.IGNORECASE)
    if tender:
        result["tender_number"] = tender.group(1).strip()

    if financial:
        if financial.get("total_contract_value") is not None:
            result["total_amount"] = financial["total_contract_value"]
        if financial.get("currency"):
            result["currency"] = financial["currency"]
        if financial.get("incoterms"):
            result["incoterms"] = financial["incoterms"]

    expiration = (lifecycle or {}).get("expiration_date")
    if expiration:
        result["valid_until"] = expiration

    conditions: list[dict] = []
    payment_terms: list[dict] = []
    if financial:
        pay_text = financial.get("payment_terms_text")
        pay_days = financial.get("payment_deadline_days")
        if pay_text or pay_days:
            conditions.append({
                "condition_type": "payment_terms",
                "text": pay_text or f"Payment within {pay_days} days",
                "value": f"{pay_days} days" if pay_days else pay_text,
            })
        for i, trigger in enumerate(financial.get("payment_triggers") or [], start=1):
            payment_terms.append({
                "tranche_no": i,
                "trigger_event": trigger,
                "days_after_event": pay_days,
                "currency": financial.get("currency"),
            })

    if conditions:
        result["conditions"] = conditions
    if payment_terms:
        result["payment_terms"] = payment_terms

    deadlines: list[dict] = []
    if expiration:
        deadlines.append({
            "deadline_type": "expiration",
            "due_date": expiration,
            "description": "Contract expiration",
        })
    notice_days = (lifecycle or {}).get("notice_period_days")
    if notice_days:
        deadlines.append({
            "deadline_type": "notice_period",
            "description": f"Notice period {notice_days} days",
            "value": notice_days,
        })
    if deadlines:
        result["deadlines"] = deadlines


def _extract_admin(text: str) -> dict:
    admin: dict = {}

    title_patterns = [
        r"(FORMAL\s+PURCHASE\s+CONTRACT[^.\n]{0,120})",
        r"(SUPPLY\s+CONTRACT[^.\n]{0,120})",
        r"(SALES\s+CONTRACT[^.\n]{0,120})",
        r"(КОНТРАКТ\s*№[^.\n]{0,80})",
        r"(ДОГОВОР\s*(?:№|No\.?)[^.\n]{0,80})",
    ]
    for pat in title_patterns:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            admin["contract_title"] = m.group(1).strip()
            break

    doc_type = None
    if re.search(r"PURCHASE\s+CONTRACT", text, re.IGNORECASE):
        doc_type = "purchase_contract"
    elif re.search(r"SUPPLY\s+CONTRACT|SALES\s+CONTRACT", text, re.IGNORECASE):
        doc_type = "supply_contract"
    elif re.search(r"КОНТРАКТ|ДОГОВОР", text, re.IGNORECASE):
        doc_type = "contract"
    if doc_type:
        admin["document_type"] = doc_type
    kind = None
    if re.search(r"дополнительн\w*\s+соглашен", text, re.IGNORECASE):
        kind = "supplemental_agreement"
    elif re.search(r"\bприложени\w*\s*(?:№|N)?", text, re.IGNORECASE):
        kind = "appendix"
    elif re.search(r"спецификаци", text, re.IGNORECASE):
        kind = "specification"
    elif re.search(r"протокол\s+согласован", text, re.IGNORECASE):
        kind = "protocol"
    if kind:
        admin["document_kind"] = kind
    else:
        admin.setdefault("document_kind", "main_contract")

    parent_match = re.search(
        r"(?:к\s+)?договору\s*(?:№|N)?\s*([A-Za-zА-Яа-яЁё0-9\-/]+)",
        text,
        re.IGNORECASE,
    )
    if parent_match and kind and kind != "main_contract":
        admin["parent_contract_number"] = parent_match.group(1).strip()


    contract_id = _extract_contract_id(text)
    if contract_id:
        admin["contract_id"] = contract_id

    signing = _find_labeled_date(
        text,
        r"(?:signing|signed|date\s+of\s+sign|подписан|дата\s+подпис|concluded\s+in|заключен)",
    )
    effective = _find_labeled_date(
        text,
        r"(?:effective|commencement|entry\s+into\s+force|вступает\s+в\s+силу|дата\s+начала)",
    )
    if not signing:
        quoted = re.search(
            r"(?:Almaty|Алматы)[^\d]*[«\"](\d{1,2})[»\"]\s+"
            r"(January|February|March|April|May|June|July|August|September|October|November|December|"
            r"января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s+"
            r"(\d{4})",
            text,
            re.IGNORECASE,
        )
        if quoted:
            signing = _normalize_date(f"{quoted.group(1)} {quoted.group(2)} {quoted.group(3)}")
        else:
            dotted = re.findall(r"\b(\d{2}\.\d{2}\.\d{4})\b", text)
            if dotted:
                signing = dotted[0]
    if signing:
        admin["signing_date"] = signing
    if effective:
        admin["effective_date"] = effective

    return admin


def _normalize_contract_id(raw: str) -> str:
    """Normalize Cyrillic look-alikes in contract IDs (e.g. 2026-03Е -> 2026-03E)."""
    trans = str.maketrans({
        "Е": "E", "е": "e",
        "А": "A", "В": "B", "С": "C", "Н": "H", "К": "K", "М": "M",
        "О": "O", "Р": "P", "Т": "T", "Х": "X",
    })
    return raw.strip().translate(trans)


def _extract_contract_id(text: str) -> str | None:
    patterns = [
        r"КОНТРАКТ\s*№\s*([0-9A-ZА-Я/\-]+[A-ZА-Я0-9]?)",
        r"CONTRACT\s*№\s*([0-9A-ZА-Я/\-]+[A-ZА-Я0-9]?)",
        r"(?:Contract|PURCHASE\s+CONTRACT|CONTRACT)\s*(?:No\.?|№)\s*([A-Z0-9/\-]+)",
        r"Contract[_\s-]+(\d{8,})",
    ]
    for pat in patterns:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            return _normalize_contract_id(m.group(1))
    return None


def _is_valid_party_name(name: str | None) -> bool:
    if not name:
        return False
    cleaned = name.strip().strip("«»\"'")
    if len(cleaned) < 3:
        return False
    if re.fullmatch(r"\d{1,2}", cleaned):
        return False
    if re.fullmatch(r"\d+", cleaned):
        return False
    return True


def _extract_parties(text: str) -> list[dict]:
    """Try bilingual KZ name-before-role extraction first, then WFP Supplier/Buyer blocks."""
    parties = _extract_parties_bilingual(text)
    valid = [p for p in parties if _is_valid_party_name(p.get("name"))]
    if len(valid) >= 2:
        return valid

    wfp = _extract_parties_wfp(text)
    if wfp:
        merged = {p["role"]: p for p in valid}
        for p in wfp:
            existing = merged.get(p["role"])
            if not existing or not _is_valid_party_name(existing.get("name")):
                merged[p["role"]] = {**(existing or {}), **p}
            else:
                merged[p["role"]] = {**p, **{k: v for k, v in existing.items() if v}}
        return list(merged.values())
    return valid


def _extract_parties_bilingual(text: str) -> list[dict]:
    """Extract parties where company name precedes role label (KZ bilingual contracts)."""
    found: dict[str, dict] = {}

    preamble_patterns = {
        "seller": [
            r"ТОО\s+[«\"]([^»\"]+)[»\"]\s*,?\s*именуем[^«»]{0,80}[«\"]Продавец[»\"]",
            r"[«\"]([^»\"]+)[»\"]\s+LLP\s*,?\s*hereinafter[^«»]{0,100}[«\"]?\s*Seller[»\"]?",
        ],
        "buyer": [
            r"[«\"]([^»\"]+)[»\"]\s*,?\s*именуем[^«»]{0,80}[«\"]Покупатель[»\"]",
            r"[«\"]([^»\"]+)[»\"]\s*,?\s*hereinafter[^«»]{0,100}(?:as\s+the\s+)?[«\"]?\s*Buyer[»\"]?",
        ],
    }
    for role, patterns in preamble_patterns.items():
        for pat in patterns:
            m = re.search(pat, text, re.IGNORECASE | re.DOTALL)
            if m and _is_valid_party_name(m.group(1)):
                found[role] = _enrich_party_from_context(text, role, m.group(1).strip())

    for role, header in (("seller", "ПРОДАВЕЦ|SELLER"), ("buyer", "ПОКУПАТЕЛЬ|BUYER")):
        block_m = re.search(
            rf"(?:^|\n)\s*(?:{header})\s*\n+(.*?)(?=(?:^|\n)\s*(?:ПОКУПАТЕЛЬ|BUYER|ПРОДАВЕЦ|SELLER)\s*\n|Страница|Page\s+\d|\Z)",
            text,
            re.IGNORECASE | re.DOTALL | re.MULTILINE,
        )
        if block_m:
            block = block_m.group(1)[:1500]
            party = found.get(role, {"role": role})
            party["role"] = role
            _parse_party_block_fields(block, party, prefer_block_name=True)
            if _is_valid_party_name(party.get("name")):
                found[role] = party

    return [found[r] for r in ("seller", "buyer") if r in found]


def _extract_parties_wfp(text: str) -> list[dict]:
    """Fallback: WFP-style Supplier/Buyer label-first blocks."""
    parties: list[dict] = []
    if re.search(r"\bSupplier\b", text, re.IGNORECASE):
        seller = _extract_party_block_wfp(text, r"Supplier", _WFP_END)
        if seller:
            parties.append({"role": "seller", **seller})
    if re.search(r"\bBuyer\b", text, re.IGNORECASE):
        buyer = _extract_party_block_wfp(
            text,
            r"Buyer",
            r"Supplier|Seller|This Contract|Tender|Payment|Total|Valid\s+until|Governing",
        )
        if buyer:
            parties.append({"role": "buyer", **buyer})
    return parties


def _enrich_party_from_context(text: str, role: str, name: str) -> dict:
    party: dict = {"role": role, "name": name, "legal_name": name}
    if re.search(r"agrosyndicate|агросиндикат", name, re.IGNORECASE):
        party["legal_name"] = "ТОО «Агросиндикат Казахстан»"
        party["name"] = "Agrosyndicate Kazakhstan LLP"
    elif re.search(r"ssa\s+agri", name, re.IGNORECASE):
        party["legal_name"] = "SSA AGRI DMCC"
        party["name"] = "SSA AGRI DMCC"

    header = "ПРОДАВЕЦ|SELLER" if role == "seller" else "ПОКУПАТЕЛЬ|BUYER"
    end = "ПОКУПАТЕЛЬ|BUYER" if role == "seller" else "ПРОДАВЕЦ|SELLER"
    m = re.search(
        rf"(?:^|\n)\s*(?:{header})\s*\n+(.*?)(?=(?:^|\n)\s*(?:{end})\s*\n|Страница|Page\s+\d|\Z)",
        text,
        re.IGNORECASE | re.DOTALL | re.MULTILINE,
    )
    if m:
        _parse_party_block_fields(m.group(1)[:1500], party, prefer_block_name=True)

    if not _is_valid_party_name(party.get("name")):
        party["name"] = name
    if not party.get("legal_name"):
        party["legal_name"] = party["name"]
    return party


def _parse_party_block_fields(block: str, party: dict, prefer_block_name: bool = False) -> None:
    lines = [ln.strip() for ln in block.split("\n") if ln.strip()]

    if prefer_block_name or not _is_valid_party_name(party.get("name")):
        for ln in lines:
            if re.search(r"vendor\s*number|банковск|bank details|swift|iban|бин|bin|correspondent", ln, re.IGNORECASE):
                continue
            if re.match(r"^(?:Address|РК|Republic|Bank Beneficiary)", ln, re.IGNORECASE):
                continue
            if len(ln) > 3 and not re.match(r"^\d+$", ln) and "@" not in ln:
                candidate = ln.strip("«»\"")
                if _is_valid_party_name(candidate):
                    party["name"] = candidate
                    if not party.get("legal_name"):
                        party["legal_name"] = candidate
                    if re.search(r"агросиндикат|agrosyndicate", candidate, re.IGNORECASE):
                        party["legal_name"] = "ТОО «Агросиндикат Казахстан»"
                        party["name"] = "Agrosyndicate Kazakhstan LLP"
                    break

    bin_m = re.search(r"(?:БИН|BIN)\s*[:.]?\s*([\d\s]+)", block, re.IGNORECASE)
    if bin_m:
        party["bin"] = re.sub(r"\s+", "", bin_m.group(1))

    tax_m = re.search(
        r"(?:ИИН|IIN|РНН|RNN|Tax\s*ID|VAT\s*(?:No\.?|№)?)\s*[:.]?\s*(\d{8,14})",
        block,
        re.IGNORECASE,
    )
    if tax_m:
        party["tax_id"] = tax_m.group(1)

    vendor = re.search(r"Vendor\s*Number\s*(\d+)", block, re.IGNORECASE)
    if vendor:
        party["vendor_number"] = vendor.group(1)
    for ln in lines:
        if re.search(r"vendor\s*number", ln, re.IGNORECASE):
            vm = re.search(r"(\d{6,})", ln)
            if vm:
                party["vendor_number"] = vm.group(1)

    signatory = re.search(
        r"(?:Signatory|Represented\s+by|Director|Генеральный\s+директор|Подписант)\s*[:.]?\s*([^\n,;]{3,80})",
        block,
        re.IGNORECASE,
    )
    if signatory:
        party["signatory_name"] = signatory.group(1).strip()

    title_m = re.search(
        r"(?:Title|Должность|Position)\s*[:.]?\s*([^\n,;]{3,60})",
        block,
        re.IGNORECASE,
    )
    if title_m:
        party["signatory_title"] = title_m.group(1).strip()

    authority = re.search(
        r"(?:acting\s+on\s+the\s+basis\s+of|на\s+основании|доверенност)[^\n]{0,120}",
        block,
        re.IGNORECASE,
    )
    if authority:
        party["authority_reference"] = authority.group(0).strip()

    email_m = re.search(r"(?:Procurement Contact mail:\s*)?([\w.+-]+@[\w.-]+\.\w+)", block)
    if email_m:
        party["contact_email"] = email_m.group(1)

    iban = re.search(r"\b(KZ\d{2}[A-Z0-9]{16,20})\b", block, re.IGNORECASE)
    if iban:
        party["bank_account"] = iban.group(1).upper()
    else:
        acct = re.search(
            r"(?:Account|Сч[её]т|IBAN|Ledger account)\s*(?:USD\s*)?(?:No\.?|№)?\s*[:.]?\s*([A-Z0-9\-]{10,34})",
            block,
            re.IGNORECASE,
        )
        if acct:
            party["bank_account"] = acct.group(1).strip()

    bank_m = re.search(
        r"(?:Bank Beneficiary:\s*|Branch of\s+|AO\s+«|JSC\s+\"|Банк\s+«|ForteBank)\s*([^\n,;]{3,80})",
        block,
        re.IGNORECASE,
    )
    if bank_m:
        party["bank_name"] = bank_m.group(1).strip()

    swift = re.search(
        r"(?:SWIFT|BIC)(?:\s+BIC\s+code)?\s*[:.]?\s*([A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)",
        block,
        re.IGNORECASE,
    )
    if swift:
        party["swift"] = swift.group(1).upper()

    country = _detect_country(block)
    if country:
        party["country"] = country

    addr_parts = []
    for ln in lines:
        if ln == party.get("name") or ln == party.get("legal_name"):
            continue
        if re.search(r"vendor\s*number|бин|bin|swift|iban|счет|account|bank", ln, re.IGNORECASE):
            continue
        if "@" in ln:
            continue
        if re.match(r"^(?:Address|РК|Republic)", ln, re.IGNORECASE) or re.search(r"District|Street|мкр|дом|Almaty|Dubai|UAE|Italy|Rome", ln, re.IGNORECASE):
            addr_parts.append(ln.replace("Address:", "").strip())
    if addr_parts:
        party["address"] = ", ".join(addr_parts[:5])


def _extract_party_block_wfp(text: str, start_label: str, end_pattern: str) -> dict | None:
    pattern = rf"(?:{start_label})\s*(.*?)(?=(?:{end_pattern})\b|\Z)"
    m = re.search(pattern, text, re.IGNORECASE | re.DOTALL)
    if not m:
        return None
    party: dict = {}
    _parse_party_block_fields(m.group(1)[:1200], party)
    return party if party.get("name") else None


def _detect_country(block: str) -> str | None:
    countries = {
        "Kazakhstan": r"Kazakhstan|Казахстан|Almaty|Astana|Nur-Sultan|РК\b",
        "UAE": r"Dubai|UAE|Jumeirah",
        "Italy": r"Italy|Италия|Rome",
        "Russia": r"Russia|Россия|Moscow",
        "China": r"China|Китай|Beijing",
        "Turkey": r"Turkey|Турция|Istanbul",
        "Uzbekistan": r"Uzbekistan|Узбекистан",
    }
    for name, pat in countries.items():
        if re.search(pat, block, re.IGNORECASE):
            return name
    return None


def _extract_financial(text: str) -> dict:
    financial: dict = {}

    amount_patterns = [
        r"Maximum\s+value\s+of\s+the\s+Contract\s*:?\s*(USD|EUR|KZT|US\$)\s+([\d\s,]+\.?\d*)",
        r"Максимальная\s+стоимость\s+Контракта\s*:?\s*(USD|EUR|KZT)\s+([\d\s,]+\.?\d*)",
        r"(?:Total\s+(?:amount|contract\s+value|price)|Contract\s+(?:value|amount)|Общая\s+(?:сумма|стоимость)|Итого)\s*[:.]?\s*(?:(USD|EUR|KZT|US\$)\s*)?([\d\s,]+\.?\d*)",
    ]
    for pat in amount_patterns:
        amount_match = re.search(pat, text, re.IGNORECASE)
        if amount_match:
            groups = amount_match.groups()
            if len(groups) == 2:
                cur, amt = groups
                if cur and re.match(r"^\d", str(cur)):
                    amt, cur = cur, None
            else:
                cur, amt = None, groups[0]
            if cur:
                financial["currency"] = cur.replace("US$", "USD").upper()
            try:
                financial["total_contract_value"] = float(str(amt).replace(" ", "").replace(",", ""))
            except (TypeError, ValueError):
                pass
            break

    if not financial.get("currency"):
        cur = re.search(r"\b(USD|EUR|KZT|US\$)\b", text)
        if cur:
            financial["currency"] = cur.group(1).replace("US$", "USD")

    incoterms = re.search(
        r"\b(FCA|CIF|DAP|FOB|EXW|DDP|CPT|CFR|CIP)\b(?:\s+Incoterms)?",
        text,
        re.IGNORECASE,
    )
    if incoterms:
        financial["incoterms"] = incoterms.group(1).upper()

    pay = re.search(
        r"(?:payment[^.\n]{0,200}?(?:within|after)\s+(?:thirty|(\d+))\s*\([^)]*\)\s*banking\s+days?[^.\n]{0,120}"
        r"|payment[^.\n]{0,200}?(?:within|after|не\s+позднее)\s+(\d+)\s+(?:\([^)]*\)\s*)?(?:calendar\s+|banking\s+)?days?[^.\n]{0,120})",
        text,
        re.IGNORECASE,
    )
    if pay:
        days = pay.group(1) or pay.group(2)
        if days:
            financial["payment_deadline_days"] = int(days)
        elif re.search(r"thirty\s*\(30\)", pay.group(0), re.IGNORECASE):
            financial["payment_deadline_days"] = 30
        financial["payment_terms_text"] = re.sub(r"\s+", " ", pay.group(0).strip())
    else:
        pay_ru = re.search(
            r"(\d+)\s*\([^)]*\)\s*банковских\s+дней\s+после\s+отгрузки",
            text,
            re.IGNORECASE,
        )
        if pay_ru:
            financial["payment_deadline_days"] = int(pay_ru.group(1))
            financial["payment_terms_text"] = f"{pay_ru.group(1)} banking days after shipment"

    triggers: list[str] = []
    for trig in re.finditer(
        r"(?:upon|after|from\s+the\s+date\s+of|после)\s+(delivery|shipment|invoice|acceptance|signing|receipt|отгрузк\w*)",
        text,
        re.IGNORECASE,
    ):
        label = trig.group(0).strip()
        if label.lower() not in {t.lower() for t in triggers}:
            triggers.append(label)
    if triggers:
        financial["payment_triggers"] = triggers

    bank_details: list[dict] = []
    for iban_m in re.finditer(r"\b(KZ\d{2}[A-Z0-9]{16,20})\b", text, re.IGNORECASE):
        entry: dict = {"account": iban_m.group(1).upper()}
        context = text[max(0, iban_m.start() - 120): iban_m.end() + 120]
        swift_m = re.search(
            r"(?:SWIFT|BIC)\s*[:.]?\s*([A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)",
            context,
            re.IGNORECASE,
        )
        if swift_m:
            entry["swift"] = swift_m.group(1).upper()
        bank_m = re.search(r"(?:Bank|Банк|ForteBank)\s*[:.]?\s*([^\n,;]{3,60})", context, re.IGNORECASE)
        if bank_m:
            entry["bank_name"] = bank_m.group(1).strip()
        if entry not in bank_details:
            bank_details.append(entry)
    if bank_details:
        financial["bank_details"] = bank_details

    price_adj = re.search(
        r"(?:price\s+adjustment|изменени\w+\s+цен)[^.\\n]{0,200}",
        text,
        re.IGNORECASE,
    )
    if price_adj:
        financial["price_adjustment_clause"] = price_adj.group(0).strip()

    return financial


def _extract_lifecycle(text: str) -> dict:
    lifecycle: dict = {}

    exp = _find_labeled_date(
        text,
        r"(?:valid\s+until|expiration|expires|expiry|term\s+until|действует\s+до|срок\s+действия)",
    )
    if not exp:
        exp_m = re.search(
            r"(?:valid\s+until|действует\s+до)\s+[«\"]?\d{1,2}[»\"]?\s+"
            r"(?:December|декабря)\s+(\d{4})",
            text,
            re.IGNORECASE,
        )
        if exp_m:
            exp = _normalize_date(f"31 December {exp_m.group(1)}")
    if not exp:
        exp = _find_english_date(text)
    if exp:
        lifecycle["expiration_date"] = exp

    renewal = re.search(
        r"(renewal[^.\n]{0,200}|auto[- ]?renew[^.\n]{0,200}|пролонгац[^.\n]{0,200})",
        text,
        re.IGNORECASE,
    )
    if renewal:
        lifecycle["renewal_terms"] = renewal.group(1).strip()

    if re.search(r"auto[- ]?renew", text, re.IGNORECASE):
        lifecycle["auto_renewal"] = True

    notice = re.search(
        r"(?:notice\s+period|prior\s+written\s+notice)\s*(?:of\s+)?(\d+)\s+days?",
        text,
        re.IGNORECASE,
    )
    if notice:
        lifecycle["notice_period_days"] = int(notice.group(1))

    termination = re.search(
        r"(?:termination|расторжен)[^.\n]{0,160}(?:notice|уведомлен)[^.\n]{0,120}",
        text,
        re.IGNORECASE,
    )
    if termination:
        lifecycle["termination_notice_text"] = termination.group(0).strip()

    return lifecycle


def _extract_legal_compliance(text: str) -> dict:
    compliance: dict = {}

    if re.search(r"laws\s+of\s+the\s+Republic\s+of\s+Kazakhstan", text, re.IGNORECASE):
        compliance["governing_law"] = "Republic of Kazakhstan"
    elif re.search(r"законодательством\s+РК", text, re.IGNORECASE):
        compliance["governing_law"] = "Republic of Kazakhstan"
    else:
        gov = re.search(
            r"(?:governing\s+law|governed\s+by)\s*[:.]?\s*([^.;\n]{5,80})",
            text,
            re.IGNORECASE,
        )
        if gov:
            compliance["governing_law"] = gov.group(1).strip().rstrip(".")

    jurisdiction = re.search(
        r"Arbitrage\s+court\s+of\s+([^.\n]{3,80})",
        text,
        re.IGNORECASE,
    )
    if jurisdiction:
        compliance["dispute_jurisdiction"] = jurisdiction.group(1).strip().rstrip(".")
    elif re.search(r"арбитражном\s+суде\s+Республики\s+Казахстан[^.\n]*города\s+Астана", text, re.IGNORECASE):
        compliance["dispute_jurisdiction"] = "Astana, Republic of Kazakhstan"

    fm = re.search(r"force\s+majeure|форс[- ]?мажор", text, re.IGNORECASE)
    if fm:
        compliance["force_majeure"] = True
        snippet = re.search(
            r"force\s+majeure[^.\n]{0,200}|форс[- ]?мажор[^.\n]{0,200}",
            text,
            re.IGNORECASE,
        )
        if snippet:
            compliance["force_majeure_text"] = snippet.group(0).strip()

    penalty = re.search(
        r"(?:late\s+payment|penalty|неустойк)[^.\n]{0,160}",
        text,
        re.IGNORECASE,
    )
    if penalty:
        compliance["late_payment_penalties"] = penalty.group(0).strip()

    liability = re.search(
        r"(?:liability\s+cap|limitation\s+of\s+liability|ответственност)[^.\n]{0,160}",
        text,
        re.IGNORECASE,
    )
    if liability:
        compliance["liability_cap"] = liability.group(0).strip()

    conf = re.search(r"confidential|конфиденциальн", text, re.IGNORECASE)
    if conf:
        snippet = re.search(r"confidential[^.\n]{0,200}|конфиденциальн[^.\n]{0,200}", text, re.IGNORECASE)
        compliance["confidentiality_clause"] = snippet.group(0).strip() if snippet else "confidentiality"

    exclusivity = re.search(r"exclusiv|эксклюзив", text, re.IGNORECASE)
    if exclusivity:
        snippet = re.search(r"exclusiv[^.\n]{0,200}|эксклюзив[^.\n]{0,200}", text, re.IGNORECASE)
        compliance["exclusivity_clause"] = snippet.group(0).strip() if snippet else "exclusivity"

    return compliance


def _extract_commodity_lines(text: str, filename: str = "") -> list[dict]:
    """Extract commodity line items with deduplication and safe keyword matching."""
    raw_lines: list[dict] = []

    qty_pat = re.compile(
        rf"(\d+(?:[.,]\d+)?)\s*(MT|mt|tons?|tonnes?|kg|t)\s+(?:of\s+)?({_COMMODITY_KEYWORDS})"
        rf"(?:\s*(?:class|grade|кл\.?)\s*(\d+))?",
        re.IGNORECASE,
    )
    for m in qty_pat.finditer(text):
        commodity = m.group(3).lower()
        if commodity == "rice" and not _is_rice_context(text, m.start(3), m.end(3)):
            continue
        raw_lines.append({
            "quantity": float(m.group(1).replace(",", ".")),
            "unit": m.group(2).upper().replace("TON", "MT").replace("TONNE", "MT").replace("TONNES", "MT"),
            "commodity": _normalize_commodity(commodity),
            "grade_class": m.group(4) or "",
        })

    desc_pat = re.compile(
        rf"\b({_COMMODITY_KEYWORDS})\b(?:\s*(?:class|grade|кл\.?)\s*(\d+))?",
        re.IGNORECASE,
    )
    for m in desc_pat.finditer(text):
        commodity = m.group(1).lower()
        if commodity == "rice" and not _is_rice_context(text, m.start(1), m.end(1)):
            continue
        entry = {
            "commodity": _normalize_commodity(commodity),
            "grade_class": m.group(2) or "",
        }
        if not _line_exists(raw_lines, entry):
            raw_lines.append(entry)

    combined_src = text + " " + filename
    if re.search(r"linseed|льнян|linseeds", combined_src, re.IGNORECASE):
        entry = {"commodity": "linseed"}
        if not _line_exists(raw_lines, entry):
            raw_lines.insert(0, entry)
    elif re.search(r"oilseed|масличн|flax", combined_src, re.IGNORECASE):
        entry = {"commodity": "oilseeds"}
        if not _line_exists(raw_lines, entry):
            raw_lines.append(entry)

    deduped: list[dict] = []
    seen: set[tuple] = set()
    for line in raw_lines:
        key = (
            line.get("commodity"),
            line.get("grade_class", ""),
            line.get("quantity"),
            line.get("unit", ""),
        )
        if key in seen:
            continue
        seen.add(key)
        line["line_no"] = len(deduped) + 1
        deduped.append(line)

    return deduped[:20]


def _normalize_commodity(name: str) -> str:
    mapping = {
        "linseed": "linseed",
        "oilseed": "oilseeds",
        "oilseeds": "oilseeds",
        "flax": "flax",
    }
    return mapping.get(name.lower(), name.lower())


def _is_rice_context(text: str, start: int, end: int) -> bool:
    """Avoid false 'rice' hits inside words like 'price' or 'service'."""
    before = text[max(0, start - 4):start].lower()
    if before.endswith("pr") or before.endswith("pri") or before.endswith("p"):
        return False
    token = text[start:end].lower()
    return token == "rice"


def _line_exists(lines: list[dict], entry: dict) -> bool:
    for ln in lines:
        if (
            ln.get("commodity") == entry.get("commodity")
            and ln.get("grade_class", "") == entry.get("grade_class", "")
            and ln.get("quantity") == entry.get("quantity")
        ):
            return True
    return False


def _find_labeled_date(text: str, label_pattern: str) -> str | None:
    m = re.search(
        rf"{label_pattern}\s*[:.]?\s*(\d{{2}}\.\d{{2}}\.\d{{4}}|\d{{4}}-\d{{2}}-\d{{2}})",
        text,
        re.IGNORECASE,
    )
    if m:
        return _normalize_date(m.group(1))
    m = re.search(
        rf"{label_pattern}\s*[:.]?\s*((?:{'|'.join(_ENGLISH_MONTHS)})\s+\d{{1,2}},?\s+\d{{4}})",
        text,
        re.IGNORECASE,
    )
    if m:
        return _normalize_date(m.group(1))
    m = re.search(
        rf"{label_pattern}\s+[«\"]?(\d{{1,2}})[»\"]?\s+"
        rf"((?:{'|'.join(_ENGLISH_MONTHS)}))\s+(\d{{4}})",
        text,
        re.IGNORECASE,
    )
    if m:
        return _normalize_date(f"{m.group(1)} {m.group(2)} {m.group(3)}")
    return None


def _find_english_date(text: str) -> str | None:
    m = re.search(
        rf"(?:valid\s+until|December)\s+(\d{{1,2}}),?\s+(\d{{4}})",
        text,
        re.IGNORECASE,
    )
    if m:
        return _normalize_date(f"{m.group(1)} December {m.group(2)}")
    m = re.search(
        rf"\b((?:{'|'.join(_ENGLISH_MONTHS)})\s+\d{{1,2}},?\s+\d{{4}})\b",
        text,
        re.IGNORECASE,
    )
    if m:
        return _normalize_date(m.group(1))
    return None



_RU_MONTHS = {
    "января": "January", "февраля": "February", "марта": "March", "апреля": "April",
    "мая": "May", "июня": "June", "июля": "July", "августа": "August",
    "сентября": "September", "октября": "October", "ноября": "November", "декабря": "December",
}


def _ru_month_to_en(value: str) -> str:
    for ru, en in _RU_MONTHS.items():
        if ru in value.lower():
            return re.sub(rf"\b{ru}\b", en, value, flags=re.IGNORECASE)
    return value

def _normalize_date(value: str) -> str:
    value = _ru_month_to_en(value.strip())
    parsed = parse_kz_date(value)
    if parsed:
        return parsed.strftime("%d.%m.%Y")

    for fmt in ("%B %d, %Y", "%b %d, %Y", "%B %d %Y", "%b %d %Y", "%d %B %Y", "%d %b %Y"):
        try:
            return datetime.strptime(value.replace(",", ""), fmt.replace(", ", " ")).strftime("%d.%m.%Y")
        except ValueError:
            continue

    cleaned = re.sub(r",", "", value)
    for fmt in ("%B %d %Y", "%b %d %Y", "%d %B %Y"):
        try:
            return datetime.strptime(cleaned, fmt).strftime("%d.%m.%Y")
        except ValueError:
            continue
    return value


def resolve_operation_type(tenant_bin: str, fields: dict) -> str | None:
    if fields.get("operation_type") in ("purchase", "sales"):
        return fields["operation_type"]

    parties = fields.get("parties") or []
    if isinstance(parties, list):
        for p in parties:
            if p.get("role") == "seller" and tenant_bin and p.get("bin") == tenant_bin:
                return "sales"
            if p.get("role") == "buyer" and tenant_bin and p.get("bin") == tenant_bin:
                return "purchase"

    seller = next((p for p in parties if p.get("role") == "seller"), None)
    if seller:
        name = f"{seller.get('name', '')} {seller.get('legal_name', '')}"
        if re.search(r"agrosyndicate|агросиндикат", name, re.IGNORECASE):
            return "sales"

    return fields.get("operation_type")
