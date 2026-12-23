"""Source registry: nguồn văn bản (và ảnh — T-006) có license rõ ràng.

Project Gutenberg eBook #43548 là bản in 1918 (L. W. de Laurence, Chicago) mang tên
"The Illustrated Key to the Tarot" — tái bản văn bản *The Pictorial Key to the Tarot* của
A. E. Waite (1910/1911). Phần Divinatory Meanings trùng văn bản Waite; de Laurence chèn
"(Nature)" sau "God" ở vài đoạn Part I/II. Public domain tại Hoa Kỳ (xuất bản trước 1930) và Việt
Nam (Waite mất 1942, de Laurence mất 1936 — quá 50 năm, Luật SHTT Điều 27).

Implements: FR-DECK-001, FR-DECK-002, FR-DECK-003
"""

from __future__ import annotations

from dataclasses import dataclass

from cards import CardRef, catalogue


@dataclass(frozen=True)
class TextSource:
    key: str
    download_url: str
    landing_url: str
    cache_name: str
    title: str
    author: str
    year: int
    license: str
    note: str

    def reference(self, section: str) -> dict:
        """`source_reference` của một lá — shape cố định mà ứng dụng TS đọc."""
        return {
            "title": self.title,
            "author": self.author,
            "year": self.year,
            "url": self.landing_url,
            "license": self.license,
            "section": section,
        }

    def manifest_entry(self, fetch_entry: dict | None) -> dict:
        entry = {
            "key": self.key,
            "kind": "text",
            "title": self.title,
            "author": self.author,
            "year": self.year,
            "url": self.landing_url,
            "download_url": self.download_url,
            "license": self.license,
            "note": self.note,
        }
        if fetch_entry:
            entry["sha256"] = fetch_entry.get("sha256")
            entry["fetched_at"] = fetch_entry.get("fetched_at")
        return entry


WAITE_TEXT = TextSource(
    key="gutenberg-43548",
    download_url="https://www.gutenberg.org/cache/epub/43548/pg43548.txt",
    landing_url="https://www.gutenberg.org/ebooks/43548",
    cache_name="gutenberg-43548.txt",
    title="The Illustrated Key to the Tarot",
    author="A. E. Waite",
    year=1918,
    license="Public domain",
    note=(
        "Project Gutenberg eBook #43548: 1918 de Laurence reprint of A. E. Waite's "
        "'The Pictorial Key to the Tarot' (1910/1911). Meanings are quoted verbatim; only "
        "whitespace and punctuation are normalized."
    ),
)

TEXT_SOURCES: tuple[TextSource, ...] = (WAITE_TEXT,)

# --- Ảnh: Wikimedia Commons, bản quét Rider–Waite–Smith 1909 (Pamela Colman Smith) ---------------
# Bộ file mà trang en.wikipedia "Rider–Waite Tarot" dùng; tra license từng file qua MediaWiki API.
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
COMMONS_FILE_PAGE_PREFIX = "https://commons.wikimedia.org/wiki/File:"
COMMONS_BATCH_SIZE = 50  # giới hạn `titles` của MediaWiki API cho client thường

_MAJOR_COMMONS_NAMES: dict[int, str] = {
    0: "Fool", 1: "Magician", 2: "High Priestess", 3: "Empress", 4: "Emperor", 5: "Hierophant",
    6: "Lovers", 7: "Chariot", 8: "Strength", 9: "Hermit", 10: "Wheel of Fortune", 11: "Justice",
    12: "Hanged Man", 13: "Death", 14: "Temperance", 15: "Devil", 16: "Tower", 17: "Star",
    18: "Moon", 19: "Sun", 20: "Judgement", 21: "World",
}
_SUIT_COMMONS_PREFIX: dict[str, str] = {
    "wands": "Wands", "cups": "Cups", "swords": "Swords", "pentacles": "Pents",
}

IMAGE_SOURCE_ENTRY = {
    "key": "wikimedia-commons-rws",
    "kind": "image",
    "title": "Rider–Waite–Smith tarot deck, Pamela Colman Smith (1909), scans on Wikimedia Commons",
    "author": "Pamela Colman Smith",
    "year": 1909,
    "url": "https://commons.wikimedia.org/wiki/Category:Rider-Waite-Smith_tarot_deck_(TaionWC)",
    "license": "Public domain (per file, see image_license and image_source of each card)",
}


def commons_file_name(ref: CardRef) -> str:
    if ref.arcana == "major":
        return f"RWS Tarot {ref.number:02d} {_MAJOR_COMMONS_NAMES[ref.number]}.jpg"
    return f"{_SUIT_COMMONS_PREFIX[str(ref.suit)]}{ref.number:02d}.jpg"


def commons_files() -> dict[str, str]:
    """slug → tên file Commons cho đủ 78 lá."""
    return {ref.slug: commons_file_name(ref) for ref in catalogue()}


def is_public_domain(license_short_name: str | None) -> bool:
    """Chỉ nhận "Public domain" hoặc mã PD-* (LicenseShortName của Commons)."""
    if not license_short_name:
        return False
    name = license_short_name.strip()
    return name.lower() == "public domain" or name.upper().startswith("PD-")
