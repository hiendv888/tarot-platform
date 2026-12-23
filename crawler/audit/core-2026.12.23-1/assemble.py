"""Ghép lớp nghĩa chung core.json từ bản nháp + bản soạn lại + verdict duyệt.

Dùng: python assemble.py <out.json> <rejected.log>
- drafts/<g>.json: bản nháp đầy đủ; drafts/<g>.rev1.json (nếu có): field soạn lại, khoá phẳng
  "meaning.upright"... ghi đè bản nháp.
- reviews/<g>.json + reviews/<g>.rev1.json: verdict theo field, bản rev1 ghi đè.
Giữ một field chỉ khi verdict mới nhất là `pass` VÀ qua cổng tất định; còn lại `null`.
`meaning.<chiều>` null ⇒ `keywords.<chiều>` null (không trộn keywords hiện đại với meaning Waite).
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from check import BANNED, LIMITS, ORIENTS, text_errors

HERE = Path(__file__).parent
GROUPS = ("major", "wands", "cups", "swords", "pentacles")
FIELDS = ("keywords.upright", "keywords.reversed", "meaning.upright", "meaning.reversed", "imagery")


def load(p):
    return json.loads(p.read_text()) if p.exists() else {}


def get(entry, field):
    head, _, tail = field.partition(".")
    v = entry.get(head)
    return v.get(tail) if tail and isinstance(v, dict) else v


def keyword_errors(kws):
    if not isinstance(kws, list) or not 4 <= len(kws) <= 6 or len(set(kws)) != len(kws):
        return ["keywords: need 4-6 unique items"]
    errs = []
    for k in kws:
        if not isinstance(k, str) or k != k.lower() or not 1 <= len(k.split()) <= 6:
            errs.append(f"keywords: bad item {k!r}")
        errs += [f"keywords: banned '{p}'" for p, rx in BANNED if rx.search(str(k))]
    return errs


def gate(field, value, name_en):
    if field.startswith("keywords"):
        return keyword_errors(value)
    lo, hi = LIMITS["imagery" if field == "imagery" else "meaning"]
    return text_errors(value, field, lo, hi, [name_en])


def main(out_path, log_path):
    rejected, cards, deck_version = [], {}, None
    for g in GROUPS:
        inputs = json.loads((HERE / "in" / f"{g}.json").read_text())
        drafts = load(HERE / "drafts" / f"{g}.json")
        rev = load(HERE / "drafts" / f"{g}.rev1.json")
        reviews = load(HERE / "reviews" / f"{g}.json")
        rev_reviews = load(HERE / "reviews" / f"{g}.rev1.json")
        # Kiểm ảnh (imagery-verify-v1) thay verdict văn bản cho `imagery`: pass → giữ bản nháp; fail → bản
        # `fixed`, chỉ giữ khi lượt soi lại bằng ảnh (imagery2) cho pass.
        img_verify = load(HERE / "reviews" / f"{g}.imagery.json")
        img_recheck = {**load(HERE / "reviews" / "imagery2.major.json"), **load(HERE / "reviews" / "imagery2.minor.json")}
        for c in inputs:
            slug = c["slug"]
            kept = {}
            for f in FIELDS:
                value = rev.get(slug, {}).get(f, get(drafts.get(slug, {}), f))
                verdict = rev_reviews.get(slug, {}).get(f) or reviews.get(slug, {}).get(f) or {}
                iv = img_verify.get(slug) if f == "imagery" else None
                if iv and iv.get("verdict") == "fail":
                    value, verdict = iv.get("fixed"), img_recheck.get(slug) or {"reason": "fixed imagery not rechecked"}
                elif iv:
                    verdict = iv
                reasons = [] if verdict.get("verdict") == "pass" else [f"review: {verdict.get('reason') or 'no pass verdict'}"]
                reasons += gate(f, value, c["name_en"])
                if reasons:
                    rejected.append(f"{slug} {f}: {' | '.join(reasons)}")
                    kept[f] = None
                else:
                    kept[f] = [k.strip() for k in value] if f.startswith("keywords") else " ".join(value.split())
            for o in ORIENTS:
                if kept[f"meaning.{o}"] is None and kept[f"keywords.{o}"] is not None:
                    rejected.append(f"{slug} keywords.{o}: dropped because meaning.{o} is null")
                    kept[f"keywords.{o}"] = None
            cards[slug] = {
                "keywords": {o: kept[f"keywords.{o}"] for o in ORIENTS},
                "meaning": {o: kept[f"meaning.{o}"] for o in ORIENTS},
                "imagery": kept["imagery"],
            }
    deck = json.loads(Path("/home/hiendv@aht.local/workspace/tarot-platform/data/tarot/deck.json").read_text())
    versions = {c["content_version"] for c in deck}
    deck_version = versions.pop() if len(versions) == 1 else None
    assert [c["slug"] for c in deck] == list(cards), "slug order must follow deck.json"
    layer = {
        "content_version": "2026.12.23-1",
        "deck_content_version": deck_version,
        "language": "vi",
        "review_status": "llm-reviewed",
        "fields": ["keywords", "meaning", "imagery"],
        "provenance": {
            "generator_model": "claude-opus-5-5",
            "reviewer_model": "claude-sonnet-5",
            "authoring_prompt": "core-authoring-v1",
            "review_prompt": "core-review-v1",
            "grounding_source": "gutenberg-43548",
            "imagery_verification": "imagery-verify-v1: đối chiếu từng lá với public/tarot/cards/<slug>.webp "
            "(claude-opus-5-5), bản sửa được soi lại bằng ảnh ở context riêng",
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "note": "Nghĩa theo cách đọc Rider–Waite–Smith hiện đại do LLM soạn, nguyên văn Waite chỉ để tham khảo; "
            "imagery tả hình RWS 1909; LLM khác duyệt; chủ dự án sẽ duyệt lại sau.",
        },
        "cards": cards,
    }
    Path(out_path).write_text(json.dumps(layer, ensure_ascii=False, indent=2) + "\n")
    Path(log_path).write_text("\n".join(rejected) + ("\n" if rejected else ""))
    total = len(cards) * len(FIELDS)
    kept_n = sum(get(e, f) is not None for e in cards.values() for f in FIELDS)
    print(f"{kept_n}/{total} field kept; {len(rejected)} rejected line(s)")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
