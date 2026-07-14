from src.services.onlyoffice_drafts import (
    content_key_for_bytes,
    get_draft,
    store_draft,
    update_draft,
)


def test_update_draft_persists_edited_bytes():
    data = b"original-docx"
    draft_id = store_draft(data=data, filename="contract.docx")
    edited = b"edited-docx-by-user"
    new_key = update_draft(draft_id, data=edited, filename="contract-edited.docx")
    assert new_key is not None
    entry = get_draft(draft_id)
    assert entry is not None
    assert entry.data == edited
    assert entry.filename == "contract-edited.docx"
    assert entry.content_key == content_key_for_bytes(edited)


def test_update_draft_ignores_stale_callback_key():
    data = b"draft-v1"
    draft_id = store_draft(data=data, filename="c.docx")
    entry = get_draft(draft_id)
    assert entry is not None
    entry.onlyoffice_session_key = "session-abc"

    result = update_draft(draft_id, data=b"stale-edit", callback_key="wrong-key")
    assert result is None
    assert get_draft(draft_id).data == data
