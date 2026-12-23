"""validate kiểm lớp tiếng Việt `data/tarot/i18n/vi.json`: đủ 78 slug, không trường rỗng, khớp bản EN.

Implements: FR-DECK-006, FR-DECK-004
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

from conftest import make_vi, write_images, write_vi
from export import export_dataset
from settings import Paths
from validate import validate_dataset, validate_vi

CV = "2026.12.23-1"
REPO_VI = Path(__file__).resolve().parents[2] / "data" / "tarot" / "i18n" / "vi.json"
REPO_DECK = Path(__file__).resolve().parents[2] / "data" / "tarot" / "deck.json"


def test_complete_vi_layer_has_no_errors(valid_cards):
    assert validate_vi(make_vi(valid_cards), valid_cards) == []


def test_missing_slug_is_rejected(valid_cards):
    vi = make_vi(valid_cards)
    del vi["cards"]["the-fool"]

    errors = validate_vi(vi, valid_cards)

    assert any(e.startswith("major_00 (the-fool)") and "vi.json" in e for e in errors)


def test_empty_fields_are_rejected(valid_cards):
    vi = make_vi(valid_cards)
    vi["cards"]["death"]["name_vi"] = " "
    vi["cards"]["ten-of-cups"]["meaning_vi"]["reversed"] = ""
    vi["cards"]["king-of-pentacles"]["keywords_vi"]["upright"] = ["", "x"]

    errors = validate_vi(vi, valid_cards)

    assert any(e.startswith("major_13 (death)") and "name_vi" in e for e in errors)
    assert any(e.startswith("cups_10 (ten-of-cups)") and "meaning_vi.reversed" in e for e in errors)
    assert any(e.startswith("pentacles_14 (king-of-pentacles)") and "keywords_vi.upright" in e for e in errors)


def test_translation_longer_than_one_and_a_half_times_source_is_rejected(valid_cards):
    vi = make_vi(valid_cards)
    source = valid_cards[1]["meaning"]["upright"]
    vi["cards"]["the-magician"]["meaning_vi"]["upright"] = "x" * (int(len(source) * 1.5) + 1)

    errors = validate_vi(vi, valid_cards)

    assert any(e.startswith("major_01 (the-magician)") and "1.5" in e for e in errors)


def test_keyword_count_must_match_english(valid_cards):
    vi = make_vi(valid_cards)
    vi["cards"]["the-star"]["keywords_vi"]["reversed"].append("thừa")

    errors = validate_vi(vi, valid_cards)

    assert any(e.startswith("major_17 (the-star)") and "keywords_vi.reversed" in e for e in errors)


def test_header_fields_and_unknown_slug_are_checked(valid_cards):
    vi = make_vi(valid_cards)
    vi["content_version"] = "2020.01.01-1"
    vi["review_status"] = ""
    vi["cards"]["the-joker"] = copy.deepcopy(vi["cards"]["the-fool"])

    errors = validate_vi(vi, valid_cards)

    assert any("content_version" in e for e in errors)
    assert any("review_status" in e for e in errors)
    assert any("unknown slug the-joker" in e for e in errors)


def test_dataset_validation_requires_vi_file(tmp_path, valid_cards):
    paths = Paths.for_root(tmp_path)
    write_images(tmp_path, valid_cards)
    export_dataset(valid_cards, paths, content_version=CV, sources=[])

    assert any("vi.json" in e for e in validate_dataset(paths))
    write_vi(tmp_path, valid_cards)
    assert validate_dataset(paths) == []


def test_repository_vi_layer_matches_repository_deck():
    deck = json.loads(REPO_DECK.read_text(encoding="utf-8"))
    vi = json.loads(REPO_VI.read_text(encoding="utf-8"))

    assert validate_vi(vi, deck) == []
    assert vi["review_status"] == "approved"
    assert vi["reviewed_by"] == "chủ dự án"
    assert vi["translator"] == "machine-assisted"
    assert len(vi["cards"]) == 78
    assert vi["cards"]["the-fool"]["name_vi"] == "Chàng Khờ"
    assert vi["cards"]["wheel-of-fortune"]["name_vi"] == "Vòng Quay May Mắn"
    assert vi["cards"]["ace-of-wands"]["name_vi"] == "Át Gậy"
    assert vi["cards"]["page-of-cups"]["name_vi"] == "Tiểu Đồng Cốc"
    assert vi["cards"]["knight-of-swords"]["name_vi"] == "Hiệp Sĩ Kiếm"
    assert vi["cards"]["king-of-pentacles"]["name_vi"] == "Vua Tiền"
