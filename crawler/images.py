"""Ảnh lá bài: tra Wikimedia Commons, tải bản quét RWS vào cache, xuất WebP + thumbnail, card back.

- Chỉ nhận file có LicenseShortName "Public domain" hoặc PD-*; file khác bị từ chối, không tải.
- Ảnh gốc cache tại `crawler/.cache/raw/images/{slug}.jpg`; sha1 khớp Commons → không tải lại.
- Xuất `public/tarot/cards/{slug}.webp` (cạnh dài 900 px, ≤ 200 KB) và
  `public/tarot/cards/thumbs/{slug}.webp` (cạnh dài 300 px, ≤ 40 KB); không phóng to ảnh nhỏ.
- `public/tarot/card-back.webp`: mặt sau tự vẽ bằng Pillow (không dùng artwork có sẵn).

Implements: FR-DECK-001, FR-DECK-003, FR-DECK-004
"""

from __future__ import annotations

import hashlib
import io
import json
import math
from pathlib import Path
from typing import Iterable

import httpx
from bs4 import BeautifulSoup
from PIL import Image, ImageDraw, UnidentifiedImageError

from cards import CardRef, catalogue
from export import dump_json, write_bytes
from fetch import FetchLog, RateLimiter, fetch_to_cache, utc_now
from settings import Paths
from sources.registry import (
    COMMONS_API,
    COMMONS_BATCH_SIZE,
    COMMONS_FILE_PAGE_PREFIX,
    commons_file_name,
    is_public_domain,
)

IMAGE_LONG_EDGE = 900
THUMB_LONG_EDGE = 300
IMAGE_MAX_BYTES = 200 * 1024
THUMB_MAX_BYTES = 40 * 1024
WEBP_QUALITY = 80
WEBP_MIN_QUALITY = 50

CARD_BACK_SIZE = (600, 1000)
CARD_BACK_PURPLE = (0x30, 0x24, 0x4D)
CARD_BACK_GOLD = (0xC8, 0xA6, 0x6A)


class ImageSizeError(Exception):
    """Không nén được ảnh dưới giới hạn dung lượng ở mức quality tối thiểu."""


def _label(card_or_ref) -> str:
    if isinstance(card_or_ref, CardRef):
        return f"{card_or_ref.id} ({card_or_ref.slug})"
    return f"{card_or_ref.get('id', '?')} ({card_or_ref.get('slug', '?')})"


def strip_html(value: object) -> str:
    return BeautifulSoup(str(value or ""), "html.parser").get_text(" ", strip=True)


def sha1_file(path: Path) -> str:
    return hashlib.sha1(path.read_bytes()).hexdigest()


# --- Commons ------------------------------------------------------------------------------------


def query_commons(client: httpx.Client, names: list[str], *, limiter: RateLimiter) -> dict[str, dict]:
    """Tra `imageinfo` (url, sha1, extmetadata) cho các file Commons; trả {tên file: info}."""
    found: dict[str, dict] = {}
    for start in range(0, len(names), COMMONS_BATCH_SIZE):
        batch = names[start:start + COMMONS_BATCH_SIZE]
        limiter.wait()
        response = client.get(
            COMMONS_API,
            params={
                "action": "query",
                "format": "json",
                "formatversion": "2",
                "prop": "imageinfo",
                "iiprop": "url|sha1|mime|size|extmetadata",
                "iiextmetadatafilter": "LicenseShortName|License|UsageTerms|Artist",
                "titles": "|".join(f"File:{name}" for name in batch),
            },
        )
        response.raise_for_status()
        for page in response.json().get("query", {}).get("pages", []):
            info_list = page.get("imageinfo") or []
            if page.get("missing") or not info_list:
                continue
            info = info_list[0]
            meta = info.get("extmetadata") or {}
            name = str(page.get("title", "")).removeprefix("File:").replace("_", " ")
            found[name] = {
                "image_source": info.get("descriptionurl")
                or COMMONS_FILE_PAGE_PREFIX + name.replace(" ", "_"),
                "image_license": strip_html((meta.get("LicenseShortName") or {}).get("value")),
                "url": str(info.get("url", "")).split("?", 1)[0],
                "sha1": info.get("sha1"),
                "mime": info.get("mime"),
                "width": info.get("width"),
                "height": info.get("height"),
                "artist": strip_html((meta.get("Artist") or {}).get("value")),
            }
    return found


def _metadata_file(paths: Paths) -> Path:
    return paths.raw_dir / "commons-images.json"


