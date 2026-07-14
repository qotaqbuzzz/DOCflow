# Kazakhstan SME Document Workflow — Domain Context

## Purpose

This system ingests heterogeneous documents from Kazakhstan SMEs, classifies them by category, extracts structured fields, validates against KZ rules, and loads category-specific datasets after human review.

## Ubiquitous Language

| Term | Definition |
|---|---|
| **BIN** (БИН) | Business Identification Number — 12-digit identifier for legal entities |
| **IIN** (ИИН) | Individual Identification Number — 12-digit identifier for individuals and ИП |
| **РНН** | Tax registration number (legacy) |
| **КБЕ** | Beneficiary code |
| **ЭСФ** | Electronic invoice |
| **ФНО** | Tax reporting form |
| **КГД** | State Revenue Committee |
| **НДС** | VAT — 12% standard rate |
| **Tenant** | SME organization identified by BIN |
| **Category** | accounting, tax, hr, legal, bank, custom |

## Status Machine

uploaded → classifying → extracting → validating → needs_review → approved → loaded | rejected

## Data Residency

Raw documents stay in KZ-local MinIO. Cloud LLM receives only redacted OCR text when allowed.
