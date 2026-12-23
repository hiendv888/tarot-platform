"""Fixture dùng chung cho test crawler.

Implements: FR-DECK-002, FR-DECK-004
"""

from __future__ import annotations

from pathlib import Path

import pytest

from cards import catalogue

FIXTURES = Path(__file__).parent / "fixtures"
CONTENT_VERSION = "2026.12.23-1"


def make_card(ref, content_version: str = CONTENT_VERSION) -> dict:
    """Một lá hợp lệ theo schema, nội dung giả — chỉ dùng cho test validate/export."""
    return {
        "id": ref.id,
        "slug": ref.slug,
        "name_en": ref.name_en,
        "arcana": ref.arcana,
        "suit": ref.suit,
        "number": ref.number,
        "keywords": {"upright": ["kw up"], "reversed": ["kw rev"]},
        "meaning": {
            "upright": f"Upright meaning of {ref.name_en}.",
            "reversed": f"Reversed meaning of {ref.name_en}.",
        },
        "description": f"Description of {ref.name_en}.",
        "image": f"/tarot/cards/{ref.slug}.webp",
        "thumb": f"/tarot/cards/thumbs/{ref.slug}.webp",
        "image_source": None,
        "image_license": None,
        "source_reference": {
            "title": "The Illustrated Key to the Tarot",
            "author": "A. E. Waite",
            "year": 1918,
            "url": "https://www.gutenberg.org/ebooks/43548",
            "license": "Public domain",
            "section": "test fixture",
        },
        "content_version": content_version,
    }


@pytest.fixture
def valid_cards() -> list[dict]:
    return [make_card(ref) for ref in catalogue()]


@pytest.fixture(scope="session")
def sample_text() -> str:
    return (FIXTURES / "waite_sample.txt").read_text(encoding="utf-8")
