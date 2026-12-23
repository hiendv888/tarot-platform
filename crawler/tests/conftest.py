"""Fixture dùng chung cho test crawler.

Implements: FR-DECK-002, FR-DECK-003, FR-DECK-004, FR-DECK-006
"""

from __future__ import annotations

import json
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


def make_vi(cards: list[dict], content_version: str = CONTENT_VERSION) -> dict:
    """Lớp tiếng Việt hợp lệ (nội dung giả) cho đúng các lá truyền vào."""
    return {
        "content_version": content_version,
        "review_status": "draft",
        "translator": "machine-assisted",
        "cards": {
            card["slug"]: {
                "name_vi": f"Lá {card['number']}",
                "keywords_vi": {
                    "upright": ["từ xuôi"] * len(card["keywords"]["upright"]),
                    "reversed": ["từ ngược"] * len(card["keywords"]["reversed"]),
                },
                "meaning_vi": {"upright": "Nghĩa xuôi.", "reversed": "Nghĩa ngược."},
            }
            for card in cards
        },
    }


def write_vi(root: Path, cards: list[dict]) -> None:
    path = root / "data" / "tarot" / "i18n" / "vi.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(make_vi(cards), ensure_ascii=False), encoding="utf-8")


@pytest.fixture
def valid_cards() -> list[dict]:
    return [make_card(ref) for ref in catalogue()]


@pytest.fixture(scope="session")
def sample_text() -> str:
    return (FIXTURES / "waite_sample.txt").read_text(encoding="utf-8")


CORE_MEANING = (
    "Lá này gợi ý một khởi đầu mới, khi người hỏi đứng trước một chặng đường chưa có bản đồ nhưng mở ra nhiều "
    "khả năng. Năng lượng của lá là sự hồn nhiên, tò mò và dám tin vào hành trình hơn là đòi mọi thứ phải rõ "
    "ràng từ trước. Mặt cần lưu ý là sự bốc đồng khi thiếu một chút tỉnh táo."
)
CORE_IMAGERY = (
    "Một nhân vật trẻ mặc áo hoa văn sặc sỡ đứng ở mép vực trên núi cao, mặt ngước về phía bầu trời vàng rực. "
    "Một tay cầm bông hồng trắng, tay kia cầm cây gậy vắt túi hành lý qua vai, một chú chó trắng nhảy bên chân."
)


def make_core(cards: list[dict], content_version: str = CONTENT_VERSION) -> dict:
    """Lớp core hợp lệ (nội dung giả nhưng đúng ràng buộc độ dài) cho đúng các lá truyền vào."""
    return {
        "content_version": content_version,
        "deck_content_version": content_version,
        "language": "vi",
        "review_status": "llm-reviewed",
        "fields": ["keywords", "meaning", "imagery"],
        "provenance": {
            "generator_model": "gen",
            "reviewer_model": "rev",
            "authoring_prompt": "core-authoring-v1",
            "review_prompt": "core-review-v1",
            "grounding_source": "gutenberg-43548",
            "generated_at": "2026-12-23",
        },
        "cards": {
            card["slug"]: {
                "keywords": {
                    "upright": ["khởi đầu mới", "tự do", "hồn nhiên", "tin vào hành trình"],
                    "reversed": ["liều lĩnh", "thiếu chuẩn bị", "chần chừ", "sợ rủi ro"],
                },
                "meaning": {"upright": CORE_MEANING, "reversed": CORE_MEANING.replace("khởi đầu mới", "bước đi vội")},
                "imagery": CORE_IMAGERY,
            }
            for card in cards
        },
    }


def write_core(root: Path, cards: list[dict]) -> None:
    path = root / "data" / "tarot" / "interpretations" / "core.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(make_core(cards), ensure_ascii=False), encoding="utf-8")
