"""Contract constructor specs — questionnaire-driven legal document generation."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from src.services.extraction_datasets import resolve_field_path

_CONSTRUCTORS_DIR = Path(__file__).resolve().parents[2] / "docs" / "constructors"
_CACHE: dict[str, dict[str, Any]] = {}


def _load_spec(path: Path) -> dict[str, Any]:
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


def list_constructors() -> list[dict[str, Any]]:
    if not _CONSTRUCTORS_DIR.is_dir():
        return []
    items: list[dict[str, Any]] = []
    for path in sorted(_CONSTRUCTORS_DIR.glob("*.json")):
        data = _load_spec(path)
        cid = str(data.get("constructor_id") or path.stem)
        items.append({
            "constructor_id": cid,
            "title": data.get("title") or cid,
            "description": data.get("description"),
            "doc_type": data.get("doc_type"),
        })
    return items


def get_constructor(constructor_id: str) -> dict[str, Any] | None:
    if constructor_id in _CACHE:
        return _CACHE[constructor_id]
    path = _CONSTRUCTORS_DIR / f"{constructor_id}.json"
    if not path.is_file():
        for candidate in _CONSTRUCTORS_DIR.glob("*.json"):
            data = _load_spec(candidate)
            if str(data.get("constructor_id")) == constructor_id:
                path = candidate
                break
        else:
            return None
    spec = _load_spec(path)
    _CACHE[constructor_id] = spec
    return spec


def iter_questions(spec: dict[str, Any]) -> list[dict[str, Any]]:
    questions: list[dict[str, Any]] = []
    for section in spec.get("sections") or []:
        for question in section.get("questions") or []:
            q = dict(question)
            q["section_id"] = section.get("id")
            q["section_title"] = section.get("title")
            questions.append(q)
    return questions


def _resolve_answer_value(answers: dict[str, Any], path: str) -> Any:
    if not path:
        return None
    if path in answers:
        return answers[path]
    if "." in path or "[" in path:
        return resolve_field_path(answers, path)
    return answers.get(path)


def evaluate_when(when: dict[str, Any] | None, answers: dict[str, Any]) -> bool:
    if not when:
        return True
    value = _resolve_answer_value(answers, str(when.get("path") or ""))
    if "equals" in when:
        return value == when["equals"]
    if "in" in when:
        return value in when["in"]
    if "not_in" in when:
        return value not in when["not_in"]
    return True


def is_question_visible(question: dict[str, Any], answers: dict[str, Any]) -> bool:
    return evaluate_when(question.get("visible_when"), answers)


def answers_from_questionnaire(spec: dict[str, Any], raw_answers: dict[str, Any]) -> dict[str, Any]:
    """Map question ids to construct.* paths."""
    merged: dict[str, Any] = dict(raw_answers)
    for question in iter_questions(spec):
        qid = question.get("id")
        maps_to = question.get("maps_to")
        if not qid or not maps_to:
            continue
        if qid in raw_answers and maps_to not in merged:
            merged[maps_to] = raw_answers[qid]
    construct = merged.get("construct")
    if not isinstance(construct, dict):
        construct = {}
    for question in iter_questions(spec):
        maps_to = question.get("maps_to")
        qid = question.get("id")
        if not isinstance(maps_to, str) or not maps_to.startswith("construct."):
            continue
        key = maps_to.split(".", 1)[1]
        if qid in raw_answers:
            construct[key] = raw_answers[qid]
    if construct:
        merged["construct"] = construct
    return merged


def validate_answers(spec: dict[str, Any], raw_answers: dict[str, Any]) -> list[str]:
    answers = answers_from_questionnaire(spec, raw_answers)
    errors: list[str] = []
    for question in iter_questions(spec):
        if not is_question_visible(question, answers):
            continue
        if question.get("required", True) is False:
            continue
        qid = str(question.get("id") or "")
        maps_to = str(question.get("maps_to") or "")
        value = raw_answers.get(qid)
        if value is None or value == "":
            value = _resolve_answer_value(answers, maps_to)
        if value is None or value == "":
            label = question.get("label") or qid
            errors.append(f"Не заполнен вопрос: {label}")
    return errors


def _set_nested(target: dict[str, Any], path: str, value: Any) -> None:
    if "." not in path:
        target[path] = value
        return
    head, tail = path.split(".", 1)
    section = target.get(head)
    if not isinstance(section, dict):
        section = {}
        target[head] = section
    if "." in tail:
        _set_nested(section, tail, value)
    else:
        section[tail] = value


def answers_to_document_fields(
    spec: dict[str, Any],
    raw_answers: dict[str, Any],
    parties_fields: dict[str, Any] | None = None,
) -> dict[str, Any]:
    answers = answers_from_questionnaire(spec, raw_answers)
    fields: dict[str, Any] = dict(parties_fields or {})
    fields["doc_type"] = spec.get("doc_type")
    fields["_constructor_id"] = spec.get("constructor_id")
    fields["_constructor_draft"] = True

    construct: dict[str, Any] = {}
    if isinstance(fields.get("construct"), dict):
        construct.update(fields["construct"])
    if isinstance(answers.get("construct"), dict):
        construct.update(answers["construct"])
    for question in iter_questions(spec):
        maps_to = question.get("maps_to")
        if not isinstance(maps_to, str) or not maps_to.startswith("construct."):
            continue
        key = maps_to.split(".", 1)[1]
        qid = question.get("id")
        value = raw_answers.get(qid) if qid else None
        if value is None:
            value = _resolve_answer_value(answers, maps_to)
        if value is not None and value != "":
            construct[key] = value
    fields["construct"] = construct

    for mapping in spec.get("field_mappings") or []:
        src = mapping.get("from")
        dst = mapping.get("to")
        if not isinstance(src, str) or not isinstance(dst, str):
            continue
        value = _resolve_answer_value(answers, src)
        if value is not None and value != "":
            _set_nested(fields, dst, value)

    financial = fields.get("financial")
    if not isinstance(financial, dict):
        financial = {}
        fields["financial"] = financial
    if not financial.get("currency"):
        financial["currency"] = "KZT"

    return fields


def constructor_for_doc_type(doc_type: str) -> dict[str, Any] | None:
    for item in list_constructors():
        if item.get("doc_type") == doc_type:
            return get_constructor(str(item["constructor_id"]))
    return None
