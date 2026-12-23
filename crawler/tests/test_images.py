"""Ảnh RWS từ Wikimedia Commons: map tên file, license, tải + cache, resize WebP, validate.

Implements: FR-DECK-001, FR-DECK-003, FR-DECK-004
"""

from __future__ import annotations

import copy
import hashlib
import io
import json
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from PIL import Image

from cards import by_id
from conftest import write_images
from fetch import FetchLog, RateLimiter, make_client
from images import (
    IMAGE_MAX_BYTES,
    THUMB_MAX_BYTES,
    ImageSizeError,
    export_images,
    fetch_images,
    query_commons,
    render_card_back,
    resize_webp,
    validate_images,
)
from settings import Paths
from sources.registry import commons_files, is_public_domain
from validate import validate_cards

NO_WAIT = RateLimiter(min_interval=0, sleep=lambda s: None)


def _jpeg(size=(1144, 1919), color=(200, 160, 90)) -> bytes:
    image = Image.new("RGB", size, color)
    for x in range(0, size[0], 37):
        for y in range(0, size[1], 41):
            image.putpixel((x, y), (x % 256, y % 256, (x * y) % 256))
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=90)
    return buffer.getvalue()


def _api_page(title: str, *, license_name: str, body: bytes) -> dict:
    slug_url = title.replace(" ", "_")
    return {
        "ns": 6,
        "title": f"File:{title}",
        "imageinfo": [
            {
                "url": f"https://upload.wikimedia.org/wikipedia/commons/x/xx/{slug_url}?utm_source=commons",
                "descriptionurl": f"https://commons.wikimedia.org/wiki/File:{slug_url}",
                "sha1": hashlib.sha1(body).hexdigest(),
                "mime": "image/jpeg",
                "width": 1144,
                "height": 1919,
                "size": len(body),
                "extmetadata": {
                    "LicenseShortName": {"value": license_name},
                    "Artist": {"value": '<bdi><a href="x"><span title="y">Pamela Colman Smith</span></a></bdi>'},
                },
            }
        ],
    }


class FakeCommons:
    """MockTransport: MediaWiki API + upload.wikimedia.org, đếm request tải ảnh."""

    def __init__(self, licenses: dict[str, str], body: bytes):
        self.licenses = licenses
        self.body = body
        self.downloads: list[str] = []
        self.api_calls = 0
        self.agents: set[str] = set()

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.agents.add(request.headers["user-agent"])
        if request.url.host == "commons.wikimedia.org":
            self.api_calls += 1
            titles = parse_qs(urlparse(str(request.url)).query)["titles"][0].split("|")
            pages = []
            for title in titles:
                name = title.removeprefix("File:")
                if name in self.licenses:
                    pages.append(_api_page(name, license_name=self.licenses[name], body=self.body))
                else:
                    pages.append({"ns": 6, "title": title, "missing": True})
            return httpx.Response(200, json={"batchcomplete": True, "query": {"pages": pages}})
        self.downloads.append(request.url.path)
        return httpx.Response(200, content=self.body)


def test_commons_file_map_covers_78_unique_files():
    files = commons_files()

    assert len(files) == 78
    assert len(set(files.values())) == 78
    assert files["the-fool"] == "RWS Tarot 00 Fool.jpg"
    assert files["wheel-of-fortune"] == "RWS Tarot 10 Wheel of Fortune.jpg"
    assert files["judgement"] == "RWS Tarot 20 Judgement.jpg"
    assert files["the-world"] == "RWS Tarot 21 World.jpg"
    assert files["ace-of-wands"] == "Wands01.jpg"
    assert files["page-of-cups"] == "Cups11.jpg"
    assert files["queen-of-swords"] == "Swords13.jpg"
    assert files["king-of-pentacles"] == "Pents14.jpg"


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Public domain", True),
        ("PD-old-100", True),
        ("PD-US-expired", True),
        ("CC BY-SA 4.0", False),
        ("CC0", False),
        ("", False),
        (None, False),
    ],
)
def test_only_public_domain_licenses_are_accepted(name, expected):
    assert is_public_domain(name) is expected


