from pathlib import Path

from src.services.folder_ingest import SUPPORTED_EXTENSIONS, inbox_status, scan_inbox


def test_inbox_status(tmp_path, monkeypatch):
    monkeypatch.setattr("src.services.folder_ingest.settings.inbox_dir", str(tmp_path))
    (tmp_path / "processed").mkdir()
    (tmp_path / "failed").mkdir()
    (tmp_path / "test.pdf").write_bytes(b"%PDF-1.4")
    status = inbox_status()
    assert status["pending_count"] == 1
    assert "test.pdf" in status["pending_files"]


def test_supported_extensions():
    assert ".pdf" in SUPPORTED_EXTENSIONS
    assert ".png" in SUPPORTED_EXTENSIONS
