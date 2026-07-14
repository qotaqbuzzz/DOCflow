from src.services.onlyoffice_document_sessions import (
    clear_session_key,
    get_or_create_session_key,
    get_session_key,
    is_valid_callback_key,
    reset_session_key,
)


def test_session_key_stays_stable_until_reset():
    doc_id = "doc-1"
    first = get_or_create_session_key(doc_id, b"hello")
    second = get_or_create_session_key(doc_id, b"hello world")
    assert first == second


def test_reset_session_key_changes_key():
    doc_id = "doc-2"
    first = get_or_create_session_key(doc_id, b"v1")
    second = reset_session_key(doc_id, b"v2")
    assert first != second
    assert get_session_key(doc_id) == second


def test_callback_key_validation():
    doc_id = "doc-3"
    key = reset_session_key(doc_id, b"content")
    assert is_valid_callback_key(doc_id, key) is True
    assert is_valid_callback_key(doc_id, "stale-key") is False
    assert is_valid_callback_key(doc_id, None) is True


def test_clear_session_key():
    doc_id = "doc-4"
    reset_session_key(doc_id, b"x")
    clear_session_key(doc_id)
    assert get_session_key(doc_id) is None
