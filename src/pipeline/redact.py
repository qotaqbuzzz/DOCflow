"""PII redaction before cloud LLM egress."""
import re

BIN_PATTERN = re.compile(r"\b\d{12}\b")
IIN_PATTERN = re.compile(r"\b\d{12}\b")
ACCOUNT_PATTERN = re.compile(r"\bKZ\d{2}[A-Z0-9]{16,}\b", re.IGNORECASE)
IBAN_PATTERN = re.compile(r"\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b")


def redact_pii(text: str, keep_last: int = 4) -> str:
    def mask_match(m: re.Match) -> str:
        val = m.group()
        if len(val) <= keep_last:
            return "*" * len(val)
        return "*" * (len(val) - keep_last) + val[-keep_last:]

    text = BIN_PATTERN.sub(mask_match, text)
    text = IIN_PATTERN.sub(mask_match, text)
    text = ACCOUNT_PATTERN.sub(mask_match, text)
    text = IBAN_PATTERN.sub(mask_match, text)
    return text
