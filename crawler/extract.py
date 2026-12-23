"""Trích đoạn văn bản Waite (thô, chưa chuẩn hoá) cho từng lá từ plain text Gutenberg #43548.

Vị trí trong sách:
- Major, ý nghĩa: Part III §3 "The Greater Arcana and their Divinatory Meanings".
- Major, mô tả hình: Part II §2 "The Trumps Major and their Inner Symbolism", đoạn đầu.
  Ngoại lệ có chủ đích: Justice (đoạn 1 chỉ dẫn chiếu Part I → lấy đoạn 1–2) và The World
  (Part II nói "described already" → lấy mục 22 của Part I §2, nơi tả hình lá).
- Minor, mô tả + ý nghĩa: Part III §2 "The Lesser Arcana". Two of Cups không có nghĩa ngược ở
  §2 → lấy nghĩa ngược ở Part III §4 "Some Additional Meanings of the Lesser Arcana".

Implements: FR-DECK-002
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from cards import NUMBER_WORDS, RANK_BY_WORD, SUITS, major_id, minor_id

PART1_S2 = "TRUMPS MAJOR"
PART1_S3 = "THE FOUR SUITS"
PART2_S2 = "THE TRUMPS MAJOR AND THEIR INNER SYMBOLISM"
PART2_S3 = "CONCLUSION AS TO THE GREATER KEYS"
PART3_S2 = "THE LESSER ARCANA"
PART3_S3 = "THE GREATER ARCANA AND THEIR DIVINATORY MEANINGS"
PART3_S4 = "SOME ADDITIONAL MEANINGS OF THE LESSER ARCANA"
PART3_S5_PREFIX = "THE RECURRENCE OF CARDS IN DEALING"

_START = re.compile(r"^\*\*\* START OF THE PROJECT GUTENBERG EBOOK.*\*\*\*\s*$", re.M)
_END = re.compile(r"^\*\*\* END OF THE PROJECT GUTENBERG EBOOK.*\*\*\*\s*$", re.M)
_SECTION_LABEL = re.compile(r"^(SECTION\s+[0-9IVX]+\.?|CLASS\s+[IVX]+)$")
_MARK_MEANING = re.compile(r"_?Divinatory\s+Meanings?_?\s*:")
_MARK_REVERSED = re.compile(r"_?Reversed_?\s*:")
_MAJOR_MEANING = re.compile(r"^(?:(?P<num>\d+)\.|_Zero\._)\s+_(?P<title>[^_]+)_\s*--\s*(?P<body>.+)$")
_MAJOR_HEADING = re.compile(r"^(?P<word>[A-Z]+(?:-[A-Z]+)?)\.\s+(?P<title>[A-Z][A-Z ,]+)$")
_MINOR_HEADING = re.compile(
    r"^(?:THE SUIT OF )?(?P<suit>WANDS|CUPS|SWORDS|PENTACLES)\.\s+(?P<rank>[A-Z]+)\.$"
)
_ADDITIONAL_SUIT = re.compile(r"^(?P<suit>WANDS|CUPS|SWORDS|PENTACLES)\.$")
_ADDITIONAL_ENTRY = re.compile(r"^_(?P<rank>[A-Z][a-z]+)\._\s*--\s*(?P<body>.*)$")
_PART1_LABEL = re.compile(r"^\d+\.\s+_[^_]+_\s*")

# Mô tả Major lấy khác "đoạn đầu Part II" — lý do ở docstring module.
_DESCRIPTION_PARAGRAPHS = {11: 2}
_DESCRIPTION_FROM_PART1 = {21: "22. _The World"}


class SourceFormatError(Exception):
    """Văn bản nguồn không có cấu trúc mong đợi (thiếu heading section)."""


@dataclass(frozen=True)
class RawEntry:
    """Đoạn thô của một lá (còn `_italic_`, `--`, xuống dòng) kèm vị trí trong sách."""

    upright: str
    reversed: str
    description: str
    section: str


def strip_gutenberg_boilerplate(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    start = _START.search(text)
    end = _END.search(text)
    if start:
        text = text[start.end():end.start() if end else len(text)]
    return text


def _find_line(lines: list[str], heading: str, start: int = 0, *, prefix: bool = False) -> int:
    for i in range(start, len(lines)):
        stripped = lines[i].strip()
        if stripped == heading or (prefix and stripped.startswith(heading)):
            return i
    raise SourceFormatError(f"section heading not found: {heading!r}")


def _section(lines: list[str], start_heading: str, end_heading: str, *, end_prefix: bool = False) -> list[str]:
    start = _find_line(lines, start_heading)
    end = _find_line(lines, end_heading, start + 1, prefix=end_prefix)
    return lines[start + 1:end]


def _paragraphs(lines: list[str]) -> list[str]:
    """Nối các dòng liền nhau thành đoạn; bỏ đoạn [Illustration] và nhãn SECTION/CLASS."""
    paragraphs: list[str] = []
    current: list[str] = []
    for line in [*lines, ""]:
        stripped = line.strip()
        if stripped and not _SECTION_LABEL.match(stripped):
            current.append(stripped)
            continue
        if current:
            paragraph = " ".join(current)
            if not paragraph.startswith("[Illustration"):
                paragraphs.append(paragraph)
            current = []
    return paragraphs


def _split_blocks(lines: list[str], heading: re.Pattern[str]) -> list[tuple[re.Match[str], list[str]]]:
    blocks: list[tuple[re.Match[str], list[str]]] = []
    for line in lines:
        match = heading.match(line.strip())
        if match:
            blocks.append((match, []))
        elif blocks:
            blocks[-1][1].append(line)
    return blocks


def _major_meanings(lines: list[str]) -> dict[int, tuple[str, str, str]]:
    found: dict[int, tuple[str, str, str]] = {}
    for paragraph in _paragraphs(lines):
        match = _MAJOR_MEANING.match(paragraph)
        if not match:
            continue
        number = int(match["num"]) if match["num"] else 0
        parts = _MARK_REVERSED.split(match["body"], maxsplit=1)
        if len(parts) != 2:
            continue
        label = f"{number}. {match['title'].strip().rstrip('.')}" if number else "Zero. The Fool"
        found[number] = (parts[0], parts[1], label)
    return found


def _major_descriptions(part2: list[str], part1: list[str]) -> dict[int, tuple[str, str]]:
    part1_paragraphs = _paragraphs(part1)
    found: dict[int, tuple[str, str]] = {}
    for match, body in _split_blocks(part2, _MAJOR_HEADING):
        number = NUMBER_WORDS.get(match["word"])
        if number is None:
            continue
        heading = f"{match['word']}. {match['title']}"
        paragraphs = _paragraphs(body)
        if not paragraphs:
            continue
        part1_prefix = _DESCRIPTION_FROM_PART1.get(number)
        part1_hit = next((p for p in part1_paragraphs if part1_prefix and p.startswith(part1_prefix)), None)
        if part1_hit:
            label_end = part1_hit.index("_", part1_hit.index("_") + 1) + 1
            found[number] = (
                _PART1_LABEL.sub("", part1_hit),
                f"Part I §2 Trumps Major, {part1_hit[:label_end].replace('_', '')}",
            )
            continue
        count = _DESCRIPTION_PARAGRAPHS.get(number, 1)
        span = "¶1" if count == 1 else f"¶1–{count}"
        found[number] = (" ".join(paragraphs[:count]), f"Part II §2, {heading}, {span}")
    return found


def _additional_meanings(lines: list[str]) -> dict[tuple[str, int], dict[str, str]]:
    """Part III §4: mục thụt lề `_Rank._--…` và `_Reversed_: …` theo từng bộ."""
    found: dict[tuple[str, int], dict[str, str]] = {}
    suit: str | None = None
    current: dict[str, str] | None = None
    field = "upright"
    started = False
    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        if not line.startswith((" ", "\t")):
            if started:
                break
            continue
        started = True
        suit_match = _ADDITIONAL_SUIT.match(stripped)
        entry_match = _ADDITIONAL_ENTRY.match(stripped)
        if suit_match:
            suit, current = suit_match["suit"].lower(), None
        elif entry_match and suit:
            rank = RANK_BY_WORD.get(entry_match["rank"].upper())
            if rank is None:
                continue
            current = {"upright": entry_match["body"], "reversed": ""}
            found[(suit, rank)] = current
            field = "upright"
        elif current is not None and _MARK_REVERSED.match(stripped):
            current["reversed"] = _MARK_REVERSED.sub("", stripped, count=1)
            field = "reversed"
        elif current is not None:
            current[field] = f"{current[field]} {stripped}".strip()
    return found


def _minor_entries(lines: list[str], additional: dict[tuple[str, int], dict[str, str]]) -> dict[str, RawEntry]:
    found: dict[str, RawEntry] = {}
    for match, body in _split_blocks(lines, _MINOR_HEADING):
        suit = match["suit"].lower()
        rank = RANK_BY_WORD.get(match["rank"])
        if rank is None or suit not in SUITS:
            continue
        text = " ".join(_paragraphs(body))
        head = _MARK_MEANING.split(text, maxsplit=1)
        if len(head) != 2:
            continue
        description, meanings = head
        parts = _MARK_REVERSED.split(meanings, maxsplit=1)
        heading = f"{match['suit']}. {match['rank']}."
        section = f"Part III §2 The Lesser Arcana, {heading}"
        if len(parts) == 2:
            upright, reversed_ = parts
        else:
            extra = additional.get((suit, rank), {})
            upright, reversed_ = parts[0], extra.get("reversed", "")
            if reversed_:
                section += f"; reversed: Part III §4 Some Additional Meanings, {match['suit']} {match['rank'].title()}"
        found[minor_id(suit, rank)] = RawEntry(upright, reversed_, description, section)
    return found


def parse_source(text: str) -> dict[str, RawEntry]:
    """Trả `{card_id: RawEntry}` cho mọi lá tìm thấy; lá thiếu do `normalize` báo lỗi."""
    lines = strip_gutenberg_boilerplate(text).split("\n")
    part2 = _section(lines, PART2_S2, PART2_S3)
    part3_s2 = _section(lines, PART3_S2, PART3_S3)
    part3_s3 = _section(lines, PART3_S3, PART3_S4)
    part3_s4 = _section(lines, PART3_S4, PART3_S5_PREFIX, end_prefix=True)
    try:
        part1 = _section(lines, PART1_S2, PART1_S3)
    except SourceFormatError:
        part1 = []

    meanings = _major_meanings(part3_s3)
    descriptions = _major_descriptions(part2, part1)
    entries: dict[str, RawEntry] = {}
    for number, (upright, reversed_, label) in meanings.items():
        description, where = descriptions.get(number, ("", ""))
        section = f"Part III §3 The Greater Arcana and their Divinatory Meanings, {label}"
        if where:
            section += f"; description: {where}"
        entries[major_id(number)] = RawEntry(upright, reversed_, description, section)
    entries.update(_minor_entries(part3_s2, _additional_meanings(part3_s4)))
    return entries
