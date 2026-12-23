"""Source registry: nguồn văn bản (và ảnh — T-006) có license rõ ràng.

Project Gutenberg eBook #43548 là bản in 1918 (L. W. de Laurence, Chicago) mang tên
"The Illustrated Key to the Tarot" — tái bản văn bản *The Pictorial Key to the Tarot* của
A. E. Waite (1910/1911). Phần Divinatory Meanings trùng văn bản Waite; de Laurence chèn
"(Nature)" sau "God" ở vài đoạn Part I/II. Public domain tại Hoa Kỳ (xuất bản trước 1930) và Việt
Nam (Waite mất 1942, de Laurence mất 1936 — quá 50 năm, Luật SHTT Điều 27).

Implements: FR-DECK-001, FR-DECK-002
"""

from __future__ import annotations

from dataclasses import dataclass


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
