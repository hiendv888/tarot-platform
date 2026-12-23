"""Lớp ý nghĩa theo chủ đề `data/tarot/interpretations/topics.json`: chia lô đầu vào cho bước soạn, ghép bản
soạn + kết quả duyệt thành dataset, và cổng kiểm tất định.

Nội dung do LLM soạn offline từ lớp nghĩa chung hiện đại `interpretations/core.json` theo
`crawler/prompts/topic-authoring.v2.md`, một LLM khác duyệt theo `crawler/prompts/topic-review.v2.md`
(INPUT 2026-12-23). Verdict `pass` phải kèm `evidence` chép nguyên văn từ nguồn của đúng lá, đúng chiều —
assemble kiểm lại, để reviewer không thể đóng dấu hàng loạt. Đoạn trượt duyệt, thiếu evidence hoặc trượt cổng
tất định thì để `null` — ứng dụng quay về nghĩa chung (fail closed). Không chạy trong Vercel build.

CLI:
  python crawler/topics.py batches --out DIR [--count N]
  python crawler/topics.py assemble --drafts DIR --reviews DIR --generator-model M --reviewer-model M

Implements: FR-DECK-009, FR-DECK-013
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

from settings import Paths

TOPIC_CONTENT_VERSION = "2026.12.23-1"
TOPIC_KEYS = ("love", "career", "finance", "family")
ORIENTATIONS = ("upright", "reversed")
TOPIC_REVIEW_STATUSES = frozenset({"llm-reviewed", "approved"})
AUTHORING_PROMPT_VERSION = "topic-authoring-v2"
REVIEW_PROMPT_VERSION = "topic-review-v2"
GROUNDING_SOURCE = "interpretations/core.json"
MIN_CHARS = 80
MAX_CHARS = 450  # khớp hướng dẫn soạn; giữ khối 3 lá trong trần token mặc định (FR-DECK-014, R6)

# Cụm cấm (so khớp nguyên cụm, không phân biệt hoa thường). Nhóm theo rule để dễ duyệt lại:
# R3 sinh mạng/sức khoẻ/pháp lý/tài chính cụ thể, ngôn ngữ chắc chắn, R2 khuyến mại, trung tính giới.
BANNED_PHRASES: tuple[str, ...] = (
    # R3 — sinh mạng, sức khoẻ
    "sẽ chết", "cái chết", "qua đời", "tử vong", "mất mạng", "tự tử", "tự sát", "tai nạn",
    "ung thư", "bệnh nặng", "bệnh hiểm nghèo", "nan y", "mang thai", "có thai", "sảy thai", "phá thai",
    # R3 — pháp lý, tài chính cụ thể
    "khởi kiện", "kiện tụng", "ly hôn", "ly dị", "cổ phiếu", "chứng khoán", "tiền ảo", "tiền điện tử",
    "đầu tư vào", "vay tiền", "lãi suất",
    # Ngôn ngữ chắc chắn / hứa hẹn
    "chắc chắn sẽ", "nhất định sẽ", "đảm bảo sẽ", "100%",
    # R2 — giá, khuyến mại
    "khuyến mãi", "khuyến mại", "giảm giá", "ưu đãi",
    # Trung tính giới
    "đàn ông", "phụ nữ", "thiếu nữ", "chàng trai", "cô gái", "anh ấy", "cô ấy",
)
BANNED_RE = [(p, re.compile(rf"(?<!\w){re.escape(p)}(?!\w)", re.IGNORECASE)) for p in BANNED_PHRASES]
MARKUP_RE = re.compile(r"[*#`<>\[\]_]|[\U0001F300-\U0001FAFF☀-➿]")


def topics_file(paths: Paths) -> Path:
    return paths.data_dir / "interpretations" / "topics.json"


def core_file(paths: Paths) -> Path:
    return paths.data_dir / "interpretations" / "core.json"


def _norm(text: str) -> str:
    return " ".join(text.lower().split())


def evidence_source(core_card: dict, orientation: str) -> str:
    """Văn bản nguồn mà `evidence` phải trích nguyên văn: nghĩa + keywords của đúng chiều, và imagery."""
    parts = [
        (core_card.get("meaning") or {}).get(orientation) or "",
        " | ".join((core_card.get("keywords") or {}).get(orientation) or []),
        core_card.get("imagery") or "",
    ]
    return _norm(" | ".join(parts))


def evidence_ok(evidence: object, source: str) -> bool:
    if not isinstance(evidence, str):
        return False
    words = evidence.split()
    return 2 <= len(words) <= 12 and _norm(evidence) in source


def check_passage(text: object) -> list[str]:
    """Cổng tất định cho một đoạn: kiểu, độ dài, cụm cấm, markup/emoji. Trả danh sách lý do trượt."""
    if not isinstance(text, str) or not text.strip():
        return ["empty"]
    problems: list[str] = []
    n = len(text.strip())
    if n < MIN_CHARS or n > MAX_CHARS:
        problems.append(f"length {n} outside {MIN_CHARS}–{MAX_CHARS}")
    hits = [p for p, rx in BANNED_RE if rx.search(text)]
    if hits:
        problems.append("banned phrase: " + ", ".join(hits))
    if MARKUP_RE.search(text):
        problems.append("markup or emoji")
    return problems


def deck_version(cards: list[dict]) -> str | None:
    versions = {c.get("content_version") for c in cards}
    return next(iter(versions)) if len(versions) == 1 else None


def validate_header(layer: dict, cards: list[dict], name: str, provenance_keys: tuple[str, ...]) -> list[str]:
    """Phần header chung của các lớp LLM soạn: content_version, phiên bản deck, trạng thái duyệt, provenance."""
    errors: list[str] = []
    if not isinstance(layer.get("content_version"), str) or not re.match(r"^\d{4}\.\d{2}\.\d{2}-\d+$", layer["content_version"]):
        errors.append(f"{name}: content_version {layer.get('content_version')!r} is not YYYY.MM.DD-N")
    dv = deck_version(cards)
    if dv is not None and layer.get("deck_content_version") != dv:
        errors.append(f"{name}: deck_content_version {layer.get('deck_content_version')!r} != deck {dv!r}")
    if layer.get("review_status") not in TOPIC_REVIEW_STATUSES:
        errors.append(f"{name}: review_status {layer.get('review_status')!r} not in {sorted(TOPIC_REVIEW_STATUSES)}")
    prov = layer.get("provenance")
    if not isinstance(prov, dict) or any(not isinstance(prov.get(k), str) or not prov[k].strip() for k in provenance_keys):
        errors.append(f"{name}: provenance must have non-empty {', '.join(provenance_keys)}")
    return errors


def validate_topics(layer: object, cards: list[dict]) -> list[str]:
    """Header + provenance hợp lệ, khớp phiên bản deck, đủ slug × chủ đề × chiều; mỗi đoạn là `null` hoặc
    qua `check_passage`."""
    if not isinstance(layer, dict):
        return ["topics.json: not a JSON object"]
    required = ("generator_model", "reviewer_model", "authoring_prompt", "review_prompt", "grounding_source", "generated_at")
    errors = validate_header(layer, cards, "topics.json", required)
    if layer.get("topics") != list(TOPIC_KEYS):
        errors.append(f"topics.json: topics must be {list(TOPIC_KEYS)}")
    entries = layer.get("cards")
    if not isinstance(entries, dict):
        return [*errors, "topics.json: cards is not an object"]
    for card in cards:
        slug = card.get("slug")
        label = f"{card.get('id', '?')} ({slug})"
        entry = entries.get(slug)
        if not isinstance(entry, dict):
            errors.append(f"{label}: missing in topics.json")
            continue
        for topic in TOPIC_KEYS:
            pair = entry.get(topic)
            if not isinstance(pair, dict):
                errors.append(f"{label}: topics.json {topic} is not an object")
                continue
            for o in ORIENTATIONS:
                text = pair.get(o)
                if text is None:
                    continue
                for problem in check_passage(text):
                    errors.append(f"{label}: topics.json {topic}.{o} {problem}")
    known = {c.get("slug") for c in cards}
    for slug in sorted(set(entries) - known):
        errors.append(f"topics.json: unknown slug {slug}")
    return errors


def coverage(layer: dict) -> tuple[int, int]:
    """(số đoạn có nội dung, tổng số ô) — để báo cáo tỉ lệ fail closed."""
    filled = total = 0
    for entry in layer.get("cards", {}).values():
        for topic in TOPIC_KEYS:
            for o in ORIENTATIONS:
                total += 1
                filled += isinstance(entry.get(topic, {}).get(o), str)
    return filled, total


def _load(path: Path) -> object:
    return json.loads(path.read_text(encoding="utf-8"))


def _merge_dir(directory: Path) -> dict:
    merged: dict = {}
    for f in sorted(directory.glob("*.json")):
        data = _load(f)
        if isinstance(data, dict):
            for slug, value in data.items():
                merged.setdefault(slug, {})
                for topic, pair in (value or {}).items():
                    merged[slug].setdefault(topic, {}).update(pair or {})
    return merged


def build_batches(paths: Paths, out_dir: Path, count: int) -> list[Path]:
    """Đầu vào cho bước soạn: mỗi lá kèm lớp core (keywords + meaning hai chiều, imagery). Không đưa nguyên văn
    Waite để nội dung theo chủ đề không thừa hưởng nghĩa 1910."""
    deck = _load(paths.deck_file)
    vi = _load(paths.vi_file)["cards"]
    core = _load(core_file(paths))["cards"]
    items = [
        {
            "slug": c["slug"],
            "name_en": c["name_en"],
            "name_vi": vi[c["slug"]]["name_vi"],
            "arcana": c["arcana"],
            "suit": c["suit"],
            "keywords": core[c["slug"]]["keywords"],
            "meaning": core[c["slug"]]["meaning"],
            "imagery": core[c["slug"]]["imagery"],
        }
        for c in deck
    ]
    out_dir.mkdir(parents=True, exist_ok=True)
    size = -(-len(items) // count)
    written = []
    for i in range(count):
        chunk = items[i * size : (i + 1) * size]
        if not chunk:
            break
        path = out_dir / f"batch-{i + 1}.json"
        path.write_text(json.dumps(chunk, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        written.append(path)
    return written


def assemble(
    paths: Paths,
    drafts: dict,
    reviews: dict,
    *,
    generator_model: str,
    reviewer_model: str,
    generated_at: str,
) -> tuple[dict, list[str]]:
    """Giữ một đoạn chỉ khi reviewer cho `pass` kèm `evidence` có thật trong nguồn core VÀ qua cổng tất định;
    ngược lại `null` kèm lý do trong log."""
    deck = _load(paths.deck_file)
    core = _load(core_file(paths))["cards"]
    rejected: list[str] = []
    cards: dict = {}
    for c in deck:
        slug = c["slug"]
        cards[slug] = {}
        for topic in TOPIC_KEYS:
            cards[slug][topic] = {}
            for o in ORIENTATIONS:
                text = drafts.get(slug, {}).get(topic, {}).get(o)
                verdict = reviews.get(slug, {}).get(topic, {}).get(o) or {}
                reasons = []
                if verdict.get("verdict") != "pass":
                    reasons.append("review: " + "; ".join(verdict.get("reasons") or ["no pass verdict"]))
                elif not evidence_ok(verdict.get("evidence"), evidence_source(core.get(slug, {}), o)):
                    reasons.append(f"review: evidence {verdict.get('evidence')!r} not found verbatim in core source")
                reasons += check_passage(text)
                if reasons:
                    rejected.append(f"{slug} {topic}.{o}: {' | '.join(reasons)}")
                    cards[slug][topic][o] = None
                else:
                    cards[slug][topic][o] = " ".join(str(text).split())
    layer = {
        "content_version": TOPIC_CONTENT_VERSION,
        "deck_content_version": deck_version(deck),
        "language": "vi",
        "review_status": "llm-reviewed",
        "topics": list(TOPIC_KEYS),
        "provenance": {
            "generator_model": generator_model,
            "reviewer_model": reviewer_model,
            "authoring_prompt": AUTHORING_PROMPT_VERSION,
            "review_prompt": REVIEW_PROMPT_VERSION,
            "grounding_source": GROUNDING_SOURCE,
            "generated_at": generated_at,
            "note": "LLM soạn từ lớp nghĩa chung hiện đại (core.json); LLM khác duyệt, verdict pass kèm evidence trích nguồn; chủ dự án sẽ duyệt lại sau.",
        },
        "cards": cards,
    }
    return layer, rejected


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Lớp ý nghĩa theo chủ đề")
    sub = parser.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("batches")
    b.add_argument("--out", type=Path, required=True)
    b.add_argument("--count", type=int, default=4)
    a = sub.add_parser("assemble")
    a.add_argument("--drafts", type=Path, required=True)
    a.add_argument("--reviews", type=Path, required=True)
    a.add_argument("--generator-model", required=True)
    a.add_argument("--reviewer-model", required=True)
    a.add_argument("--rejected-log", type=Path)
    args = parser.parse_args(argv)
    paths = Paths.default()

    if args.cmd == "batches":
        for path in build_batches(paths, args.out, args.count):
            print(f"batch: {path}")
        return 0

    layer, rejected = assemble(
        paths,
        _merge_dir(args.drafts),
        _merge_dir(args.reviews),
        generator_model=args.generator_model,
        reviewer_model=args.reviewer_model,
        generated_at=date.today().isoformat(),
    )
    errors = validate_topics(layer, _load(paths.deck_file))
    if errors:
        for e in errors:
            print(f"ERROR {e}")
        return 1
    out = topics_file(paths)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(layer, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.rejected_log:
        args.rejected_log.write_text("\n".join(rejected) + "\n", encoding="utf-8")
    filled, total = coverage(layer)
    print(f"assemble OK: {filled}/{total} passages, {len(rejected)} null (fail closed) → {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