def load_image_meta(paths: Paths) -> dict[str, dict]:
    path = _metadata_file(paths)
    if not path.is_file():
        return {}
    value = json.loads(path.read_text(encoding="utf-8"))
    return value if isinstance(value, dict) else {}


def fetch_images(
    paths: Paths,
    client: httpx.Client,
    *,
    log: FetchLog,
    limiter: RateLimiter,
    refs: Iterable[CardRef] | None = None,
) -> tuple[dict[str, dict], list[str]]:
    """Tải ảnh gốc public domain vào cache; trả (metadata theo slug, lỗi theo lá)."""
    refs = list(refs) if refs is not None else list(catalogue())
    names = {ref.slug: commons_file_name(ref) for ref in refs}
    infos = query_commons(client, list(names.values()), limiter=limiter)
    stored = load_image_meta(paths)
    meta: dict[str, dict] = {}
    errors: list[str] = []
    for ref in refs:
        name = names[ref.slug]
        info = infos.get(name)
        stored.pop(ref.slug, None)
        if info is None:
            errors.append(f"{_label(ref)}: Commons file {name!r} not found")
            continue
        if not is_public_domain(info["image_license"]):
            errors.append(
                f"{_label(ref)}: Commons file {name!r} license {info['image_license']!r} rejected "
                "(public domain only)"
            )
            continue
        dest = paths.raw_dir / "images" / f"{ref.slug}{Path(name).suffix.lower()}"
        key = f"commons:{ref.slug}"
        if dest.is_file() and sha1_file(dest) == info["sha1"]:
            previous = log.get(key) or {}
            log.set(key, {**previous, "url": info["url"], "path": dest.name, "license": info["image_license"],
                          "sha1": info["sha1"], "source_page": info["image_source"],
                          "fetched_at": previous.get("fetched_at") or utc_now(), "checked_at": utc_now(),
                          "status": "unchanged"})
            print(f"fetch unchanged: {key}")
        else:
            fetch_to_cache(
                client, key=key, url=info["url"], dest=dest, log=log, license=info["image_license"],
                limiter=limiter, extra={"sha1": info["sha1"], "source_page": info["image_source"]},
            )
            if sha1_file(dest) != info["sha1"]:
                dest.unlink()
                errors.append(f"{_label(ref)}: downloaded {name!r} does not match Commons sha1")
                continue
        meta[ref.slug] = {"file": name, **info}
    stored.update(meta)
    write_bytes(_metadata_file(paths), dump_json(dict(sorted(stored.items()))))
    return meta, errors


# --- WebP ---------------------------------------------------------------------------------------


def resize_webp(
    src: Path,
    dest: Path,
    *,
    long_edge: int,
    max_bytes: int,
    quality: int = WEBP_QUALITY,
    min_quality: int = WEBP_MIN_QUALITY,
) -> int:
    """Thu nhỏ (không phóng to) về cạnh dài `long_edge`, nén WebP ≤ `max_bytes`; trả số byte."""
    with Image.open(src) as opened:
        image = opened.convert("RGB")
    image.thumbnail((long_edge, long_edge), Image.Resampling.LANCZOS)
    for q in range(quality, min_quality - 1, -5):
        buffer = io.BytesIO()
        image.save(buffer, "WEBP", quality=q, method=6)
        data = buffer.getvalue()
        if len(data) <= max_bytes:
            write_bytes(dest, data)
            return len(data)
    raise ImageSizeError(f"{src.name}: cannot fit {long_edge}px WebP under {max_bytes} bytes")


def export_images(cards: list[dict], paths: Paths) -> list[str]:
    errors: list[str] = []
    for card in cards:
        slug = card.get("slug", "")
        sources = sorted((paths.raw_dir / "images").glob(f"{slug}.*"))
        if not sources:
            errors.append(f"{_label(card)}: source image not in cache — run --mode fetch")
            continue
        try:
            resize_webp(sources[0], paths.images_dir / f"{slug}.webp", long_edge=IMAGE_LONG_EDGE,
                        max_bytes=IMAGE_MAX_BYTES)
            resize_webp(sources[0], paths.thumbs_dir / f"{slug}.webp", long_edge=THUMB_LONG_EDGE,
                        max_bytes=THUMB_MAX_BYTES)
        except (ImageSizeError, OSError, UnidentifiedImageError) as exc:
            errors.append(f"{_label(card)}: cannot export image: {exc}")
    return errors


