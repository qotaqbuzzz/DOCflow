# ADR 001: Hybrid Deployment with KZ Data Residency

## Status
Accepted

## Context
SME documents contain PII (BIN, IIN, bank accounts). Kazakhstan data residency requires raw documents stay local.

## Decision
- Raw files in MinIO (KZ region)
- OCR runs locally (Tesseract)
- Cloud LLM receives only redacted text, gated by tenant `allow_cloud_llm` flag

## Consequences
- Lower cloud cost and compliance risk
- Reduced extraction accuracy for poor scans without cloud vision fallback
