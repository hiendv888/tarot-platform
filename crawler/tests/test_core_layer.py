"""Lớp nghĩa chung hiện đại + mô tả hình: header, cặp keywords/meaning theo chiều, ràng buộc nội dung.

Implements: FR-DECK-013, FR-DECK-014
"""

from __future__ import annotations

import json
from pathlib import Path

from conftest import CORE_MEANING, make_core, write_core, write_images, write_vi
from core_layer import validate_core
from export import export_dataset
from settings import Paths
from validate import validate_dataset

CV = "2026.12.23-1"
REPO = Path(__file__).resolve().parents[2]


def test_valid_core_layer_has_no_errors(valid_cards):
    assert validate_core(make_core(valid_cards), valid_cards) == []


def test_keywords_and_meaning_of_one_orientation_are_null_together(valid_cards):
    layer = make_core(valid_cards)
    layer["cards"]["the-fool"]["meaning"]["reversed"] = None
    layer["cards"]["the-fool"]["keywords"]["reversed"] = None
    layer["cards"]["death"]["imagery"] = None
    assert validate_core(layer, valid_cards) == []

    layer["cards"]["the-star"]["meaning"]["upright"] = None
    errors = validate_core(layer, valid_cards)
    assert any(e.startswith("major_17 (the-star)") and "null together" in e for e in errors)


def test_content_rules_name_card_field_and_problem(valid_cards):
    layer = make_core(valid_cards)
    layer["cards"]["death"]["meaning"]["upright"] = CORE_MEANING + " Người hỏi chắc chắn sẽ thay đổi."
    layer["cards"]["the-sun"]["imagery"] = "Ngắn quá."
    layer["cards"]["the-moon"]["keywords"]["upright"] = ["Viết Hoa", "a", "b", "c"]
    layer["cards"]["the-tower"]["meaning"]["reversed"] = CORE_MEANING.replace("Lá này", "The Tower")

    errors = validate_core(layer, valid_cards)

    assert any(e.startswith("major_13 (death)") and "meaning.upright" in e and "chắc chắn sẽ" in e for e in errors)
    assert any(e.startswith("major_19 (the-sun)") and "imagery length" in e for e in errors)
    assert any(e.startswith("major_18 (the-moon)") and "keywords.upright bad item" in e for e in errors)
    assert any(e.startswith("major_16 (the-tower)") and "card name" in e for e in errors)


def test_header_status_and_deck_version_are_checked(valid_cards):
    layer = make_core(valid_cards)
    layer["deck_content_version"] = "2020.01.01-1"
    layer["review_status"] = "draft"
    del layer["cards"]["the-star"]

    errors = validate_core(layer, valid_cards)

    for needle in ("deck_content_version", "review_status", "major_17 (the-star): missing"):
        assert any(needle in e for e in errors), needle


def test_dataset_validation_checks_core_file_when_present(tmp_path, valid_cards):
    paths = Paths.for_root(tmp_path)
    write_images(tmp_path, valid_cards)
    export_dataset(valid_cards, paths, content_version=CV, sources=[])
    write_vi(tmp_path, valid_cards)
    write_core(tmp_path, valid_cards)
    assert validate_dataset(paths) == []

    layer = make_core(valid_cards)
    layer["cards"]["the-fool"]["imagery"] = "x" * 500
    (tmp_path / "data" / "tarot" / "interpretations" / "core.json").write_text(json.dumps(layer), encoding="utf-8")
    assert any("core.json imagery length" in e for e in validate_dataset(paths))


def test_repository_core_layer_matches_repository_deck():
    deck = json.loads((REPO / "data" / "tarot" / "deck.json").read_text(encoding="utf-8"))
    layer = json.loads((REPO / "data" / "tarot" / "interpretations" / "core.json").read_text(encoding="utf-8"))

    assert validate_core(layer, deck) == []
    assert layer["review_status"] in {"llm-reviewed", "approved"}
    fool = layer["cards"]["the-fool"]
    assert "khởi đầu mới" in fool["keywords"]["upright"]
    assert all(layer["cards"][c["slug"]]["imagery"] for c in deck)