def _star(cx: float, cy: float, outer: float, inner: float, points: int, rotation: float = -90.0):
    coords = []
    for i in range(points * 2):
        radius = outer if i % 2 == 0 else inner
        angle = math.radians(rotation + i * 180.0 / points)
        coords.append((cx + radius * math.cos(angle), cy + radius * math.sin(angle)))
    return coords


def render_card_back(dest: Path) -> int:
    """Mặt sau lá bài: nền tím #30244D, viền + sao tám cánh vàng #C8A66A. Vẽ 2× rồi thu nhỏ (khử răng cưa)."""
    scale = 2
    width, height = CARD_BACK_SIZE[0] * scale, CARD_BACK_SIZE[1] * scale
    image = Image.new("RGB", (width, height), CARD_BACK_PURPLE)
    draw = ImageDraw.Draw(image)
    gold, purple = CARD_BACK_GOLD, CARD_BACK_PURPLE

    outer, inner = 28 * scale, 44 * scale
    draw.rounded_rectangle((outer, outer, width - outer, height - outer), radius=24 * scale,
                           outline=gold, width=6 * scale)
    draw.rounded_rectangle((inner, inner, width - inner, height - inner), radius=16 * scale,
                           outline=gold, width=2 * scale)

    for x in (inner + 30 * scale, width - inner - 30 * scale):
        for y in (inner + 30 * scale, height - inner - 30 * scale):
            draw.polygon(_star(x, y, 16 * scale, 5 * scale, 4), fill=gold)

    cx, cy = width / 2, height / 2
    for y in (inner + 70 * scale, height - inner - 70 * scale):
        draw.line((cx - 150 * scale, y, cx + 150 * scale, y), fill=gold, width=2 * scale)
        draw.polygon(_star(cx, y, 12 * scale, 4 * scale, 4), fill=gold)

    draw.ellipse((cx - 190 * scale, cy - 190 * scale, cx + 190 * scale, cy + 190 * scale),
                 outline=gold, width=4 * scale)
    draw.ellipse((cx - 172 * scale, cy - 172 * scale, cx + 172 * scale, cy + 172 * scale),
                 outline=gold, width=2 * scale)
    draw.polygon(_star(cx, cy, 160 * scale, 66 * scale, 8), fill=gold)
    draw.polygon(_star(cx, cy, 110 * scale, 46 * scale, 8, rotation=-67.5), fill=purple)
    draw.polygon(_star(cx, cy, 70 * scale, 30 * scale, 8), fill=gold)
    draw.ellipse((cx - 14 * scale, cy - 14 * scale, cx + 14 * scale, cy + 14 * scale), fill=purple)

    image = image.resize(CARD_BACK_SIZE, Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=WEBP_QUALITY, method=6)
    write_bytes(dest, buffer.getvalue())
    return len(buffer.getvalue())


# --- Validate -----------------------------------------------------------------------------------


def _check_webp(path: Path, *, label: str, field: str, max_bytes: int, long_edge: int) -> list[str]:
    if not path.is_file():
        return [f"{label}: missing {field} file {path.name}"]
    size = path.stat().st_size
    if size > max_bytes:
        return [f"{label}: {field} {size / 1024:.1f} KB exceeds {max_bytes // 1024} KB"]
    try:
        with Image.open(path) as image:
            fmt, dims = image.format, image.size
    except (OSError, UnidentifiedImageError) as exc:
        return [f"{label}: {field} is not a readable image: {exc}"]
    errors = []
    if fmt != "WEBP":
        errors.append(f"{label}: {field} format is {fmt}, expected WEBP")
    if max(dims) > long_edge:
        errors.append(f"{label}: {field} long edge {max(dims)} px exceeds {long_edge} px")
    return errors


def validate_images(cards: list[dict], paths: Paths) -> list[str]:
    errors: list[str] = []
    public_root = paths.root / "public"
    for card in cards:
        for field, max_bytes, long_edge in (
            ("image", IMAGE_MAX_BYTES, IMAGE_LONG_EDGE),
            ("thumb", THUMB_MAX_BYTES, THUMB_LONG_EDGE),
        ):
            rel = card.get(field)
            if not isinstance(rel, str) or not rel.startswith("/tarot/"):
                continue  # schema đã báo lỗi
            errors += _check_webp(public_root / rel.lstrip("/"), label=_label(card), field=field,
                                  max_bytes=max_bytes, long_edge=long_edge)
    errors += _check_webp(paths.public_dir / "card-back.webp", label="deck", field="card back",
                          max_bytes=IMAGE_MAX_BYTES, long_edge=max(CARD_BACK_SIZE))
    return errors
