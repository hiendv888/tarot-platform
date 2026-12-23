"""Ghi dataset deck ra `data/tarot/`: file từng lá, deck.json, manifest.json, schema.json.

Implements: FR-DECK-005
"""

from __future__ import annotations

import hashlib
import json
import os
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from cards import GROUPS, by_id
from schema import CARD_SCHEMA
from settings import Paths


def dump_json(value: object) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def write_bytes(path: Path, data: bytes) -> None:
    """Ghi atomic (tmp + rename); bỏ qua khi nội dung không đổi để git không thấy thay đổi giả."""
    if path.is_file() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def _previous_manifest(paths: Paths) -> dict:
    try:
        value = json.loads(paths.manifest_file.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return value if isinstance(value, dict) else {}


def export_dataset(
    cards: list[dict],
    paths: Paths,
    *,
    content_version: str,
    sources: list[dict],
    now: datetime | None = None,
) -> dict:
    """Ghi toàn bộ dataset; trả manifest. Caller chịu trách nhiệm validate trước khi gọi."""
    refs = by_id()
    files: dict[str, str] = {}
    written: set[Path] = set()
    for card in cards:
        group = refs[card["id"]].group
        path = paths.cards_dir / group / f"{card['slug']}.json"
        data = dump_json(card)
        write_bytes(path, data)
        written.add(path)
        files[f"{group}/{card['slug']}.json"] = hashlib.sha256(data).hexdigest()

    for group in GROUPS:
        for stale in (paths.cards_dir / group).glob("*.json"):
            if stale not in written:
                stale.unlink()

    write_bytes(paths.deck_file, dump_json(cards))
    write_bytes(paths.schema_file, dump_json(CARD_SCHEMA))

    counts = Counter(refs[c["id"]].group for c in cards)
    manifest = {
        "content_version": content_version,
        "generated_at": "",
        "counts": {group: counts.get(group, 0) for group in GROUPS} | {"total": len(cards)},
        "files": dict(sorted(files.items())),
        "sources": sources,
    }
    previous = _previous_manifest(paths)
    unchanged = all(previous.get(k) == manifest[k] for k in ("content_version", "counts", "files", "sources"))
    if unchanged and previous.get("generated_at"):
        manifest["generated_at"] = previous["generated_at"]
    else:
        stamp = now or datetime.now(timezone.utc)
        manifest["generated_at"] = stamp.replace(microsecond=0).isoformat().replace("+00:00", "Z")
    write_bytes(paths.manifest_file, dump_json(manifest))
    return manifest