def test_query_commons_parses_imageinfo_and_strips_html():
    body = _jpeg((40, 60))
    fake = FakeCommons({"RWS Tarot 00 Fool.jpg": "Public domain"}, body)
    with make_client(transport=httpx.MockTransport(fake)) as client:
        infos = query_commons(client, ["RWS Tarot 00 Fool.jpg"], limiter=NO_WAIT)

    info = infos["RWS Tarot 00 Fool.jpg"]
    assert info["image_source"] == "https://commons.wikimedia.org/wiki/File:RWS_Tarot_00_Fool.jpg"
    assert info["image_license"] == "Public domain"
    assert info["url"] == "https://upload.wikimedia.org/wikipedia/commons/x/xx/RWS_Tarot_00_Fool.jpg"
    assert info["sha1"] == hashlib.sha1(body).hexdigest()
    assert info["artist"] == "Pamela Colman Smith"


def test_fetch_images_rejects_non_public_domain_and_caches_the_rest(tmp_path):
    paths = Paths.for_root(tmp_path)
    refs = [by_id()["major_00"], by_id()["wands_01"]]
    body = _jpeg((40, 60))
    fake = FakeCommons({"RWS Tarot 00 Fool.jpg": "Public domain", "Wands01.jpg": "CC BY-SA 4.0"}, body)
    log = FetchLog(paths.fetch_log)

    with make_client(transport=httpx.MockTransport(fake)) as client:
        meta, errors = fetch_images(paths, client, log=log, limiter=NO_WAIT, refs=refs)

    assert any(e.startswith("wands_01 (ace-of-wands)") and "CC BY-SA 4.0" in e for e in errors)
    assert "ace-of-wands" not in meta
    assert meta["the-fool"]["image_license"] == "Public domain"
    assert len(fake.downloads) == 1
    assert (paths.raw_dir / "images" / "the-fool.jpg").read_bytes() == body
    assert not (paths.raw_dir / "images" / "ace-of-wands.jpg").exists()
    assert all(agent.startswith("TarotPlatformCrawler/") for agent in fake.agents)
    stored = json.loads((paths.raw_dir / "commons-images.json").read_text(encoding="utf-8"))
    assert stored["the-fool"]["image_source"].startswith("https://commons.wikimedia.org/wiki/File:")


def test_fetch_images_skips_download_when_cached_sha1_matches(tmp_path):
    paths = Paths.for_root(tmp_path)
    refs = [by_id()["major_00"]]
    body = _jpeg((40, 60))
    fake = FakeCommons({"RWS Tarot 00 Fool.jpg": "Public domain"}, body)
    with make_client(transport=httpx.MockTransport(fake)) as client:
        fetch_images(paths, client, log=FetchLog(paths.fetch_log), limiter=NO_WAIT, refs=refs)
        log = FetchLog(paths.fetch_log)
        _meta, errors = fetch_images(paths, client, log=log, limiter=NO_WAIT, refs=refs)

    assert errors == []
    assert len(fake.downloads) == 1
    assert log.get("commons:the-fool")["status"] == "unchanged"


def test_fetch_images_reports_missing_commons_file(tmp_path):
    paths = Paths.for_root(tmp_path)
    fake = FakeCommons({}, b"")
    with make_client(transport=httpx.MockTransport(fake)) as client:
        meta, errors = fetch_images(
            paths, client, log=FetchLog(paths.fetch_log), limiter=NO_WAIT, refs=[by_id()["cups_02"]],
        )

    assert meta == {}
    assert any(e.startswith("cups_02 (two-of-cups)") and "Cups02.jpg" in e for e in errors)


def test_resize_produces_900px_image_and_300px_thumb_within_limits(tmp_path):
    src = tmp_path / "src.jpg"
    src.write_bytes(_jpeg())

    big = resize_webp(src, tmp_path / "big.webp", long_edge=900, max_bytes=IMAGE_MAX_BYTES)
    small = resize_webp(src, tmp_path / "small.webp", long_edge=300, max_bytes=THUMB_MAX_BYTES)

    with Image.open(tmp_path / "big.webp") as image:
        assert image.format == "WEBP"
        assert max(image.size) == 900
        assert abs(image.size[0] / image.size[1] - 1144 / 1919) < 0.01
    with Image.open(tmp_path / "small.webp") as image:
        assert max(image.size) == 300
    assert big <= IMAGE_MAX_BYTES
    assert small <= THUMB_MAX_BYTES


