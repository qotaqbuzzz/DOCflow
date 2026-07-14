"""LLM client for structured extraction (local Ollama or cloud)."""
import json

import httpx

from src.config import settings
from src.pipeline.redact import redact_pii


class LLMClient:
    @property
    def base_url(self) -> str:
        return settings.llm_api_url

    @property
    def api_key(self) -> str:
        return settings.llm_api_key

    @property
    def model(self) -> str:
        return settings.llm_model

    def extract_structured(
        self, text: str, schema: dict, category: str, redact: bool = True,
        doc_type: str | None = None,
    ) -> dict:
        if redact:
            text = redact_pii(text)
        prompt = self._build_prompt(text, schema, category, doc_type=doc_type)
        try:
            response = self._call_llm(prompt)
            return self._parse_response(response, schema)
        except Exception:
            return self._fallback_extract(text, category, doc_type=doc_type)

    def classify(self, text: str, redact: bool = True) -> dict:
        if redact:
            text = redact_pii(text[:2000])
        prompt = (
            "Classify this Kazakhstan business document. "
            "Return JSON with keys: category (accounting|hr|legal|bank|custom), "
            "confidence (0-1), language (ru|kk|en), doc_type (specific type if known), "
            f"doc_type_confidence (0-1).\n\n{text}"
        )
        try:
            response = self._call_llm(prompt)
            return json.loads(response)
        except Exception:
            return {"category": "unknown", "confidence": 0.0, "language": "ru"}

    def _build_prompt(self, text: str, schema: dict, category: str, doc_type: str | None = None) -> str:
        hint = f" Document type hint: {doc_type}." if doc_type else ""
        return (
            f"Extract structured data from this Kazakhstan {category} document.{hint} "
            f"Return valid JSON matching this schema:\n{json.dumps(schema, ensure_ascii=False)}\n\n"
            f"Document text:\n{text[:8000]}"
        )

    def _call_llm(self, prompt: str, timeout: float | None = None) -> str:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        payload = {
            "model": self.model,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0.1,
        }
        with httpx.Client(timeout=timeout or settings.llm_timeout_seconds) as client:
            resp = client.post(f"{self.base_url}/chat/completions", json=payload, headers=headers)
            resp.raise_for_status()
            return resp.json()["choices"][0]["message"]["content"]

    def _parse_response(self, response: str, schema: dict) -> dict:
        text = response.strip()
        if "```" in text:
            parts = text.split("```")
            for part in parts:
                chunk = part.strip()
                if chunk.startswith("json"):
                    chunk = chunk[4:].strip()
                if chunk.startswith("{"):
                    text = chunk
                    break
        start = text.find("{")
        end = text.rfind("}") + 1
        if start >= 0 and end > start:
            return json.loads(text[start:end])
        return {}

    def _fallback_extract(self, text: str, category: str, doc_type: str | None = None) -> dict:
        from src.agents.parsers import parse_by_doc_type

        if doc_type:
            parsed = parse_by_doc_type(doc_type, text)
            if parsed:
                return parsed
        if category == "legal":
            from src.agents.legal_parser import parse_trade_contract
            return parse_trade_contract(text)
        import re
        result: dict = {"doc_type": doc_type or category, "_fallback": True}
        bins = re.findall(r"\b(\d{12})\b", text)
        if bins:
            result["seller_bin"] = bins[0]
            if len(bins) > 1:
                result["buyer_bin"] = bins[1]
        dates = re.findall(r"\b(\d{2}\.\d{2}\.\d{4})\b", text)
        if dates:
            result["doc_date"] = dates[0]
        amounts = re.findall(r"[\d\s]+[,.]\d{2}", text)
        if amounts:
            try:
                result["total"] = float(amounts[-1].replace(" ", "").replace(",", "."))
            except ValueError:
                pass
        return result


llm_client = LLMClient()
