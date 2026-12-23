"""Tải nguồn về `crawler/.cache/raw/` kèm fetch-log (url, sha256, fetched_at, license, etag).

Checksum (hoặc ETag) không đổi → `unchanged`, file raw không bị ghi lại.

Implements: FR-DECK-001
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

import httpx

from settings import HTTP_TIMEOUT_SECONDS, MIN_REQUEST_INTERVAL_SECONDS, USER_AGENT


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class FetchLog:
    """`fetch-log.json`: một entry cho mỗi file trong cache, khoá theo key của nguồn."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self.entries: dict[str, dict] = {}
        if self.path.is_file():
            loaded = json.loads(self.path.read_text(encoding="utf-8"))
            self.entries = loaded if isinstance(loaded, dict) else {}

    def get(self, key: str) -> dict | None:
        return self.entries.get(key)

    def set(self, key: str, entry: dict) -> None:
        self.entries[key] = entry

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        data = json.dumps(dict(sorted(self.entries.items())), ensure_ascii=False, indent=2) + "\n"
        tmp = self.path.with_name(f".{self.path.name}.tmp")
        tmp.write_text(data, encoding="utf-8")
        os.replace(tmp, self.path)


class RateLimiter:
    """Giãn cách tối thiểu giữa hai request (0.5 s ⇒ ≤ 2 req/s)."""

    def __init__(
        self,
        min_interval: float = MIN_REQUEST_INTERVAL_SECONDS,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self.min_interval = min_interval
        self.clock = clock
        self.sleep = sleep
        self._last: float | None = None

    def wait(self) -> None:
        now = self.clock()
        if self._last is not None:
            remaining = self.min_interval - (now - self._last)
            if remaining > 0:
                self.sleep(remaining)
                now = self.clock()
        self._last = now


def make_client(transport: httpx.BaseTransport | None = None) -> httpx.Client:
    return httpx.Client(
        headers={"User-Agent": USER_AGENT},
        timeout=httpx.Timeout(HTTP_TIMEOUT_SECONDS),
        follow_redirects=True,
        transport=transport,
    )


def write_atomic(dest: Path, data: bytes) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f".{dest.name}.part")
    tmp.write_bytes(data)
    os.replace(tmp, dest)


def fetch_to_cache(
    client: httpx.Client,
    *,
    key: str,
    url: str,
    dest: Path,
    log: FetchLog,
    license: str,
    limiter: RateLimiter | None = None,
    extra: dict | None = None,
) -> str:
    """Tải `url` vào `dest`; trả `new` | `updated` | `unchanged`. Lỗi HTTP → raise, cache giữ nguyên."""
    previous = log.get(key) or {}
    headers = {}
    if dest.is_file() and previous.get("etag"):
        headers["If-None-Match"] = previous["etag"]
    if limiter:
        limiter.wait()
    response = client.get(url, headers=headers)
    checked_at = utc_now()

    if response.status_code == 304 and dest.is_file():
        status = "unchanged"
        digest = sha256_bytes(dest.read_bytes())
        etag = previous.get("etag")
    else:
        response.raise_for_status()
        body = response.content
        digest = sha256_bytes(body)
        etag = response.headers.get("etag") or previous.get("etag")
        if dest.is_file() and sha256_bytes(dest.read_bytes()) == digest:
            status = "unchanged"
        else:
            status = "updated" if dest.is_file() else "new"
            write_atomic(dest, body)

    fetched_at = previous.get("fetched_at") if status == "unchanged" and previous.get("fetched_at") else checked_at
    log.set(
        key,
        {
            "url": url,
            "path": dest.name,
            "sha256": digest,
            "fetched_at": fetched_at,
            "checked_at": checked_at,
            "license": license,
            "etag": etag,
            "status": status,
            **(extra or {}),
        },
    )
    print(f"fetch {status}: {key}")
    return status
