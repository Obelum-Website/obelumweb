#!/usr/bin/env python3
"""Build data/market.json for the Market Data page (3 Dec 2026).
One row per UAE project from data/projects.json + data/p/<id>.json (Reelly) + data/cards.json
+ data/dld.json (DLD registry facts read through Reelly: project number, construction %, escrow, units).
When the DLD open-data files are added (transactions, rents, mortgages), this script grows to add
price history, area comparisons, yields and service charges by building from them."""
import json, os, re
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
J = lambda p: json.load(open(os.path.join(ROOT, p)))
P = J("data/projects.json")["projects"]
cards = J("data/cards.json")
dld = J("data/dld.json") if os.path.exists(os.path.join(ROOT, "data/dld.json")) else {}
UAE = {"Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Ras al-Khaimah", "Umm al-Quwain", "Fujairah"}
def emirate(p):
    """Projects Reelly lists without an emirate (7 Dec 2026): placed by their map position."""
    la, lo = p.get("la"), p.get("lo")
    if not la or not lo or not (22.5 <= la <= 26.5 and 51.5 <= lo <= 56.5): return None
    if lo >= 56.15: return "Fujairah"
    if lo < 54.9: return "Abu Dhabi"
    if la < 25.27 or lo < 55.37: return "Dubai"
    if la < 25.40: return "Sharjah"
    if la < 25.47: return "Ajman"
    if la < 25.65: return "Umm al-Quwain"
    return "Ras al-Khaimah"
rows = []
for p in P:
    if not p.get("r"): p = {**p, "r": emirate(p)}
    if p.get("r") not in UAE: continue
    f = os.path.join(ROOT, "data/p", f"{p['id']}.json")
    det = json.load(open(f)) if os.path.exists(f) else {}
    m = re.search(r"([\d.]+)", str(det.get("service_charge") or "").replace(",", ""))
    sc = float(m.group(1)) if m else None
    if sc is not None and not (1 <= sc <= 60): sc = None  # AED/sqft a year; anything else is a typing slip
    units = [[u.get("beds"), u.get("s1"), u.get("s2"), u.get("p1"), u.get("p2"), u.get("n")] for u in det.get("units", []) if u.get("p1")]
    psf = None
    if units:
        cheap = min(units, key=lambda u: u[3])
        if cheap[1]: psf = round(cheap[3] / cheap[1])
    c = cards.get(str(p["id"])) or [None, None]
    g = dld.get(str(p["id"]))
    rows.append({k: v for k, v in {
        "id": p["id"], "n": p["n"], "a": p.get("a"), "r": p["r"], "dv": p.get("dv"), "ss": p.get("ss"), "st": p.get("st"),
        "ho": c[0], "y": p.get("y"), "p1": p.get("p1"), "p2": p.get("p2"), "psf": psf, "sc": sc, "plan": c[1],
        "u": units or None, "d": g,
    }.items() if v not in (None, [], "")})
json.dump({"v": 1, "projects": rows}, open(os.path.join(ROOT, "data/market.json"), "w"), separators=(",", ":"), ensure_ascii=False)
print(len(rows), "projects;", sum(1 for r in rows if "sc" in r), "with a service charge;", sum(1 for r in rows if "d" in r), "with DLD facts")
