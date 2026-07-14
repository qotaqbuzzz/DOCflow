"""Phase 2: Export approved records to AIBuh/1C entity schemas."""
from typing import Any

CATEGORY_TO_1C: dict[str, dict[str, str]] = {
    "accounting": {
        "esf": "Document_ЭСФ",
        "invoice": "Document_СчетФактураПолученный",
        "waybill": "Document_ПоступлениеТоваровУслуг",
        "act": "Document_АктВыполненныхРабот",
        "reconciliation_act": "Document_АктСверкиВзаиморасчетов",
    },
    "bank": {
        "payment_order": "Document_ПлатежноеПоручениеИсходящее",
        "bank_statement": "Document_ВыпискаБанка",
    },
    "legal": {
        "supply_contract": "Catalog_ДоговорыКонтрагентов",
        "service_contract": "Catalog_ДоговорыКонтрагентов",
    },
}

FIELD_MAPPING: dict[str, dict[str, str]] = {
    "Document_ЭСФ": {
        "doc_number": "Номер",
        "doc_date": "Дата",
        "seller_bin": "БИНПоставщика",
        "buyer_bin": "БИНПолучателя",
        "total": "СуммаДокумента",
        "vat_amount": "СуммаНДС",
    },
    "Document_ПлатежноеПоручениеИсходящее": {
        "doc_number": "Номер",
        "payment_date": "Дата",
        "amount": "СуммаДокумента",
        "counterparty_bin": "Контрагент.ИдентификационныйНомер",
        "purpose": "НазначениеПлатежа",
    },
    "Document_АктВыполненныхРабот": {
        "doc_number": "Номер",
        "doc_date": "Дата",
        "seller_bin": "Исполнитель.ИдентификационныйНомер",
        "buyer_bin": "Заказчик.ИдентификационныйНомер",
        "total": "СуммаДокумента",
    },
}


class AIBuhExportAgent:
    def __init__(self, mcp_base_url: str | None = None):
        self.mcp_base_url = mcp_base_url

    def map_to_1c(self, category: str, fields: dict) -> dict[str, Any]:
        doc_type = fields.get("doc_type", "")
        entity_map = CATEGORY_TO_1C.get(category, {})
        entity_name = entity_map.get(doc_type)
        if not entity_name:
            return {"error": f"No 1C mapping for {category}/{doc_type}"}

        field_map = FIELD_MAPPING.get(entity_name, {})
        payload = {"entity": entity_name, "fields": {}}
        for src, dst in field_map.items():
            if src in fields and fields[src] is not None:
                payload["fields"][dst] = fields[src]

        payload["fields"]["_source_category"] = category
        payload["fields"]["_source_doc_type"] = doc_type
        return payload

    async def export_to_1c(self, category: str, fields: dict) -> dict[str, Any]:
        payload = self.map_to_1c(category, fields)
        if "error" in payload:
            return payload

        if not self.mcp_base_url:
            return {"status": "mapped", "payload": payload, "posted": False}

        import httpx
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                f"{self.mcp_base_url}/tools/onec_create_document",
                json=payload,
            )
            resp.raise_for_status()
            return {"status": "posted", "result": resp.json()}


aibuh_exporter = AIBuhExportAgent()
