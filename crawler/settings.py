"""Đường dẫn và hằng số của crawler deck.

Implements: FR-DECK-001, FR-DECK-003, FR-DECK-005
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

CRAWLER_DIR = Path(__file__).resolve().parent
REPO_ROOT = CRAWLER_DIR.parent

# content_version dạng YYYY.MM.DD-N (FR-DECK-005). Đổi khi nội dung deck đổi.
CONTENT_VERSION = "2026.12.23-1"
CONTENT_VERSION_PATTERN = r"^\d{4}\.\d{2}\.\d{2}-\d+$"
EXPECTED_CARD_COUNT = 78

USER_AGENT = (
    "TarotPlatformCrawler/1.0 "
    "(+https://github.com/hiendv888/tarot-platform; build-time public-domain deck dataset)"
)
# Mọi lời gọi ra ngoài có timeout tường minh.
HTTP_TIMEOUT_SECONDS = 30.0
# Wikimedia: ≤ 2 request/giây.
MIN_REQUEST_INTERVAL_SECONDS = 0.5


@dataclass(frozen=True)
class Paths:
    """Toàn bộ đường dẫn đọc/ghi, gốc tại `root` (repo root) — test truyền tmp dir."""

    root: Path
    cache_dir: Path

    @classmethod
    def default(cls) -> "Paths":
        return cls.for_root(REPO_ROOT, CRAWLER_DIR / ".cache")

    @classmethod
    def for_root(cls, root: Path | str, cache_dir: Path | str | None = None) -> "Paths":
        root = Path(root)
        return cls(root=root, cache_dir=Path(cache_dir) if cache_dir else root / ".crawler-cache")

    @property
    def raw_dir(self) -> Path:
        return self.cache_dir / "raw"

    @property
    def fetch_log(self) -> Path:
        return self.raw_dir / "fetch-log.json"

    @property
    def normalized_file(self) -> Path:
        return self.cache_dir / "normalized" / "cards.json"

    @property
    def data_dir(self) -> Path:
        return self.root / "data" / "tarot"

    @property
    def cards_dir(self) -> Path:
        return self.data_dir / "cards"

    @property
    def deck_file(self) -> Path:
        return self.data_dir / "deck.json"

    @property
    def manifest_file(self) -> Path:
        return self.data_dir / "manifest.json"

    @property
    def schema_file(self) -> Path:
        return self.data_dir / "schema.json"

    @property
    def vi_file(self) -> Path:
        return self.data_dir / "i18n" / "vi.json"

    @property
    def public_dir(self) -> Path:
        return self.root / "public" / "tarot"

    @property
    def images_dir(self) -> Path:
        return self.public_dir / "cards"

    @property
    def thumbs_dir(self) -> Path:
        return self.images_dir / "thumbs"
