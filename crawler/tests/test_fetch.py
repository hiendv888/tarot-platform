"""fetch: cache raw + fetch-log, checksum không đổi → unchanged, không ghi lại file.

Implements: FR-DECK-001
"""

from __future__ import annotations

import hashlib
import json
import os

import httpx
import pytest

from fetch import FetchLog, RateLimiter, fetch_to_cache, make_client

URL = "https://example.test/pg43548.txt"
OLD_NS = 1_000_000_000


def _client(handler):
    return make_client(transport=httpx.MockTransport(handler))


def _fetch(tmp_path, handler):
    log = FetchLog(tmp_path / "fetch-log.json")
    dest = tmp_path / "raw" / "pg43548.txt"
    with _client(handler) as client:
        status = fetch_to_cache(
            client, key="gutenberg-43548", url=URL, dest=dest, log=log, license="Public domain",
        )
    log.save()
    return status, dest, json.loads((tmp_path / "fetch-log.json").read_text(encoding="utf-8"))


def test_first_fetch_writes_raw_file_and_log_entry(tmp_path):
    body = b"Folly, mania, extravagance"

    status, dest, log = _fetch(tmp_path, lambda req: httpx.Response(200, content=body, headers={"ETag": '"v1"'}))

    assert status == "new"
    assert dest.read_bytes() == body
    entry = log["gutenberg-43548"]
    assert entry["url"] == URL
    assert entry["sha256"] == hashlib.sha256(body).hexdigest()
    assert entry["license"] == "Public domain"
    assert entry["etag"] == '"v1"'
    assert entry["fetched_at"]
    assert entry["status"] == "new"


def test_second_fetch_with_same_checksum_is_unchanged_and_not_rewritten(tmp_path):
    body = b"Folly, mania, extravagance"
    handler = lambda req: httpx.Response(200, content=body)  # noqa: E731 — server bỏ qua ETag
    _fetch(tmp_path, handler)
    dest = tmp_path / "raw" / "pg43548.txt"
    os.utime(dest, ns=(OLD_NS, OLD_NS))

    status, dest, log = _fetch(tmp_path, handler)

    assert status == "unchanged"
    assert dest.stat().st_mtime_ns == OLD_NS
    assert log["gutenberg-43548"]["status"] == "unchanged"
    assert log["gutenberg-43548"]["sha256"] == hashlib.sha256(body).hexdigest()


def test_etag_not_modified_is_unchanged(tmp_path):
    seen = []

    def handler(req):
        seen.append(req.headers.get("if-none-match"))
        if req.headers.get("if-none-match") == '"v1"':
            return httpx.Response(304)
        return httpx.Response(200, content=b"text", headers={"ETag": '"v1"'})

    _fetch(tmp_path, handler)
    status, dest, _ = _fetch(tmp_path, handler)

    assert seen == [None, '"v1"']
    assert status == "unchanged"
    assert dest.read_bytes() == b"text"


def test_changed_content_is_updated(tmp_path):
    _fetch(tmp_path, lambda req: httpx.Response(200, content=b"v1"))

    status, dest, log = _fetch(tmp_path, lambda req: httpx.Response(200, content=b"v2"))

    assert status == "updated"
    assert dest.read_bytes() == b"v2"
    assert log["gutenberg-43548"]["sha256"] == hashlib.sha256(b"v2").hexdigest()


def test_http_error_leaves_cache_untouched(tmp_path):
    with pytest.raises(httpx.HTTPStatusError):
        _fetch(tmp_path, lambda req: httpx.Response(503))
    assert not (tmp_path / "raw" / "pg43548.txt").exists()


def test_client_has_descriptive_user_agent_and_explicit_timeout():
    agents = []

    def handler(req):
        agents.append(req.headers["user-agent"])
        return httpx.Response(200, content=b"")

    with _client(handler) as client:
        client.get(URL)
        assert client.timeout.read is not None and client.timeout.read <= 60

    assert agents[0].startswith("TarotPlatformCrawler/")
    assert "github.com/hiendv888/tarot-platform" in agents[0]


def test_rate_limiter_keeps_at_most_two_requests_per_second():
    now = [100.0]
    sleeps = []

    def sleep(seconds):
        sleeps.append(seconds)
        now[0] += seconds

    limiter = RateLimiter(min_interval=0.5, clock=lambda: now[0], sleep=sleep)
    limiter.wait()
    limiter.wait()
    now[0] += 1.0
    limiter.wait()

    assert sleeps == [pytest.approx(0.5)]
