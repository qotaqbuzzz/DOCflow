from src.pipeline.redact import redact_pii


def test_redact_bin():
    text = "БИН поставщика: 123456789012"
    redacted = redact_pii(text)
    assert "123456789012" not in redacted
    assert "9012" in redacted


def test_redact_preserves_non_pii():
    text = "Счёт-фактура №123 от 17.06.2026"
    redacted = redact_pii(text)
    assert "Счёт-фактура" in redacted