def test_resize_never_upscales(tmp_path):
    src = tmp_path / "src.jpg"
    src.write_bytes(_jpeg((120, 200)))
    resize_webp(src, tmp_path / "out.webp", long_edge=900, max_bytes=IMAGE_MAX_BYTES)
    with Image.open(tmp_path / "out.webp") as image:
        assert image.size == (120, 200)


def test_resize_fails_closed_when_limit_is_unreachable(tmp_path):
    src = tmp_path / "src.jpg"
    src.write_bytes(_jpeg())
    with pytest.raises(ImageSizeError):
        resize_webp(src, tmp_path / "out.webp", long_edge=900, max_bytes=200)
    assert not (tmp_path / "out.webp").exists()


def test_export_images_writes_card_and_thumb(tmp_path, valid_cards):
    paths = Paths.for_root(tmp_path)
    card = valid_cards[0]
    (paths.raw_dir / "images").mkdir(parents=True)
    (paths.raw_dir / "images" / "the-fool.jpg").write_bytes(_jpeg())

    errors = export_images([card], paths)

    assert errors == []
    assert (paths.images_dir / "the-fool.webp").is_file()
    assert (paths.thumbs_dir / "the-fool.webp").is_file()


def test_export_images_reports_missing_source(tmp_path, valid_cards):
    errors = export_images(valid_cards[:1], Paths.for_root(tmp_path))
    assert any(e.startswith("major_00 (the-fool)") for e in errors)


def test_card_back_is_generated_600x1000_in_brand_colors(tmp_path):
    dest = tmp_path / "card-back.webp"
    render_card_back(dest)

    with Image.open(dest) as image:
        assert image.format == "WEBP"
        assert image.size == (600, 1000)
        rgb = image.convert("RGB")
        colors = rgb.getcolors(maxcolors=600 * 1000)
    purple = sum(n for n, (r, g, b) in colors if abs(r - 0x30) < 12 and abs(g - 0x24) < 12 and abs(b - 0x4D) < 12)
    gold = sum(n for n, (r, g, b) in colors if abs(r - 0xC8) < 20 and abs(g - 0xA6) < 20 and abs(b - 0x6A) < 20)
    assert purple > 0.4 * 600 * 1000
    assert gold > 0.01 * 600 * 1000


def test_validate_images_accepts_complete_set(tmp_path, valid_cards):
    write_images(tmp_path, valid_cards)
    assert validate_images(valid_cards, Paths.for_root(tmp_path)) == []


def test_validate_images_reports_missing_and_oversized_files(tmp_path, valid_cards):
    write_images(tmp_path, valid_cards)
    paths = Paths.for_root(tmp_path)
    (paths.thumbs_dir / "the-fool.webp").unlink()
    (paths.images_dir / "death.webp").write_bytes(b"\0" * (IMAGE_MAX_BYTES + 1))

    errors = validate_images(valid_cards, paths)

    assert any(e.startswith("major_00 (the-fool)") and "thumb" in e for e in errors)
    assert any(e.startswith("major_13 (death)") and "KB" in e for e in errors)


def test_validate_images_requires_card_back(tmp_path, valid_cards):
    write_images(tmp_path, valid_cards)
    paths = Paths.for_root(tmp_path)
    (paths.public_dir / "card-back.webp").unlink()
    assert any("card-back.webp" in e for e in validate_images(valid_cards, paths))


def test_validate_cards_rejects_missing_or_non_public_domain_image_license(valid_cards):
    cards = copy.deepcopy(valid_cards)
    cards[0]["image_license"] = "CC BY-SA 4.0"
    cards[1]["image_source"] = None
    errors = validate_cards(cards)
    assert any(e.startswith("major_00 (the-fool)") and "image_license" in e for e in errors)
    assert any(e.startswith("major_01 (the-magician)") and "image_source" in e for e in errors)
