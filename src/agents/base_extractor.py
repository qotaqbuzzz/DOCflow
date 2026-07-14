"""Base extraction agent with OCR + LLM structured output."""
import json
from pathlib import Path

from src.config import settings
from src.pipeline.ocr import ocr_pages
from src.services.llm import llm_client


class BaseExtractor:
    category: str = "unknown"
    schema_file: str = ""

    def load_schema(self) -> dict:
        schema_path = Path(settings.schemas_dir) / self.schema_file
        if schema_path.exists():
            return json.loads(schema_path.read_text())
        return {}

    def extract(
        self,
        pages: list[bytes],
        embedded_text: str = "",
        allow_cloud: bool = False,
        filename: str = "",
        doc_type: str | None = None,
    ) -> tuple[dict, dict, str, float]:
        if embedded_text and len(embedded_text.strip()) > 50:
            ocr_text = embedded_text
            ocr_conf = 0.9
        else:
            ocr_text, ocr_conf = ocr_pages(pages)

        from src.services.extraction_datasets import enrich_extraction_fields_with_agent

        fields = enrich_extraction_fields_with_agent(
            str(self.category), {}, ocr_text, filename, doc_type, allow_cloud=allow_cloud,
        )
        if doc_type and not fields.get("doc_type"):
            fields["doc_type"] = doc_type
        confidence = self._compute_confidence(fields, ocr_conf)
        return fields, confidence, ocr_text, ocr_conf

    def _compute_confidence(self, fields: dict, ocr_conf: float) -> dict[str, float]:
        conf: dict[str, float] = {"_ocr": ocr_conf}
        for key, val in fields.items():
            if val is not None and val != "" and not key.startswith("_"):
                conf[key] = min(ocr_conf + 0.05, 1.0)
            else:
                conf[key] = 0.0
        return conf
