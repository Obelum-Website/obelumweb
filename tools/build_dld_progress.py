#!/usr/bin/env python3
"""Construction progress from the DLD project register (18 Dec 2026).

Reads data/dld-projects.json (Dubai Land Department open data, active projects: project number, % completed,
inspection date, escrow, units) and matches each register project to our Dubai projects (data/projects.json) by
name. A match is taken when the names are the same once spaces, punctuation and filler words are dropped and only
one register project has that name; when several do, or when one name only contains the other, the developer must
match too. Matches are written into data/dld.json (kept as before for projects it already had, unless the register
has a newer inspection), then run tools/build_market.py to refresh data/market.json.
"""
import json, os, re, collections

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
J = lambda p: json.load(open(os.path.join(ROOT, p)))
FILL = r"\b(by|the|residences?|residence|tower|towers|phase|at|in|apartments?|villas?|by|and|&)\b"


def nk(s):
    s = (s or "").lower().replace("&", " and ")
    s = re.sub(FILL, " ", s)
    return re.sub(r"[^a-z0-9]+", "", s)


def toks(s):
    s = (s or "").lower().replace("&", " and ")
    return {w for w in re.findall(r"[a-z0-9]+", s) if w not in {"by", "the", "at", "in", "and", "residences", "residence", "l", "c", "llc"}}


def devk(s):
    w = re.sub(r"[^a-z ]+", " ", (s or "").lower()).split()
    w = [x for x in w if x not in {"the", "real", "estate", "development", "developments", "properties", "property", "llc", "l", "c", "co", "group", "developers", "investment"}]
    return w[0] if w else ""


def main():
    reg = [r for r in J("data/dld-projects.json")["rows"] if r.get("PERCENT_COMPLETED") is not None and 0 <= r["PERCENT_COMPLETED"] <= 100]
    by = collections.defaultdict(list)
    for r in reg:
        by[nk(r["PROJECT_EN"])].append(r)
    projects = [p for p in J("data/projects.json")["projects"] if p.get("r") == "Dubai"]
    dld = J("data/dld.json")
    added = updated = 0
    claims, found = collections.defaultdict(list), {}
    for p in projects:
        k, dv = nk(p["n"]), devk(p.get("dv"))
        if len(k) < 4:
            continue
        c = by.get(k, [])
        devok = lambda r: dv and (dv in (r.get("DEVELOPER_EN") or "").lower() or dv in (r.get("PROJECT_EN") or "").lower())
        if len(c) > 1:
            c = [r for r in c if devok(r)]
        if not c:   # word by word: one name's words all in the other, the rest only the developer's name or "hotel"/"dubai"
            mine = toks(p["n"])
            def fits(r):
                theirs, extra_ok = toks(r["PROJECT_EN"]), toks(p.get("dv")) | toks(r.get("DEVELOPER_EN")) | {"hotel", "hotels", "dubai"}
                a, b = (mine, theirs) if len(mine) <= len(theirs) else (theirs, mine)
                return len(a) >= 2 and a <= b and (b - a) <= extra_ok
            c = [r for r in reg if devok(r) and fits(r)]
        if len(c) != 1:
            continue
        r = c[0]
        claims[r["PROJECT_NUMBER"]].append(p["id"])
        g = {k2: v for k2, v in {
            "no": str(r["PROJECT_NUMBER"]), "pct": round(r["PERCENT_COMPLETED"], 2), "asof": (r.get("INSPECTION_DATE") or "")[:10] or None,
            "escrow": None, "units": r.get("CNT_TOTAL") or None, "reg": (r.get("ADOPTION_DATE") or "")[:10] or None,
            "start": (r.get("START_DATE") or "")[:10] or None, "exp": (r.get("END_DATE") or "")[:10] or None,
            "dev": (r.get("DEVELOPER_EN") or "").title() or None, "by": "DLD",
        }.items() if v is not None}
        found[p["id"]] = g
    for no, ids in claims.items():   # one register project claimed by several of ours (Lincoln Star Residence 2, 4, 5): none of them
        if len(ids) > 1:
            for i in ids: found.pop(i, None)
    for pid, g in found.items():
        old = dld.get(str(pid))
        if old is None:
            dld[str(pid)] = g; added += 1
        elif (g.get("asof") or "") > (old.get("asof") or ""):
            dld[str(pid)] = {**old, **g}; updated += 1
    json.dump(dld, open(os.path.join(ROOT, "data/dld.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    print(len(reg), "register projects;", added, "added,", updated, "updated;", len(dld), "projects with DLD progress")


if __name__ == "__main__":
    main()
