#!/usr/bin/env python3
"""Build data/projects.json for the property search from Reelly search_projects results.

Usage: build_projects.py OUT.json RAW1.txt [RAW2.txt ...]
Each RAW file is one Reelly `search_projects` response ({count, results:[...]}).
If OUT.json already exists, projects in the RAW files replace or add to it by id
(that is how the nightly update merges only the changed projects).
"""
import json, sys, os, re

def year_of(p):
    dt = p.get("completion_datetime") or ""
    if dt[:4].isdigit():
        return int(dt[:4])
    m = re.search(r"(20\d\d)", p.get("completion_date") or "")
    return int(m.group(1)) if m else None

def num(v):
    return round(v) if isinstance(v, (int, float)) and v > 0 else None

def slim(p):
    loc = p.get("location") or {}
    region = (loc.get("region") or "").replace(" Emirate", "").strip() or None
    types = sorted({t.strip().title() for t in (p.get("available_unit_types_display") or []) if t})
    img = (p.get("cover_image") or {}).get("url")
    return {
        "id": p["id"],
        "n": (p.get("name") or "").strip(),
        "dv": (p.get("developer") or "").strip() or None,
        "r": region,
        "a": (loc.get("district") or "").strip() or None,
        "la": loc.get("latitude"), "lo": loc.get("longitude"),
        "p1": num(p.get("min_price")), "p2": num(p.get("max_price")),
        "s1": num(p.get("min_size")), "s2": num(p.get("max_size")),
        "b1": p.get("min_bedrooms"), "b2": p.get("max_bedrooms"),
        "t": types,
        "st": "ready" if p.get("construction_status") == "completed" else "offplan",
        "ss": p.get("sale_status_display"),
        "y": year_of(p),
        "img": img,
        "u": (p.get("updated_at") or "")[:19],
    }

out, raws = sys.argv[1], sys.argv[2:]
db = {}
HOST = "https://reelly-backend.s3.amazonaws.com/"
KEYS = ["dv", "r", "a", "la", "lo", "p1", "p2", "s1", "s2", "b1", "b2", "y", "img", "ss", "u"]
def expand(p):  # the compact file back to the full shape
    for k in KEYS: p.setdefault(k, None)
    p.setdefault("t", [])
    if p["img"] and not p["img"].startswith("http"): p["img"] = HOST + p["img"]  # back to full only while building
    return p
def compact(p):  # 29 Nov 2026: empty fields left out, photo host dropped, points to 5 decimals (assets/js/main.js ObelumUnpack)
    q = {}
    for k, v in p.items():
        if v is None or v == []: continue
        if k == "img" and isinstance(v, str) and v.startswith(HOST): v = v[len(HOST):]
        if k in ("la", "lo") and isinstance(v, float): v = round(v, 5)
        if isinstance(v, float) and v.is_integer(): v = int(v)
        q[k] = v
    return q
if os.path.exists(out):
    for p in json.load(open(out))["projects"]:
        db[p["id"]] = expand(p)
for f in raws:
    for p in json.load(open(f)).get("results", []):
        if p.get("is_published") is False:
            db.pop(p["id"], None)
            continue
        s = slim(p)
        if s["la"] is None or s["lo"] is None:
            continue
        db[p["id"]] = s
# Pins Nico placed by hand (Reelly's point is wrong); these win over every sync.
PIN_FIX = {2546: (24.90989, 54.89016), 3212: (24.90699, 54.88405)}  # Bayn by Ora, Y Views at Bayn (30 Nov 2026)
for i, (la, lo) in PIN_FIX.items():
    if i in db: db[i]["la"], db[i]["lo"] = la, lo
# Card prices from the project's own unit list (30 Nov 2026): Reelly's project summary price is sometimes out of date
# (e.g. Jumeirah Residences Emirates Towers said "from 20.66M" while its units list a 2-bed at 6.78M), so the price,
# size and bedroom ranges come from data/p/<id>.json units when there are any, the same numbers the details page shows.
def from_units(p):
    f = os.path.join(os.path.dirname(os.path.abspath(out)), "p", f"{p['id']}.json")
    if not os.path.exists(f): return
    try: units = [u for u in json.load(open(f)).get("units", []) if u.get("p1")]
    except Exception: return
    if not units: return
    p["p1"] = min(u["p1"] for u in units); p["p2"] = max(u.get("p2") or u["p1"] for u in units)
    sz = [v for u in units for v in (u.get("s1"), u.get("s2")) if v]
    if sz: p["s1"], p["s2"] = min(sz), max(sz)
    bd = [u["beds"] for u in units if isinstance(u.get("beds"), (int, float))]
    if bd: p["b1"], p["b2"] = min(bd), max(bd)
# Handover (30 Nov 2026): the year used by the Handover filter is the year the card and details show (the developer's
# handover, data/p/<id>.json "handover"), not Reelly's construction end; a project whose handover is still to come
# is never marked Ready.
MON = {m: i for i, m in enumerate(["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"], 1)}
TODAY = (2026, 11)
def handover(p):
    f = os.path.join(os.path.dirname(os.path.abspath(out)), "p", f"{p['id']}.json")
    if not os.path.exists(f): return
    try: det = json.load(open(f))
    except Exception: return
    h = (det.get("handover") or "").strip().upper()
    if not h and det.get("end"): # no handover written: the construction end date ("2027-03-13")
        y, mo = int(det["end"][:4]), int(det["end"][5:7])
        if (y, mo) > TODAY and p.get("st") == "ready": p["st"] = "offplan"
        return
    if not h: return
    if h == "READY": p["st"] = "ready"; return
    m = re.search(r"(20\d\d)", h)
    if not m: return
    y = int(m.group(1)); q = re.search(r"Q([1-4])", h); mo = re.search(r"\b([A-Z]{3})\b", h)
    month = (int(q.group(1)) * 3) if q else MON.get(mo.group(1), 12) if mo else 12
    p["y"] = y
    if (y, month) > TODAY and p.get("st") == "ready": p["st"] = "offplan"
for p in db.values(): from_units(p); handover(p)
projects = sorted(db.values(), key=lambda p: p["id"])
latest = max((p["u"] or "" for p in projects), default="")
json.dump({"updated": latest, "count": len(projects), "projects": [compact(p) for p in projects]},
          open(out, "w"), separators=(",", ":"), ensure_ascii=False)
print(f"{len(projects)} projects, latest update {latest}")
