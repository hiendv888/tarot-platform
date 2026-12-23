"""JSON Schema (draft 2020-12) của một lá — export ra `data/tarot/schema.json`.

Implements: FR-DECK-004, FR-DECK-005
"""

from __future__ import annotations

from cards import SUITS

_TEXT = {"type": "string", "minLength": 1}
_KEYWORDS = {
    "type": "array",
    "minItems": 1,
    "maxItems": 8,
    "items": {"type": "string", "minLength": 1, "pattern": "^[^A-Z]+$"},
}


def _pair(item: dict) -> dict:
    return {
        "type": "object",
        "additionalProperties": False,
        "required": ["upright", "reversed"],
        "properties": {"upright": item, "reversed": item},
    }


CARD_SCHEMA: dict = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "$id": "urn:tarot-platform:deck:card",
    "title": "Tarot card (Rider–Waite–Smith, text by A. E. Waite)",
    "type": "object",
    "additionalProperties": False,
    "required": [
        "id", "slug", "name_en", "arcana", "suit", "number", "keywords", "meaning", "description",
        "image", "thumb", "image_source", "image_license", "source_reference", "content_version",
    ],
    "properties": {
        "id": {
            "type": "string",
            "pattern": "^(major_(0[0-9]|1[0-9]|2[01])|(wands|cups|swords|pentacles)_(0[1-9]|1[0-4]))$",
        },
        "slug": {"type": "string", "pattern": "^[a-z]+(-[a-z]+)*$"},
        "name_en": _TEXT,
        "arcana": {"enum": ["major", "minor"]},
        "suit": {"enum": [None, *SUITS]},
        "number": {"type": "integer", "minimum": 0, "maximum": 21},
        "keywords": _pair(_KEYWORDS),
        "meaning": _pair(_TEXT),
        "description": _TEXT,
        "image": {"type": "string", "pattern": "^/tarot/cards/[a-z]+(-[a-z]+)*\\.webp$"},
        "thumb": {"type": "string", "pattern": "^/tarot/cards/thumbs/[a-z]+(-[a-z]+)*\\.webp$"},
        "image_source": {"type": "string", "pattern": "^https://commons\\.wikimedia\\.org/wiki/File:"},
        "image_license": _TEXT,
        "source_reference": {
            "type": "object",
            "additionalProperties": False,
            "required": ["title", "author", "year", "url", "license", "section"],
            "properties": {
                "title": _TEXT,
                "author": _TEXT,
                "year": {"type": "integer"},
                "url": {"type": "string", "pattern": "^https://"},
                "license": _TEXT,
                "section": _TEXT,
            },
        },
        "content_version": {"type": "string", "pattern": "^\\d{4}\\.\\d{2}\\.\\d{2}-\\d+$"},
    },
    "allOf": [
        {
            "if": {"properties": {"arcana": {"const": "major"}}},
            "then": {"properties": {"suit": {"const": None}, "id": {"pattern": "^major_"}}},
            "else": {
                "properties": {
                    "suit": {"enum": list(SUITS)},
                    "number": {"minimum": 1, "maximum": 14},
                    "id": {"pattern": "^(wands|cups|swords|pentacles)_"},
                }
            },
        }
    ],
}
