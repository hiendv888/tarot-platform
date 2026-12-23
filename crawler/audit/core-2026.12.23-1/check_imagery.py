"""Cổng tất định cho file kiểm ảnh (imagery-verify-v1).

Dùng: python check_imagery.py <verify.json> <input.json>
"""
import json
import sys

from check import LIMITS, text_errors

verify = json.load(open(sys.argv[1]))
cards = json.load(open(sys.argv[2]))
errs = []
if list(verify) != [c["slug"] for c in cards]:
    errs.append("slugs/order mismatch")
for c in cards:
    v = verify.get(c["slug"])
    if not isinstance(v, dict) or v.get("verdict") not in ("pass", "fail"):
        errs.append(f"{c['slug']}: missing or bad verdict")
        continue
    if v["verdict"] == "fail":
        if not v.get("wrong"):
            errs.append(f"{c['slug']}: fail needs 'wrong' list")
        lo, hi = LIMITS["imagery"]
        errs += [f"{c['slug']}.{e}" for e in text_errors(v.get("fixed"), "fixed", lo, hi, [c["name_en"]])]
    elif v.get("fixed"):
        errs.append(f"{c['slug']}: pass must have empty 'fixed'")
for e in errs:
    print(e)
print(f"{len(errs)} error(s)")
sys.exit(1 if errs else 0)
