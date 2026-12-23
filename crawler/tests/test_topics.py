"""Lớp ý nghĩa theo chủ đề: cổng tất định, validate, assemble giữ đoạn chỉ khi reviewer `pass` kèm evidence
trích nguyên văn nguồn core.

Implements: FR-DECK-009, FR-DECK-013
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

from conftest import make_core, write_core, write_images, write_vi
from export import export_dataset
from settings import Paths
from topics import (
    ORIENTATIONS,
    TOPIC_KEYS,
    assemble,
    build_batches,
    check_passage,
    coverage,
    evidence_ok,
    evidence_source,
    topics_file,
    validate_topics,
)
from validate import validate_dataset

CV = "2026.12.23-1"
OK = "Lá này gợi ý một giai đoạn cần lắng nghe nhiều hơn, để người hỏi và người ấy hiểu nhau trước khi quyết định điều gì."
REPO = Path(__file__).resolve().parents[2]


def make_topics(cards: list[dict], text: str = OK) -> dict:
    return {
        "content_version": CV,
        "deck_content_version": CV,
        "language": "vi",
        "review_status": "llm-reviewed",
        "topics": list(TOPIC_KEYS),
        "provenance": {
            "generator_model": "gen",
            "reviewer_model": "rev",
            "authoring_prompt": "topic-authoring-v2",
            "review_prompt": "topic-review-v2",
            "grounding_source": "interpretations/core.json",
            "generated_at": "2026-12-23",
        },
        "cards": {c["slug"]: {t: {o: text for o in ORIENTATIONS} for t in TOPIC_KEYS} for c in cards},
    }


def passing(cards: list[dict], evidence: str = "hồn nhiên") -> dict:
    return {c["slug"]: {t: {o: {"verdict": "pass", "evidence": evidence, "reasons": []} for o in ORIENTATIONS} for t in TOPIC_KEYS} for c in cards}


def _dataset(tmp_path: Path, cards: list[dict]) -> Paths:
    paths = Paths.for_root(tmp_path)
    write_images(tmp_path, cards)
    export_dataset(cards, paths, content_version=CV, sources=[])
    write_vi(tmp_path, cards)
    write_core(tmp_path, cards)
    return paths


def test_passage_gate_accepts_plain_vietnamese_and_rejects_length_banned_and_markup():
    assert check_passage(OK) == []
    assert any("length" in p for p in check_passage("Quá ngắn."))
    assert any("length" in p for p in check_passage("x" * 601))
    assert check_passage(None) == ["empty"]
    assert any("chắc chắn sẽ" in p for p in check_passage(OK + " Người hỏi chắc chắn sẽ thành công."))
    assert any("phụ nữ" in p for p in check_passage(OK + " Với phụ nữ, đây là lời nhắc."))
    assert any("markup" in p for p in check_passage(OK + " **nhấn mạnh**"))


def test_passage_gate_matches_whole_phrases_only():
    # "sự kiện", "điều kiện" không được bắt nhầm; "Cái chết" bắt không phân biệt hoa thường.
    assert check_passage(OK + " Một sự kiện nhỏ trong điều kiện bình thường.") == []
    assert any("cái chết" in p for p in check_passage(OK + " Cái chết của một thói quen."))


def test_evidence_must_be_a_verbatim_phrase_of_the_same_orientation(valid_cards):
    core = make_core(valid_cards)["cards"]["the-fool"]
    upright, reversed_ = evidence_source(core, "upright"), evidence_source(core, "reversed")
    assert evidence_ok("Khởi đầu mới", upright)
    assert evidence_ok("mặc áo hoa văn sặc sỡ", reversed_)  # imagery dùng chung hai chiều
    assert not evidence_ok("liều lĩnh", upright)  # keyword của chiều ngược
    assert not evidence_ok("khởi đầu tươi mới", upright)  # diễn đạt lại
    assert not evidence_ok("mới", upright)  # quá ngắn
    assert not evidence_ok(None, upright)


def test_valid_layer_has_no_errors_and_null_passages_are_allowed(valid_cards):
    layer = make_topics(valid_cards)
    layer["cards"]["the-fool"]["love"]["reversed"] = None

    assert validate_topics(layer, valid_cards) == []
    assert coverage(layer) == (78 * 8 - 1, 78 * 8)


def test_layer_errors_name_card_topic_orientation_and_phrase(valid_cards):
    layer = make_topics(valid_cards)
    layer["cards"]["death"]["finance"]["upright"] = OK + " Nên đầu tư vào cổ phiếu."
    del layer["cards"]["the-star"]

    errors = validate_topics(layer, valid_cards)

    assert any(e.startswith("major_13 (death)") and "finance.upright" in e and "cổ phiếu" in e for e in errors)
    assert any(e.startswith("major_17 (the-star)") and "missing" in e for e in errors)


def test_header_status_version_and_provenance_are_checked(valid_cards):
    layer = make_topics(valid_cards)
    layer["deck_content_version"] = "2020.01.01-1"
    layer["review_status"] = "draft"
    layer["topics"] = ["love", "career"]
    layer["provenance"]["reviewer_model"] = ""
    layer["cards"]["the-joker"] = copy.deepcopy(layer["cards"]["the-fool"])

    errors = validate_topics(layer, valid_cards)

    for needle in ("deck_content_version", "review_status", "topics must be", "provenance", "unknown slug the-joker"):
        assert any(needle in e for e in errors), needle


def test_batches_carry_only_the_core_layer_not_waite(tmp_path, valid_cards):
    paths = _dataset(tmp_path, valid_cards)
    [batch] = build_batches(paths, tmp_path / "batches", 1)
    first = json.loads(batch.read_text(encoding="utf-8"))[0]

    assert set(first) == {"slug", "name_en", "name_vi", "arcana", "suit", "keywords", "meaning", "imagery"}
    assert first["keywords"]["upright"][0] == "khởi đầu mới"
    assert "Upright meaning of" not in json.dumps(first)


def test_assemble_keeps_only_reviewer_pass_with_real_evidence_that_clears_the_gate(tmp_path, valid_cards):
    paths = _dataset(tmp_path, valid_cards)
    drafts = {c["slug"]: {t: {o: OK for o in ORIENTATIONS} for t in TOPIC_KEYS} for c in valid_cards}
    reviews = passing(valid_cards)
    reviews["the-fool"]["love"]["upright"] = {"verdict": "fail", "evidence": "", "reasons": ["grounding: thêm ý ngoài nguồn"]}
    reviews["the-star"]["career"]["reversed"]["evidence"] = "một ý không có trong nguồn"
    drafts["death"]["family"]["reversed"] = OK + " Người thân sẽ qua đời."
    drafts["the-sun"]["career"]["upright"] = "  " + OK.replace(" ", "   ") + "  "

    layer, rejected = assemble(paths, drafts, reviews, generator_model="gen", reviewer_model="rev", generated_at="2026-12-23")

    assert layer["cards"]["the-fool"]["love"]["upright"] is None
    assert layer["cards"]["the-star"]["career"]["reversed"] is None
    assert layer["cards"]["death"]["family"]["reversed"] is None
    assert layer["cards"]["the-sun"]["career"]["upright"] == OK
    assert any(r.startswith("the-fool love.upright") and "grounding" in r for r in rejected)
    assert any(r.startswith("the-star career.reversed") and "evidence" in r for r in rejected)
    assert any(r.startswith("death family.reversed") and "qua đời" in r for r in rejected)
    assert layer["review_status"] == "llm-reviewed"
    assert layer["provenance"]["authoring_prompt"] == "topic-authoring-v2"
    assert validate_topics(layer, valid_cards) == []


def test_missing_review_verdict_fails_closed(tmp_path, valid_cards):
    paths = _dataset(tmp_path, valid_cards)
    drafts = {c["slug"]: {t: {o: OK for o in ORIENTATIONS} for t in TOPIC_KEYS} for c in valid_cards}

    layer, rejected = assemble(paths, drafts, {}, generator_model="gen", reviewer_model="rev", generated_at="2026-12-23")

    assert coverage(layer) == (0, 78 * 8)
    assert len(rejected) == 78 * 8


def test_dataset_validation_checks_topics_file_when_present(tmp_path, valid_cards):
    paths = _dataset(tmp_path, valid_cards)
    assert validate_dataset(paths) == []

    layer = make_topics(valid_cards)
    layer["cards"]["the-fool"]["love"]["upright"] = OK + " Kết quả 100% như ý."
    target = topics_file(paths)
    target.write_text(json.dumps(layer, ensure_ascii=False), encoding="utf-8")

    assert any("topics.json love.upright" in e and "100%" in e for e in validate_dataset(paths))


def test_repository_topics_layer_matches_repository_deck():
    deck = json.loads((REPO / "data" / "tarot" / "deck.json").read_text(encoding="utf-8"))
    layer = json.loads((REPO / "data" / "tarot" / "interpretations" / "topics.json").read_text(encoding="utf-8"))

    assert validate_topics(layer, deck) == []
    assert layer["review_status"] in {"llm-reviewed", "approved"}
    assert layer["provenance"]["grounding_source"] == "interpretations/core.json"
    filled, total = coverage(layer)
    assert total == 78 * 8
    assert filled >= 0.9 * total
