"""Danh mục chuẩn 78 lá: id ổn định, slug, tên EN, arcana, suit, number, thứ tự canonical.

Thứ tự Major theo đánh số Waite/RWS (8 = Strength, 11 = Justice). Minor: Ace=1 … Ten=10,
Page=11, Knight=12, Queen=13, King=14. Deck canonical: Major 0..21 rồi wands, cups, swords,
pentacles, mỗi bộ 1..14.

Implements: FR-DECK-002
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache

MAJOR_ARCANA: tuple[tuple[int, str, str], ...] = (
    (0, "the-fool", "The Fool"),
    (1, "the-magician", "The Magician"),
    (2, "the-high-priestess", "The High Priestess"),
    (3, "the-empress", "The Empress"),
    (4, "the-emperor", "The Emperor"),
    (5, "the-hierophant", "The Hierophant"),
    (6, "the-lovers", "The Lovers"),
    (7, "the-chariot", "The Chariot"),
    (8, "strength", "Strength"),
    (9, "the-hermit", "The Hermit"),
    (10, "wheel-of-fortune", "Wheel of Fortune"),
    (11, "justice", "Justice"),
    (12, "the-hanged-man", "The Hanged Man"),
    (13, "death", "Death"),
    (14, "temperance", "Temperance"),
    (15, "the-devil", "The Devil"),
    (16, "the-tower", "The Tower"),
    (17, "the-star", "The Star"),
    (18, "the-moon", "The Moon"),
    (19, "the-sun", "The Sun"),
    (20, "judgement", "Judgement"),
    (21, "the-world", "The World"),
)

SUITS: tuple[str, ...] = ("wands", "cups", "swords", "pentacles")
GROUPS: tuple[str, ...] = ("major", *SUITS)

RANKS: tuple[tuple[int, str], ...] = (
    (1, "Ace"), (2, "Two"), (3, "Three"), (4, "Four"), (5, "Five"), (6, "Six"), (7, "Seven"),
    (8, "Eight"), (9, "Nine"), (10, "Ten"), (11, "Page"), (12, "Knight"), (13, "Queen"),
    (14, "King"),
)
RANK_BY_WORD: dict[str, int] = {word.upper(): number for number, word in RANKS}

NUMBER_WORDS: dict[str, int] = {
    word: n
    for n, word in enumerate(
        (
            "ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN",
            "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN",
            "EIGHTEEN", "NINETEEN", "TWENTY", "TWENTY-ONE",
        )
    )
}


@dataclass(frozen=True)
class CardRef:
    id: str
    slug: str
    name_en: str
    arcana: str
    suit: str | None
    number: int

    @property
    def group(self) -> str:
        return "major" if self.arcana == "major" else str(self.suit)


def major_id(number: int) -> str:
    return f"major_{number:02d}"


def minor_id(suit: str, number: int) -> str:
    return f"{suit}_{number:02d}"


@lru_cache(maxsize=1)
def catalogue() -> tuple[CardRef, ...]:
    refs = [CardRef(major_id(n), slug, name, "major", None, n) for n, slug, name in MAJOR_ARCANA]
    for suit in SUITS:
        for number, rank in RANKS:
            name = f"{rank} of {suit.capitalize()}"
            refs.append(CardRef(minor_id(suit, number), name.lower().replace(" ", "-"), name, "minor", suit, number))
    return tuple(refs)


def by_id() -> dict[str, CardRef]:
    return {ref.id: ref for ref in catalogue()}
