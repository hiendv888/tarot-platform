"""Cổng tất định cho lớp nghĩa chung hiện đại + mô tả hình `data/tarot/interpretations/core.json`.

Nội dung do LLM soạn offline theo `crawler/prompts/core-authoring.v1.md`, LLM khác duyệt theo
`core-review.v1.md`, imagery đối chiếu ảnh thật theo `imagery-verify.v1.md` (INPUT 2026-12-23; bản ghi quy
trình ở `crawler/audit/core-2026.12.23-1/`). Validate dùng chung cụm cấm với lớp chủ đề.

Implements: FR-DECK-013, FR-DECK-014
"""

from __future__ import annotations

from topics import BANNED_RE, MARKUP_RE, ORIENTATIONS, validate_header

MEANING_CHARS = (250, 550)
IMAGERY_CHARS = (200, 450)
KEYWORDS_PER_ORIENTATION = (4, 6)
KEYWORD_WORDS = (1, 6)
PROVENANCE_KEYS = ("generator_model", "reviewer_model", "authoring_prompt", "review_prompt", "grounding_source", "generated_at")


def _text_problems(text: str, limits: tuple[int, int], name_en: str) -> list[str]:
    problems: list[str] = []
    n = len(text.strip())
    if not limits[0] <= n <= limits[1]:
        problems.append(f"length {n} outside {limits[0]}–{limits[1]}")
    hits = [p for p, rx in BANNED_RE if rx.search(text)]
    if hits:
        problems.append("banned phrase: " + ", ".join(hits))
    if MARKUP_RE.search(text):
        problems.append("markup or emoji")
    if name_en and name_en.lower() in text.lower():
        problems.append(f"card name {name_en!r}")
    return problems


def _keyword_problems(words: object) -> list[str]:
    if not isinstance(words, list) or not KEYWORDS_PER_ORIENTATION[0] <= len(words) <= KEYWORDS_PER_ORIENTATION[1]:
        return [f"needs {KEYWORDS_PER_ORIENTATION[0]}–{KEYWORDS_PER_ORIENTATION[1]} items"]
    problems: list[str] = []
    for w in words:
        if not isinstance(w, str) or w != w.lower() or not KEYWORD_WORDS[0] <= len(w.split()) <= KEYWORD_WORDS[1]:
            problems.append(f"bad item {w!r}")
        elif any(rx.search(w) for _, rx in BANNED_RE):
            problems.append(f"banned item {w!r}")
    if len(set(map(str, words))) != len(words):
        problems.append("duplicate items")
    return problems


def validate_core(layer: object, cards: list[dict]) -> list[str]:
    """Header + provenance, khớp phiên bản deck, đủ slug; mỗi chiều: keywords và meaning cùng `null` hoặc cùng
    hợp lệ (không trộn với Waite); imagery `null` hoặc hợp lệ."""
    if not isinstance(layer, dict):
        return ["core.json: not a JSON object"]
    errors = validate_header(layer, cards, "core.json", PROVENANCE_KEYS)
    entries = layer.get("cards")
    if not isinstance(entries, dict):
        return [*errors, "core.json: cards is not an object"]
    for card in cards:
        slug = card.get("slug")
        label = f"{card.get('id', '?')} ({slug})"
        entry = entries.get(slug)
        if not isinstance(entry, dict):
            errors.append(f"{label}: missing in core.json")
            continue
        name_en = card.get("name_en", "")
        keywords = entry.get("keywords") if isinstance(entry.get("keywords"), dict) else {}
        meanings = entry.get("meaning") if isinstance(entry.get("meaning"), dict) else {}
        for o in ORIENTATIONS:
            kw, text = keywords.get(o), meanings.get(o)
            if (kw is None) != (text is None):
                errors.append(f"{label}: core.json keywords.{o} and meaning.{o} must be null together")
            if kw is not None:
                errors += [f"{label}: core.json keywords.{o} {p}" for p in _keyword_problems(kw)]
            if text is not None:
                if not isinstance(text, str) or not text.strip():
                    errors.append(f"{label}: core.json meaning.{o} empty")
                else:
                    errors += [f"{label}: core.json meaning.{o} {p}" for p in _text_problems(text, MEANING_CHARS, name_en)]
        imagery = entry.get("imagery")
        if imagery is not None:
            if not isinstance(imagery, str) or not imagery.strip():
                errors.append(f"{label}: core.json imagery empty")
            else:
                errors += [f"{label}: core.json imagery {p}" for p in _text_problems(imagery, IMAGERY_CHARS, name_en)]
    known = {c.get("slug") for c in cards}
    for slug in sorted(set(entries) - known):
        errors.append(f"core.json: unknown slug {slug}")
    return errors
