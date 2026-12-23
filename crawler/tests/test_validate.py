"""validate báo lỗi theo từng lá và thoát ≠ 0 khi dataset sai.

Implements: FR-DECK-003, FR-DECK-004, FR-DECK-005
"""

from __future__ import annotations

import copy
import json

import main
from conftest import write_images, write_vi
from export import export_dataset
from settings import Paths
from validate import validate_cards, validate_dataset

CV = "2026.12.23-1"


def test_complete_deck_has_no_errors(valid_cards):
    assert validate_cards(valid_cards) == []


def test_77_cards_is_rejected(valid_cards):
    errors = validate_cards(valid_cards[:-1])
    assert any("expected 78 cards, got 77" in e for e in errors)
    assert any("missing card: pentacles_14 (king-of-pentacles)" in e for e in errors)


def test_duplicate_slug_is_rejected(valid_cards):
    cards = copy.deepcopy(valid_cards)
    cards[1]["slug"] = cards[0]["slug"]
    errors = validate_cards(cards)
    assert any("duplicate slug: the-fool" in e for e in errors)


def test_duplicate_id_is_rejected(valid_cards):
    cards = copy.deepcopy(valid_cards)
    cards[2]["id"] = cards[1]["id"]
    errors = validate_cards(cards)
    assert any("duplicate id: major_01" in e for e in errors)


def test_blank_meaning_is_reported_on_that_card(valid_cards):
    cards = copy.deepcopy(valid_cards)
    cards[5]["meaning"]["reversed"] = "   "
    errors = validate_cards(cards)
    assert any(e.startswith("major_05 (the-hierophant)") and "meaning.reversed" in e for e in errors)


def test_schema_violation_is_reported_on_that_card(valid_cards):
    cards = copy.deepcopy(valid_cards)
    cards[3]["arcana"] = "trump"
    cards[30]["keywords"]["upright"] = ["k"] * 9
    errors = validate_cards(cards)
    assert any(e.startswith("major_03 (the-empress)") and "arcana" in e for e in errors)
    assert any(e.startswith(f"{cards[30]['id']} ") and "keywords/upright" in e for e in errors)


def test_exported_dataset_passes_validation(tmp_path, valid_cards):
    paths = Paths.for_root(tmp_path)
    write_images(tmp_path, valid_cards)
    write_vi(tmp_path, valid_cards)
    manifest = export_dataset(valid_cards, paths, content_version=CV, sources=[])

    assert manifest["counts"] == {
        "major": 22, "wands": 14, "cups": 14, "swords": 14, "pentacles": 14, "total": 78,
    }
    assert manifest["content_version"] == CV
    assert "major/the-fool.json" in manifest["files"]
    assert (paths.cards_dir / "cups" / "ten-of-cups.json").is_file()
    deck = json.loads(paths.deck_file.read_text(encoding="utf-8"))
    assert [c["id"] for c in deck] == [c["id"] for c in valid_cards]
    schema = json.loads(paths.schema_file.read_text(encoding="utf-8"))
    assert schema["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert validate_dataset(paths) == []


def test_tampered_card_file_breaks_manifest_checksum(tmp_path, valid_cards):
    paths = Paths.for_root(tmp_path)
    write_images(tmp_path, valid_cards)
    write_vi(tmp_path, valid_cards)
    export_dataset(valid_cards, paths, content_version=CV, sources=[])
    target = paths.cards_dir / "major" / "the-fool.json"
    card = json.loads(target.read_text(encoding="utf-8"))
    card["meaning"]["upright"] = "Edited by hand."
    target.write_text(json.dumps(card), encoding="utf-8")

    errors = validate_dataset(paths)
    assert any("major/the-fool.json" in e and "sha256" in e for e in errors)


def test_cli_validate_exits_non_zero_on_77_cards(tmp_path, valid_cards, capsys):
    paths = Paths.for_root(tmp_path)
    export_dataset(valid_cards[:-1], paths, content_version=CV, sources=[])

    code = main.main(["--mode", "validate", "--root", str(tmp_path)])

    assert code != 0
    assert "expected 78 cards, got 77" in capsys.readouterr().out


def test_cli_validate_exits_zero_on_valid_dataset(tmp_path, valid_cards):
    paths = Paths.for_root(tmp_path)
    write_images(tmp_path, valid_cards)
    write_vi(tmp_path, valid_cards)
    export_dataset(valid_cards, paths, content_version=CV, sources=[])

    assert main.main(["--mode", "validate", "--root", str(tmp_path)]) == 0
