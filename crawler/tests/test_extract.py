"""Parse fixture rút gọn của bản Gutenberg #43548 ra đúng trường cho từng lá.

Implements: FR-DECK-002
"""

from __future__ import annotations

import pytest

from extract import SourceFormatError, parse_source
from normalize import build_cards, clean_text, complete_sentences, extract_keywords

CV = "2026.12.23-1"


def _cards(text: str) -> dict[str, dict]:
    cards, _errors = build_cards(parse_source(text), content_version=CV)
    return {c["slug"]: c for c in cards}


def test_fool_meanings_description_and_reference(sample_text):
    fool = _cards(sample_text)["the-fool"]

    assert fool["id"] == "major_00"
    assert fool["name_en"] == "The Fool"
    assert fool["arcana"] == "major"
    assert fool["suit"] is None
    assert fool["number"] == 0
    assert fool["meaning"]["upright"] == (
        "Folly, mania, extravagance, intoxication, delirium, frenzy, bewrayment."
    )
    assert fool["meaning"]["reversed"] == (
        "Negligence, absence, distribution, carelessness, apathy, nullity, vanity."
    )
    # Mô tả Major = đoạn đầu Part II §2, chỉ chuẩn hoá khoảng trắng/dấu câu.
    assert fool["description"].startswith("With light step, as if earth and its trammels")
    assert fool["description"].endswith("all the confusions that have preceded it.")
    assert "distance before him—its expanse of sky" in fool["description"]
    assert "Manual Of Cartomancy" not in fool["description"]
    assert fool["keywords"]["upright"] == [
        "folly", "mania", "extravagance", "intoxication", "delirium", "frenzy", "bewrayment",
    ]
    assert fool["keywords"]["reversed"][:2] == ["negligence", "absence"]
    assert fool["image"] == "/tarot/cards/the-fool.webp"
    assert fool["thumb"] == "/tarot/cards/thumbs/the-fool.webp"
    ref = fool["source_reference"]
    assert ref["url"] == "https://www.gutenberg.org/ebooks/43548"
    assert ref["license"] == "Public domain"
    assert ref["author"] == "A. E. Waite"
    assert "Part III §3" in ref["section"]
    assert "Part II §2" in ref["section"]
    assert fool["content_version"] == CV


def test_ten_of_cups_fields(sample_text):
    card = _cards(sample_text)["ten-of-cups"]

    assert card["id"] == "cups_10"
    assert card["name_en"] == "Ten of Cups"
    assert card["arcana"] == "minor"
    assert card["suit"] == "cups"
    assert card["number"] == 10
    assert card["meaning"]["upright"].startswith("Contentment, repose of the entire heart;")
    assert card["meaning"]["upright"].endswith("inhabited by the Querent.")
    assert card["meaning"]["reversed"] == "Repose of the false heart, indignation, violence."
    assert card["description"].startswith("Appearance of Cups in a rainbow;")
    assert card["description"].endswith("There is a home-scene beyond.")
    assert "Divinatory" not in card["description"]
    kws = card["keywords"]["upright"]
    assert "contentment" in kws
    assert 1 <= len(kws) <= 8
    assert all(k == k.lower() for k in kws)
    assert "Part III §2" in card["source_reference"]["section"]


def test_king_of_pentacles_fields(sample_text):
    card = _cards(sample_text)["king-of-pentacles"]

    assert card["id"] == "pentacles_14"
    assert card["name_en"] == "King of Pentacles"
    assert card["suit"] == "pentacles"
    assert card["number"] == 14
    assert card["meaning"]["upright"] == (
        "Valor, intelligence, business, mathematical gifts, and success in these paths."
    )
    assert card["meaning"]["reversed"] == "Vice, weakness, perversity, peril."
    assert card["description"].startswith("The face of this figure is dark, suggesting courage")
    assert card["description"].endswith("questions of money.")
    assert card["keywords"]["reversed"] == ["vice", "weakness", "perversity", "peril"]


def test_two_of_cups_reversed_falls_back_to_additional_meanings(sample_text):
    # Part III §2 không ghi nghĩa ngược cho Two of Cups; sách chỉ ghi ở §4.
    card = _cards(sample_text)["two-of-cups"]

    assert card["meaning"]["upright"].startswith("Love, passion, friendship, affinity")
    assert "and—as a suggestion apart from all offices of divination—that desire" in (
        card["meaning"]["upright"]
    )
    assert card["meaning"]["reversed"] == "Passion."
    assert "Part III §4" in card["source_reference"]["section"]


def test_crlf_source_parses_identically(sample_text):
    lf = build_cards(parse_source(sample_text), content_version=CV)
    crlf = build_cards(parse_source(sample_text.replace("\n", "\r\n")), content_version=CV)
    assert lf == crlf


def test_cards_missing_from_source_are_reported(sample_text):
    cards, errors = build_cards(parse_source(sample_text), content_version=CV)

    assert {c["slug"] for c in cards} == {
        "the-fool", "two-of-cups", "ten-of-cups", "king-of-pentacles",
    }
    assert len(errors) == 74
    assert any(e.startswith("major_01 (the-magician)") for e in errors)


def test_source_without_expected_sections_is_rejected():
    with pytest.raises(SourceFormatError):
        parse_source("*** START OF THE PROJECT GUTENBERG EBOOK X ***\nno headings\n")


def test_clean_text_only_normalizes_whitespace_and_punctuation():
    assert clean_text("_Tora_, the  Greater\nLaw--and  more ,") == "Tora, the Greater Law—and more,"


def test_keywords_skip_discourse_clauses_and_negations():
    text = (
        "It is a card of valor, for, on the surface, six are attacking one, who has, however, "
        "the vantage position. It is not especially a card of violent death; also, for a man, "
        "the loss of a benefactor"
    )
    assert extract_keywords(text) == ["valor", "vantage position", "loss of a benefactor"]


def test_keywords_keep_single_word_nouns_that_look_like_verbs():
    # Seven of Cups reversed: "will" là danh từ (ý chí), không phải trợ động từ.
    assert extract_keywords("Desire, will, determination, project.") == [
        "desire", "will", "determination", "project",
    ]
    assert extract_keywords("Contrarieties, difficulties, intrigues, and their analogies.") == [
        "contrarieties", "difficulties", "intrigues", "analogies",
    ]


def test_keywords_fall_back_to_first_phrase_when_nothing_qualifies():
    assert extract_keywords("The same in a lesser sense.") == ["the same in a lesser sense"]


def test_description_drops_trailing_fragment_cut_by_meaning_marker():
    # Five of Wands: "…It is mimic warfare, and hereto correspond the _Divinatory Meanings_: …"
    assert complete_sentences(
        "A posse of youths, who are brandishing staves, as if in sport or strife. "
        "It is mimic warfare, and hereto correspond the"
    ) == "A posse of youths, who are brandishing staves, as if in sport or strife."
    assert complete_sentences("Three swords piercing a heart.") == "Three swords piercing a heart."


def test_keywords_split_on_punctuation_lowercased_and_capped():
    text = (
        "Misery, distress; indigence. According to one account, the same in a lesser degree; "
        "also oppression, imprisonment, tyranny, a, b, c, d"
    )
    assert extract_keywords(text) == [
        "misery", "distress", "indigence", "oppression", "imprisonment", "tyranny", "a", "b",
    ]
