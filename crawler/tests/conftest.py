"""Fixture dùng chung cho test crawler.

Implements: FR-DECK-002, FR-DECK-003, FR-DECK-004
"""

from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image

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
        "image_source": f"https://commons.wikimedia.org/wiki/File:{ref.slug}.jpg",
        "image_license": "Public domain",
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


def write_images(root: Path, cards: list[dict]) -> None:
    """Ảnh WebP nhỏ cho từng lá + card back, đủ để `validate` qua phần ảnh."""
    for card in cards:
        for rel, size in ((card["image"], (54, 90)), (card["thumb"], (18, 30))):
            path = root / "public" / rel.lstrip("/")
            path.parent.mkdir(parents=True, exist_ok=True)
            Image.new("RGB", size, (48, 36, 77)).save(path, "WEBP", quality=80)
    back = root / "public" / "tarot" / "card-back.webp"
    back.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (600, 1000), (48, 36, 77)).save(back, "WEBP", quality=80)


@pytest.fixture
def valid_cards() -> list[dict]:
    return [make_card(ref) for ref in catalogue()]


@pytest.fixture(scope="session")
def sample_text() -> str:
    return (FIXTURES / "waite_sample.txt").read_text(encoding="utf-8")
