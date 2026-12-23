"""CLI crawler deck (văn bản Waite + ảnh RWS): `python crawler/main.py --mode fetch|normalize|validate|export|all`.

Chạy local trong venv `crawler/.venv`; không chạy trong Vercel build/request.

Implements: FR-DECK-001, FR-DECK-002, FR-DECK-003, FR-DECK-004, FR-DECK-005
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import httpx

from export import dump_json, export_dataset, write_bytes
from extract import SourceFormatError, parse_source
from fetch import FetchLog, RateLimiter, fetch_to_cache, make_client
from images import export_images, fetch_images, load_image_meta, render_card_back
from normalize import build_cards
from settings import CONTENT_VERSION, Paths
from sources.registry import IMAGE_SOURCE_ENTRY, TEXT_SOURCES, WAITE_TEXT
from validate import report, validate_cards, validate_dataset

MODES = ("fetch", "normalize", "validate", "export", "all")


def run_fetch(paths: Paths) -> int:
    log = FetchLog(paths.fetch_log)
    limiter = RateLimiter()
    try:
        with make_client() as client:
            for source in TEXT_SOURCES:
                fetch_to_cache(
                    client,
                    key=source.key,
                    url=source.download_url,
                    dest=paths.raw_dir / source.cache_name,
                    log=log,
                    license=source.license,
                    limiter=limiter,
                )
            _meta, errors = fetch_images(paths, client, log=log, limiter=limiter)
    except httpx.HTTPError as exc:
        print(f"fetch FAILED: {type(exc).__name__}: {exc}")
        return 1
    finally:
        log.save()
    if errors:
        return report(errors, subject="fetch images")
    return 0


def _image_fields(paths: Paths) -> dict[str, dict]:
    return {
        slug: {"image_source": info.get("image_source"), "image_license": info.get("image_license")}
        for slug, info in load_image_meta(paths).items()
    }


def run_normalize(paths: Paths, content_version: str) -> int:
    raw_path = paths.raw_dir / WAITE_TEXT.cache_name
    if not raw_path.is_file():
        print(f"normalize FAILED: {raw_path} not found — run --mode fetch first")
        return 1
    try:
        parsed = parse_source(raw_path.read_text(encoding="utf-8"))
    except SourceFormatError as exc:
        print(f"normalize FAILED: {exc}")
        return 1
    cards, errors = build_cards(parsed, content_version=content_version, image_meta=_image_fields(paths))
    errors += validate_cards(cards) if not errors else []
    if errors:
        return report(errors, subject="normalize")
    write_bytes(paths.normalized_file, dump_json(cards))
    print(f"normalize OK: {len(cards)} cards → {paths.normalized_file}")
    return 0


def run_export(paths: Paths, content_version: str) -> int:
    if not paths.normalized_file.is_file():
        print(f"export FAILED: {paths.normalized_file} not found — run --mode normalize first")
        return 1
    cards = json.loads(paths.normalized_file.read_text(encoding="utf-8"))
    errors = validate_cards(cards)
    if errors:
        return report(errors, subject="export (pre-check)")
    image_errors = export_images(cards, paths)
    if image_errors:
        return report(image_errors, subject="export images")
    render_card_back(paths.public_dir / "card-back.webp")
    log = FetchLog(paths.fetch_log)
    sources = [source.manifest_entry(log.get(source.key)) for source in TEXT_SOURCES]
    sources.append(IMAGE_SOURCE_ENTRY)
    manifest = export_dataset(cards, paths, content_version=content_version, sources=sources)
    print(f"export OK: {manifest['counts']['total']} cards, content_version {manifest['content_version']}")
    return 0


def run_validate(paths: Paths) -> int:
    errors = validate_dataset(paths)
    count = None
    if paths.deck_file.is_file() and not errors:
        count = len(json.loads(paths.deck_file.read_text(encoding="utf-8")))
    return report(errors, subject="dataset", card_count=count)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Tarot deck crawler (Waite text, RWS images)")
    parser.add_argument("--mode", required=True, choices=MODES)
    parser.add_argument("--root", type=Path, help="repo root (mặc định: thư mục cha của crawler/)")
    parser.add_argument("--cache-dir", type=Path, help="cache raw/normalized (mặc định: crawler/.cache)")
    parser.add_argument("--content-version", default=CONTENT_VERSION)
    args = parser.parse_args(argv)

    if args.root:
        paths = Paths.for_root(args.root, args.cache_dir)
    else:
        default = Paths.default()
        paths = Paths.for_root(default.root, args.cache_dir or default.cache_dir)

    steps = {
        "fetch": lambda: run_fetch(paths),
        "normalize": lambda: run_normalize(paths, args.content_version),
        "export": lambda: run_export(paths, args.content_version),
        "validate": lambda: run_validate(paths),
    }
    order = ("fetch", "normalize", "export", "validate") if args.mode == "all" else (args.mode,)
    for step in order:
        code = steps[step]()
        if code != 0:
            return code
    return 0


if __name__ == "__main__":
    sys.exit(main())
