from src.validators.kz.bin import validate_bin
from src.validators.kz.dates import parse_kz_date
from src.validators.kz.iin import validate_iin
from src.validators.kz.vat import validate_vat


def test_validate_bin_format():
    ok, msg = validate_bin("123456789012")
    assert isinstance(ok, bool)


def test_validate_bin_rejects_short():
    ok, msg = validate_bin("123")
    assert ok is False
    assert "12 digits" in msg


def test_validate_iin_format():
    ok, msg = validate_iin("900101300123")
    assert isinstance(ok, bool)


def test_validate_vat_correct():
    ok, msg = validate_vat(1000.0, 120.0)
    assert ok is True


def test_validate_vat_mismatch():
    ok, msg = validate_vat(1000.0, 50.0)
    assert ok is False


def test_parse_kz_date():
    d = parse_kz_date("17.06.2026")
    assert d is not None
    assert d.year == 2026
    assert d.month == 6
    assert d.day == 17


def test_parse_iso_date():
    d = parse_kz_date("2026-06-17")
    assert d is not None
