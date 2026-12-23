"""Chuẩn hoá đoạn thô thành bản ghi lá bài đúng shape mà ứng dụng TS đọc.

Chỉ chuẩn hoá khoảng trắng và dấu câu (bỏ dấu `_italic_`, `--` → `—`); không sửa chữ của
Waite. Keywords là các cụm tách từ chính meaning, không viết thêm.

Implements: FR-DECK-002
"""

from __future__ import annotations

import re

from cards import CardRef, catalogue
from extract import RawEntry
from sources.registry import WAITE_TEXT

MAX_KEYWORDS = 8
MAX_KEYWORD_WORDS = 4

_KEYWORD_SPLIT = re.compile(r"[,;:.!?()]|—")
# "it is a card of valor" → "valor"; "he symbolizes established strength" → "established strength".
_CARD_OF = re.compile(r"\ba card of\s+(?P<x>.+)$")
_SUBJECT_VERB = re.compile(
    r"^(?:it|he|she|this card|the card)\s+(?:also\s+|further\s+)?"
    r"(?:symbolizes|signifies|means|represents|foretells)\s+(?P<x>.+)$"
)
_IT_IS = re.compile(r"^it is\s+(?:also\s+|further\s+)?(?P<x>.+)$")
_LEADING = re.compile(
    r"^(?:and|or|also|but|even|then|sometimes|generally|especially|in fine|hence|yet|usually|"
    r"however|perhaps|giving|a|an|the|their|his|her|its)\s+"
)
# Cụm dẫn chuyện của Waite (mệnh đề có động từ, phủ định, đại từ, trạng ngữ), không phải keyword.
_DROP_PREFIXES = (
    "according to", "another", "by another", "in ", "on ", "for ", "if ", "i ", "as ", "that ",
    "this ", "these ", "those ", "there ", "who ", "which ", "with ", "beside ", "one ", "he ",
    "she ", "they ", "it ", "signifies", "card ",
)
_DROP_EXACT = {
    "also", "and", "or", "as", "for", "however", "usually", "otherwise", "that is", "generally",
    "etc", "so forth", "for example", "same", "in practice", "in the main", "who has", "then",
}
_VERB = re.compile(
    r"\b(?:is|are|was|were|be|been|has|have|had|gives|give|says|say|signifies|remains|vary|"
    r"varies|shows|represents|speaks|will|may|can|must|should|would)\b"
)
_NEGATION = re.compile(r"\b(?:not|no|none|nothing)\b")


def clean_text(text: str) -> str:
    text = text.replace("_", "")
    text = re.sub(r"\[Symbol:\s*Infinity\]", "∞", text)
    text = text.replace("--", "—")
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\s+([,;:.!?])", r"\1", text)
    return re.sub(r"\s*—\s*", "—", text)


_SENTENCE_END = re.compile(r"[.!?][\"'”’)]*$")


def complete_sentences(text: str) -> str:
    """Bỏ mẩu câu dở ở cuối (câu mô tả bị marker `Divinatory Meanings` cắt ngang)."""
    if not text or _SENTENCE_END.search(text):
        return text
    cut = max(text.rfind(". "), text.rfind("! "), text.rfind("? "))
    return text[: cut + 1] if cut > 0 else text


def _keyword_phrase(raw: str) -> str | None:
    phrase = raw.strip().strip("'\"").strip().lower()
    if not phrase or _NEGATION.search(phrase):
        return None
    for pattern in (_CARD_OF, _SUBJECT_VERB, _IT_IS):
        match = pattern.search(phrase)
        if match:
            phrase = match["x"].strip()
            break
    while True:
        stripped = _LEADING.sub("", phrase)
        if stripped == phrase:
            break
        phrase = stripped
    if (
        not phrase
        or phrase in _DROP_EXACT
        or phrase.startswith(_DROP_PREFIXES)
        or phrase.startswith("many ")
        or (" " in phrase and _VERB.search(phrase))
        or len(phrase.split()) > MAX_KEYWORD_WORDS
    ):
        return None
    return phrase


def extract_keywords(meaning: str, limit: int = MAX_KEYWORDS) -> list[str]:
    """Cụm ngắn (≤ 4 từ) tách từ meaning theo dấu câu, chữ thường, tối đa `limit` cụm.

    Không cụm nào đạt điều kiện → dùng nguyên cụm đầu tiên của meaning (vẫn là chữ của Waite).
    """
    pieces = [p for p in (raw.strip().lower() for raw in _KEYWORD_SPLIT.split(meaning)) if p]
    keywords: list[str] = []
    for raw in pieces:
        phrase = _keyword_phrase(raw)
        if phrase and phrase not in keywords:
            keywords.append(phrase)
        if len(keywords) == limit:
            break
    return keywords or pieces[:1]


def build_card(ref: CardRef, raw: RawEntry, *, content_version: str, image_meta: dict | None = None) -> dict:
    upright = clean_text(raw.upright)
    reversed_ = clean_text(raw.reversed)
    image = image_meta or {}
    return {
        "id": ref.id,
        "slug": ref.slug,
        "name_en": ref.name_en,
        "arcana": ref.arcana,
        "suit": ref.suit,
        "number": ref.number,
        "keywords": {"upright": extract_keywords(upright), "reversed": extract_keywords(reversed_)},
        "meaning": {"upright": upright, "reversed": reversed_},
        "description": complete_sentences(clean_text(raw.description)),
        "image": f"/tarot/cards/{ref.slug}.webp",
        "thumb": f"/tarot/cards/thumbs/{ref.slug}.webp",
        "image_source": image.get("image_source"),
        "image_license": image.get("image_license"),
        "source_reference": WAITE_TEXT.reference(raw.section),
        "content_version": content_version,
    }


def build_cards(
    parsed: dict[str, RawEntry],
    *,
    content_version: str,
    image_meta: dict[str, dict] | None = None,
) -> tuple[list[dict], list[str]]:
    """Dựng lá theo thứ tự canonical; lá thiếu đoạn nguồn → lỗi theo lá, không bịa nội dung."""
    cards: list[dict] = []
    errors: list[str] = []
    for ref in catalogue():
        raw = parsed.get(ref.id)
        label = f"{ref.id} ({ref.slug})"
        if raw is None:
            errors.append(f"{label}: divinatory meaning not found in source text")
            continue
        missing = [name for name in ("upright", "reversed", "description") if not getattr(raw, name).strip()]
        if missing:
            errors.append(f"{label}: source text has no {', '.join(missing)}")
            continue
        meta = (image_meta or {}).get(ref.slug)
        cards.append(build_card(ref, raw, content_version=content_version, image_meta=meta))
    return cards, errors
