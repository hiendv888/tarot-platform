"""Kiểm dataset deck: schema, đủ 78 lá, id/slug duy nhất, meaning không rỗng, file, manifest, ảnh.

Mỗi lỗi là một dòng, mở đầu bằng `id (slug)` của lá khi lỗi thuộc về một lá.

Implements: FR-DECK-003, FR-DECK-004, FR-DECK-005
"""

from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from jsonschema import Draft202012Validator

from cards import GROUPS, catalogue
from images import validate_images
from schema import CARD_SCHEMA
from settings import CONTENT_VERSION_PATTERN, EXPECTED_CARD_COUNT, Paths
from sources.registry import is_public_domain

_VALIDATOR = Draft202012Validator(CARD_SCHEMA)


def _label(card: dict) -> str:
    return f"{card.get('id', '?')} ({card.get('slug', '?')})"


def validate_cards(cards: list[dict]) -> list[str]:
    errors: list[str] = []
    if len(cards) != EXPECTED_CARD_COUNT:
        errors.append(f"deck: expected {EXPECTED_CARD_COUNT} cards, got {len(cards)}")

    for card in cards:
        if not isinstance(card, dict):
            errors.append(f"deck: card entry is not an object: {type(card).__name__}")
            continue
        label = _label(card)
        for err in sorted(_VALIDATOR.iter_errors(card), key=lambda e: [str(p) for p in e.absolute_path]):
            where = "/".join(str(p) for p in err.absolute_path) or "<card>"
            errors.append(f"{label}: schema {where}: {err.message}")
        meaning = card.get("meaning") if isinstance(card.get("meaning"), dict) else {}
        for orientation in ("upright", "reversed"):
            value = meaning.get(orientation)
            if not isinstance(value, str) or not value.strip():
                errors.append(f"{label}: empty meaning.{orientation}")
        image_license = card.get("image_license")
        if isinstance(image_license, str) and image_license and not is_public_domain(image_license):
            errors.append(f"{label}: image_license {image_license!r} is not public domain")

    cards = [c for c in cards if isinstance(c, dict)]
    for field in ("id", "slug"):
        for value, count in Counter(c.get(field) for c in cards).items():
            if count > 1:
                errors.append(f"deck: duplicate {field}: {value} ({count} cards)")

    expected = {ref.id: ref for ref in catalogue()}
    present = {c.get("id") for c in cards}
    for card_id, ref in expected.items():
        if card_id not in present:
            errors.append(f"deck: missing card: {card_id} ({ref.slug})")
    for card in cards:
        ref = expected.get(card.get("id"))
        if ref is None:
            errors.append(f"{_label(card)}: unknown card id")
            continue
        for field in ("slug", "name_en", "arcana", "suit", "number"):
            if card.get(field) != getattr(ref, field):
                errors.append(f"{_label(card)}: {field} is {card.get(field)!r}, expected {getattr(ref, field)!r}")
    if not errors and [c["id"] for c in cards] != list(expected):
        errors.append("deck: cards are not in canonical order (major 0..21, wands, cups, swords, pentacles)")
    return errors


def _load_json(path: Path, errors: list[str]) -> object | None:
    if not path.is_file():
        errors.append(f"dataset: missing file {path.name}")
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        errors.append(f"dataset: cannot read {path.name}: {exc}")
        return None


def _validate_card_files(cards: list[dict], paths: Paths) -> list[str]:
    errors: list[str] = []
    expected_files: set[Path] = set()
    refs = {r.id: r for r in catalogue()}
    for card in cards:
        ref = refs.get(card.get("id"))
        if ref is None:
            continue
        path = paths.cards_dir / ref.group / f"{card.get('slug')}.json"
        expected_files.add(path)
        if not path.is_file():
            errors.append(f"{_label(card)}: missing card file {path.relative_to(paths.data_dir)}")
            continue
        try:
            on_disk = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            errors.append(f"{_label(card)}: cannot read {path.name}: {exc}")
            continue
        if on_disk != card:
            errors.append(f"{_label(card)}: {path.relative_to(paths.data_dir)} differs from deck.json")
    for group in GROUPS:
        for path in sorted((paths.cards_dir / group).glob("*.json")):
            if path not in expected_files:
                errors.append(f"dataset: unexpected card file {path.relative_to(paths.data_dir)}")
    return errors


def _validate_manifest(manifest: object, cards: list[dict], paths: Paths) -> list[str]:
    if not isinstance(manifest, dict):
        return ["manifest: not a JSON object"]
    errors: list[str] = []
    version = manifest.get("content_version")
    if not isinstance(version, str) or not re.match(CONTENT_VERSION_PATTERN, version):
        errors.append(f"manifest: content_version {version!r} is not YYYY.MM.DD-N")
    for card in cards:
        if card.get("content_version") != version:
            errors.append(f"{_label(card)}: content_version {card.get('content_version')!r} != manifest {version!r}")

    counts = Counter("major" if c.get("arcana") == "major" else c.get("suit") for c in cards)
    expected_counts = {group: counts.get(group, 0) for group in GROUPS} | {"total": len(cards)}
    if manifest.get("counts") != expected_counts:
        errors.append(f"manifest: counts {manifest.get('counts')!r} != dataset {expected_counts!r}")

    files = manifest.get("files")
    if not isinstance(files, dict):
        return [*errors, "manifest: files is not an object"]
    on_disk = {
        path.relative_to(paths.cards_dir).as_posix(): path
        for group in GROUPS
        for path in (paths.cards_dir / group).glob("*.json")
    }
    for name in sorted(set(files) - set(on_disk)):
        errors.append(f"manifest: lists {name} but the file does not exist")
    for name in sorted(set(on_disk) - set(files)):
        errors.append(f"manifest: does not list {name}")
    for name in sorted(set(files) & set(on_disk)):
        digest = hashlib.sha256(on_disk[name].read_bytes()).hexdigest()
        if digest != files[name]:
            errors.append(f"manifest: sha256 mismatch for {name}")
    return errors


def validate_dataset(paths: Paths) -> list[str]:
    """Kiểm dataset đã export trong `data/tarot` — dùng cho `--mode validate`."""
    errors: list[str] = []
    deck = _load_json(paths.deck_file, errors)
    manifest = _load_json(paths.manifest_file, errors)
    _load_json(paths.schema_file, errors)
    if not isinstance(deck, list):
        if deck is not None:
            errors.append("dataset: deck.json is not a JSON array")
        return errors
    errors += validate_cards(deck)
    cards = [c for c in deck if isinstance(c, dict)]
    errors += _validate_card_files(cards, paths)
    if manifest is not None:
        errors += _validate_manifest(manifest, cards, paths)
    errors += validate_images(cards, paths)
    return errors


def report(errors: list[str], *, subject: str, card_count: int | None = None) -> int:
    """In báo cáo; trả exit code (0 khi không lỗi)."""
    for line in errors:
        print(f"ERROR {line}")
    if errors:
        print(f"validate {subject}: FAILED ({len(errors)} errors)")
        return 1
    suffix = f" — {card_count} cards" if card_count is not None else ""
    print(f"validate {subject}: OK{suffix}")
    return 0
