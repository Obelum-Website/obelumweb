#!/usr/bin/env python3
"""Obelum area-metrics job (runs on the ailona/Obelum VPS, Docker project `obelum-data`, 16 Dec 2026).

Collects Dubai Land Department open data straight from DLD's open-data gateway (free, no key):
  sales  -> POST https://gateway.dubailand.gov.ae/open-data/transactions   (group 1 = sales)
  rents  -> POST https://gateway.dubailand.gov.ae/open-data/rents          (Ejari contracts)
DLD only serves the CURRENT calendar year, so every day is archived on the VPS (volume /data/raw) and
kept forever: from 1 Jan 2027 the 2026 days come from the archive, which is what makes 1Y and
year-on-year figures possible.

Each night: (re)fetch any day that is missing, plus the last 10 days (DLD registers late), then build
/data/out/area-metrics.json for the obelum.ae map (Areas mode). Standard library only.
"""
import datetime as dt, gzip, json, os, statistics, sys, time, urllib.request

GW = "https://gateway.dubailand.gov.ae/open-data/"
H = {"Content-Type": "application/json", "Accept": "application/json", "User-Agent": "Mozilla/5.0 (Obelum area data)",
     "Origin": "https://dubailand.gov.ae", "Referer": "https://dubailand.gov.ae/"}
RAW = os.environ.get("RAW", "/data/raw")
OUT = os.environ.get("OUT", "/data/out")
TAKE = int(os.environ.get("TAKE", "1000"))
REFRESH_DAYS = 10
SQM_TO_SQFT = 10.7639
RENT_BODY = json.loads(os.environ.get("RENT_BODY", "{}"))   # extra/override params for the rents endpoint


def log(*a):
    print(dt.datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S"), *a, flush=True)


def post(kind, body, tries=4):
    for i in range(tries):
        try:
            r = urllib.request.urlopen(urllib.request.Request(GW + kind, json.dumps(body).encode(), H), timeout=180)
            j = json.loads(r.read())
            return (j.get("response") or {}).get("result") or []
        except Exception as e:
            log("retry", kind, body.get("P_FROM_DATE"), body.get("P_SKIP"), repr(e)[:160])
            time.sleep(5 * (i + 1))
    raise RuntimeError(f"{kind} failed for {body.get('P_FROM_DATE')}")


def us(d):
    return d.strftime("%m/%d/%Y")


def fetch_day(kind, day):
    """Every row DLD files under this date. Paged with P_TAKE/P_SKIP until TOTAL is reached."""
    rows, skip, total = [], 0, None
    while True:
        if kind == "transactions":
            body = {"P_FROM_DATE": us(day), "P_TO_DATE": us(day), "P_GROUP_ID": "1", "P_IS_OFFPLAN": "", "P_IS_FREE_HOLD": "",
                    "P_AREA_ID": "", "P_USAGE_ID": "", "P_PROP_TYPE_ID": "", "P_TAKE": str(TAKE), "P_SKIP": str(skip),
                    "P_SORT": "TRANSACTION_NUMBER_ASC"}
        else:
            # rents are filed by contract START date (P_DATE_TYPE 1); registration date (0) returns nothing per day
            body = {"P_DATE_TYPE": "1", "P_FROM_DATE": us(day), "P_TO_DATE": us(day), "P_VERSION": "", "P_AREA_ID": "",
                    "P_IS_FREE_HOLD": "", "P_PROP_TYPE_ID": "", "P_USAGE_ID": "", "P_TAKE": str(TAKE), "P_SKIP": str(skip), "P_SORT": ""}
            body.update(RENT_BODY)
        page = post(kind, body)
        if not page:
            break
        rows += page
        total = page[0].get("TOTAL", total)
        skip += len(page)
        if total is not None and skip >= int(total):
            break
        if len(page) < TAKE and total is None:
            break
    return rows


DROP = {"RN", "TOTAL", "TOTAL_PROPERTIES", "DEFAULT_SORT"}


def slim(r):
    """Everything DLD sends except the Arabic twins and paging fields (kept whole: the archive outlives DLD's own copy)."""
    return {k: v for k, v in r.items() if not k.endswith("_AR") and k not in DROP and v not in (None, "")}


def path(kind, day):
    return os.path.join(RAW, kind, f"{day.isoformat()}.json.gz")


def collect(kind, start, today):
    os.makedirs(os.path.join(RAW, kind), exist_ok=True)
    day, n_days, n_rows = start, 0, 0
    while day <= today:
        p = path(kind, day)
        if not os.path.exists(p) or (today - day).days < REFRESH_DAYS:
            try:
                rows = fetch_day(kind, day)
            except Exception as e:
                log("skip", kind, day, e); day += dt.timedelta(days=1); continue
            rows = [slim(r) for r in rows]
            tmp = p + ".tmp"
            with gzip.open(tmp, "wt") as f:
                json.dump(rows, f, separators=(",", ":"))
            os.replace(tmp, p)
            n_days += 1; n_rows += len(rows)
            if n_days % 20 == 0:
                log(kind, "fetched", n_days, "days so far, latest", day, len(rows), "rows")
        day += dt.timedelta(days=1)
    log(kind, "done:", n_days, "days fetched,", n_rows, "rows")


def load(kind, since):
    out = []
    d = os.path.join(RAW, kind)
    if not os.path.isdir(d):
        return out
    for f in sorted(os.listdir(d)):
        if f.endswith(".json.gz") and f[:10] >= since.isoformat():
            with gzip.open(os.path.join(d, f), "rt") as fh:
                for r in json.load(fh):
                    r["_day"] = f[:10]
                    out.append(r)
    return out


# ---------- placing sales on the map's community shapes ----------
# The map (obelum.ae/map, Areas mode) colours data/communities.json. DLD's area names differ from them, so each sale is
# placed by its project: matched by name to a Reelly project in data/projects.json, whose map position falls inside one
# community shape. Sales without a matched project (older ready buildings, villas) follow where the matched sales of
# their DLD area landed, then a name table, then a plain name match.
SITE = os.environ.get("SITE", "https://raw.githubusercontent.com/Obelum-Website/obelumweb/" + os.environ.get("BRANCH", "preview") + "/")
ALIAS = {
    "MARSA DUBAI": "Dubai Marina", "PALM DEIRA": "Dubai Islands", "BURJ KHALIFA": "Downtown Dubai", "SILICON OASIS": "Dubai Silicon Oasis",
    "JUMEIRAH LAKES TOWERS": "Jumeirah Lake Towers", "DUBAI HILLS": "Dubai Hills Estate", "SOBHA HEARTLAND": "Sobha Hartland",
    "INTERNATIONAL CITY PH 1": "International City", "INTERNATIONAL CITY PH 2 & 3": "International City", "MOTOR CITY": "Uptown Motorcity",
    "BUSINESS PARK": "Business Park Motor City", "DUBAI INVESTMENT PARK FIRST": "Dubai Investment Park", "DUBAI INVESTMENT PARK SECOND": "Dubai Investment Park",
    "SAMA AL JADAF": "Al Jaddaf", "AL JADAF": "Al Jaddaf", "JADDAF WATERFRONT": "Al Jaddaf", "DUBAI HEALTHCARE CITY - PHASE 1": "Dubai Healthcare City",
    "DUBAI HEALTHCARE CITY - PHASE 2": "Dubai Healthcare City", "TECOM SITE A": "Barsha Heights", "ZAABEEL FIRST": "Zabeel", "ZAABEEL SECOND": "Zabeel",
    "MBR DISTRICT 1": "District One", "ARABIAN RANCHES I": "Arabian Ranches", "ARABIAN RANCHES II": "Arabian Ranches 2", "ARABIAN RANCHES III": "Arabian Ranches 3",
    "NAD AL SHEBA GARDENS": "Nad Al Sheba", "NAD AL SHIBA FIRST": "Nad Al Sheba", "UM SUQAIM THIRD": "Umm Suqeim", "JUMEIRAH FIRST": "Jumeirah",
    "JUMEIRAH SECOND": "Jumeirah", "BLUEWATERS": "Bluewaters Island", "JUMEIRA BAY": "Jumeirah Bay Island", "PEARL JUMEIRA": "Pearl Jumeirah",
    "THE WORLD": "World Islands", "MINA RASHID": "Al Mina", "PALM JABAL ALI": "Palm Jebel Ali", "JUMEIRAH GOLF": "Jumeirah Golf Estates",
    "SUSTAINABLE CITY": "The Sustainable City", "MUHAISANAH FIRST": "Muhaisnah", "AL BARSHA FIRST": "Al Barsha", "ME'AISEM FIRST": "Al Meaisem",
    "WARSAN FIRST": "Al Warsan", "AL WARSAN THIRD": "Al Warsan", "WARSAN FOURTH": "Al Warsan", "AL MAMZER": "Al Mamzar", "REGA AL BUTEEN": "Rigga Al Buteen",
    "AL BADA": "Al Badaa", "TRADE CENTER FIRST": "Trade Center", "TRADE CENTER SECOND": "Trade Center", "DUBAI SOUTH": "Dubai South Residential District",
    "MADINAT AL MATAAR": "Madinat Al Mataar (DWC Airport)", "AL YELAYISS 2": "Al Yalayis 2", "LIWAN 2": "Liwan", "SAIH SHUAIB 2": "Saih Shuaib 1",
    "DUBAI LAND RESIDENCE COMPLEX": "Dubailand Residence Complex", "DUBAI PRODUCTION CITY": "Dubai Production City (IMPZ)", "DUBAI SCIENCE PARK": "Dubai Science Park (Dubiotech)",
    "AL KHEERAN": "Ras Al Khor", "RAS AL KHOR INDUSTRIAL FIRST": "Ras Al Khor Industrial", "AL QUSAIS INDUSTRIAL FOURTH": "Al Qusais Industrial",
    "MEYDAN AVENUE": "Meydan City", "AL WARQA FIRST": "Al Warqa", "AL NAHDA SECOND": "Al Nahda",
    "UM SUQAIM FIRST": "Umm Suqeim", "UM SUQAIM SECOND": "Umm Suqeim",
    # 18 Dec 2026, from the job's "unplaced areas" log: DLD spellings and old area names of shapes the map has
    "AL YELAYISS 2": "Al Yalayis 2", "AL YELAYISS 4": "Al Yalayis 4", "AL YELAYISS 5": "Al Yalayis 5",
    "AL HEBIAH FIRST": "Uptown Motorcity", "EMIRATE LIVING": "The Springs", "JABEL ALI HILLS": "Jebel Ali Hills",
    "UM AL SHEIF": "Umm Al Sheif", "AL GOZE FIRST": "Al Quoz", "AL GOZE SECOND": "Al Quoz", "AL GOZE THIRD": "Al Quoz", "AL GOZE FOURTH": "Al Quoz",
    "AL GOZE INDUSTRIAL FIRST": "Al Quoz Industrial", "AL GOZE INDUSTRIAL SECOND": "Al Quoz Industrial", "AL GOZE INDUSTRIAL THIRD": "Al Quoz Industrial",
    "AL GOZE INDUSTRIAL FOURTH": "Al Quoz Industrial", "AL BARSHA SECOND": "Al Barsha", "AL BARSHA THIRD": "Al Barsha",
    "AL BARSHA SOUTH FIRST": "Al Barsha South", "AL BARSHA SOUTH SECOND": "Al Barsha South", "AL BARSHA SOUTH THIRD": "Al Barsha South",
    "AL BARSHA SOUTH FIFTH": "Al Barsha South", "NAD AL SHIBA THIRD": "Nad Al Sheba", "NAD AL SHIBA SECOND": "Nad Al Sheba", "NAD AL SHIBA FOURTH": "Nad Al Sheba",
    "AL MARARR": "Al Murar", "AL SUQ AL KABEER": "Al Souq Al Kabeer", "AL KHAWANEEJ FIRST": "Al Khawaneej", "AL KHAWANEEJ SECOND": "Al Khawaneej",
    "AL TWAR FIRST": "Al Twar", "AL TWAR SECOND": "Al Twar", "AL TWAR THIRD": "Al Twar", "AL TWAR FOURTH": "Al Twar",
    "AL MIZHAR FIRST": "Al Mizhar", "AL MIZHAR SECOND": "Al Mizhar", "AL WARQA SECOND": "Al Warqa", "AL WARQA THIRD": "Al Warqa", "AL WARQA FOURTH": "Al Warqa",
    "AL SAFA FIRST": "Al Safa", "AL SAFA SECOND": "Al Safa", "MBR DISTRICT 11": "District Eleven", "THE FIELD": "District Eleven",
}
# Words DLD adds to an area name that the map's shape name doesn't have ("AL WARQA THIRD" is the shape "Al Warqa")
ORDINAL = {"first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "1", "2", "3", "4", "5", "6", "7", "8", "9"}
ROMAN = {"ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6", "i": "1"}


def nkey(s):
    s = (s or "").lower().replace("&", " and ")
    s = "".join(c if c.isalnum() else " " for c in s)
    w = [ROMAN.get(t, t) for t in s.split()]
    w = [t[:-1] if len(t) > 4 and t.endswith("s") else t for t in w if t not in ("the", "a", "at", "of", "in")]
    return " ".join(w)


def fetch_json(rel):
    return json.loads(urllib.request.urlopen(SITE + rel, timeout=120).read())


def geo():
    comms = [f for f in fetch_json("data/communities.json")["features"] if (f["properties"].get("r") or "Dubai") == "Dubai"]
    shapes = []
    for f in comms:
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for pp in polys:
            r = pp[0]
            xs, ys = [p[0] for p in r], [p[1] for p in r]
            shapes.append((f["properties"]["n"], r, min(xs), max(xs), min(ys), max(ys)))
    names = {f["properties"]["n"] for f in comms}
    def where(lo, la):
        for n, r, x0, x1, y0, y1 in shapes:
            if x0 <= lo <= x1 and y0 <= la <= y1:
                c, j = False, len(r) - 1
                for i in range(len(r)):
                    xi, yi, xj, yj = r[i][0], r[i][1], r[j][0], r[j][1]
                    if (yi > la) != (yj > la) and lo < (xj - xi) * (la - yi) / (yj - yi) + xi:
                        c = not c
                    j = i
                if c:
                    return n
        return None
    proj = {}
    for p in fetch_json("data/projects.json")["projects"]:
        if p.get("la") and p.get("lo") and (p.get("r") or "Dubai") == "Dubai":
            n = where(p["lo"], p["la"])
            if n:
                for k in {nkey(p["n"]), nkey(p["n"].split(" by ")[0])}:
                    proj.setdefault(k, n)
    byname = {nkey(n): n for n in names}
    for n in list(names):
        bare = n.split(" (")[0]
        byname.setdefault(nkey(bare), n)
    return proj, byname, names


def shape_by_project(byname):
    """A project whose DLD name starts with a shape's name goes to that shape: "THE SPRINGS 5" -> The Springs,
    "MEADOWS 4" -> The Meadows, "JUMEIRAH PARK" -> Jumeirah Park (18 Dec 2026). The longest matching shape name wins.
    Shape names of one word that start other shape names ("Jumeirah") are too vague and are left out."""
    keys = sorted(byname, key=lambda k: -len(k))
    firsts = {}
    for k in keys:
        firsts[k.split()[0]] = firsts.get(k.split()[0], 0) + 1
    usable = [k for k in keys if len(k) >= 4 and not (len(k.split()) == 1 and firsts.get(k, 0) > 1)]
    cache = {}

    def find(name):
        k = nkey(name)
        if not k:
            return None
        if k not in cache:
            cache[k] = next((byname[s] for s in usable if k == s or k.startswith(s + " ")), None)
        return cache[k]
    return find


def area_shape(a, names, byname, strip=False):
    """The shape a DLD area name points at directly: an alias or the same name; with strip, also the same name without
    DLD's "First" / "2"... (tried after the area's majority shape, as "AL THANYAH FIFTH" is mostly JLT, not "Al Thanyah")."""
    if ALIAS.get(a) in names:
        return ALIAS[a]
    k = nkey(a)
    if k in byname:
        return byname[k]
    w = k.split() if strip else []
    while w and w[-1] in ORDINAL:
        w = w[:-1]
        if " ".join(w) in byname:
            return byname[" ".join(w)]
    return None


def place(sales):
    """Adds r["_poly"] (community shape name) to every sale it can place. Returns stats."""
    try:
        proj, byname, names = geo()
    except Exception as e:
        log("geo data unavailable:", repr(e)[:200]); return {}
    votes = {}
    hit = 0
    for r in sales:
        n = proj.get(nkey(r.get("PROJECT_EN"))) or proj.get(nkey(r.get("MASTER_PROJECT_EN")))
        if n:
            r["_poly"] = n; hit += 1
            v = votes.setdefault(area_key(r) or "", {}); v[n] = v.get(n, 0) + 1
    area_to = {}
    for a, v in votes.items():
        tot = sum(v.values())
        n, c = max(v.items(), key=lambda kv: kv[1])
        if c >= 5 and c / tot >= 0.4:
            area_to[a] = n
    # A project name can also exist somewhere else ("Marina Heights", "Elite Residence"...): when a DLD area clearly sits
    # in one shape (70%+ of its matched sales), a sale whose project points elsewhere follows its area instead.
    moved = 0
    for r in sales:
        a = area_key(r) or ""
        v = votes.get(a)
        if "_poly" in r and v and a in area_to and r["_poly"] != area_to[a] and v[area_to[a]] / sum(v.values()) >= 0.7:
            r["_poly"] = area_to[a]; moved += 1
    log("moved", moved, "sales whose project name pointed outside their DLD area")
    # Sales not placed by project position (18 Dec 2026 order): the project's own name naming a shape, then a DLD area
    # name that names a shape, then the shape most of that area's placed sales landed in.
    by_name = shape_by_project(byname)
    unplaced, unproj, named = {}, {}, 0
    for r in sales:
        if "_poly" in r:
            continue
        a = area_key(r) or ""
        n = by_name(r.get("PROJECT_EN")) or by_name(r.get("MASTER_PROJECT_EN"))
        if n:
            named += 1
        n = n or area_shape(a, names, byname) or area_to.get(a) or area_shape(a, names, byname, True)
        if n:
            r["_poly"] = n
        else:
            unplaced[a] = unplaced.get(a, 0) + 1
            pj = (r.get("MASTER_PROJECT_EN") or r.get("PROJECT_EN") or "?").strip()
            unproj.setdefault(a, {}); unproj[a][pj] = unproj[a].get(pj, 0) + 1
    placed = sum(1 for r in sales if "_poly" in r)
    log(f"placed {placed}/{len(sales)} sales on the map ({hit} by project position, {named} by project name); unplaced areas:",
        json.dumps(sorted(unplaced.items(), key=lambda kv: -kv[1])[:25]))
    # what the unplaced sales are, so missing shapes can be added to data/communities.json
    for a, _ in sorted(unplaced.items(), key=lambda kv: -kv[1])[:10]:
        log("UNPLACED", a, json.dumps(sorted(unproj[a].items(), key=lambda kv: -kv[1])[:8], ensure_ascii=False))
    return {"placed": placed, "by_project": hit, "by_name": named, "total": len(sales), "area_to": area_to, "unplaced": dict(sorted(unplaced.items(), key=lambda kv: -kv[1])[:40])}


# ---------- metrics ----------
def ptype(r):
    """apt | villa | None. Homes only (18 Dec 2026 review): offices, shops, hotel rooms, warehouses, land and whole
    buildings are left out even when DLD files them as a "Unit" with no usage, which had let offices and shops into
    the apartment figures (price/sqft, sales value)."""
    sub = (r.get("PROP_SB_TYPE_EN") or r.get("PROP_SUB_TYPE_EN") or "").lower()
    typ = (r.get("PROP_TYPE_EN") or "").lower()
    use = (r.get("USAGE_EN") or "").lower()
    if use and "resid" not in use:
        return None
    if any(k in sub for k in NON_HOME):
        return None
    if "villa" in sub or "townhouse" in sub or (not sub and "villa" in typ):
        return "villa"
    if "flat" in sub or "apartment" in sub:
        return "apt"
    if not sub and "resid" in use and ("flat" in typ or "unit" in typ):
        return "apt"
    return None


NON_HOME = ("office", "shop", "retail", "hotel room", "hotel rooms", "warehouse", "show room", "showroom", "clinic",
            "labour", "labor", "land", "building", "restaurant", "workshop", "store", "gym", "school", "hospital",
            "factory", "industrial", "commercial", "sports", "parking", "plot")


def area_key(r):
    return (r.get("AREA_EN") or "").strip().upper() or None


def med(v):
    return round(statistics.median(v)) if v else None


def build(today):
    since = today - dt.timedelta(days=730)
    sales = load("transactions", since)
    rents = load("rents", today - dt.timedelta(days=365))
    stats = place(sales)
    area_to = stats.get("area_to", {})
    try:
        _, byname, names = geo()
    except Exception:
        byname, names = {}, set()
    by_name = shape_by_project(byname) if byname else (lambda x: None)
    for r in rents:                                # rents: by project name if it names a shape, else by area as the sales landed
        a = area_key(r) or ""
        n = by_name(r.get("PROJECT_EN")) or by_name(r.get("MASTER_PROJECT_EN")) or area_shape(a, names, byname) or area_to.get(a) or area_shape(a, names, byname, True)
        if n:
            r["_poly"] = n
    log("building from", len(sales), "sales and", len(rents), "rent contracts")
    W = {"3m": 91, "6m": 182, "1y": 365}
    areas = {}
    names = {}

    def slot(a, t):
        return areas.setdefault(a, {}).setdefault(t, {"s": [], "r": []})

    for r in sales:
        a, t = r.get("_poly"), ptype(r)
        if not a or not t:
            continue
        sqm = r.get("PROCEDURE_AREA") or r.get("ACTUAL_AREA")
        val = r.get("TRANS_VALUE")
        if not sqm or not val or sqm < 15 or val < 100000:
            continue
        psf = val / (sqm * SQM_TO_SQFT)
        if not (400 <= psf <= 40000):           # homes under AED 400/sqft are filing errors (18 Dec 2026 review)
            continue
        age = (today - dt.date.fromisoformat(r["_day"])).days
        row = (age, psf, val, 1 if r.get("IS_OFFPLAN") else 0)
        slot(a, t)["s"].append(row); slot(a, "all")["s"].append(row)
        names.setdefault(a, {}).setdefault(area_key(r) or "", 0)
        names[a][area_key(r) or ""] += 1
    for r in rents:
        a, t = r.get("_poly"), ptype(r)
        amt, sqm = r.get("ANNUAL_AMOUNT") or r.get("CONTRACT_AMOUNT"), r.get("ACTUAL_AREA")
        if not a or not t or not amt or not sqm or sqm < 15:
            continue
        rpsf = amt / (sqm * SQM_TO_SQFT)
        if not (5 <= rpsf <= 2000):
            continue
        slot(a, t)["r"].append(rpsf); slot(a, "all")["r"].append(rpsf)

    out = {}
    for a, types in areas.items():
        o = {}
        for t, d in types.items():
            s = d["s"]
            if not s:
                continue
            m = {}
            for w, days in W.items():
                cur = [x for x in s if x[0] < days]
                prev = [x for x in s if days <= x[0] < 2 * days]
                if not cur:
                    continue
                psf = med([x[1] for x in cur])
                ppsf = med([x[1] for x in prev]) if len(prev) >= 5 else None
                m[w] = {k: v for k, v in {
                    "psf": psf, "n": len(cur), "vol": round(sum(x[2] for x in cur)),
                    "off": round(100 * sum(x[3] for x in cur) / len(cur)),
                    "chg": round(100 * (psf / ppsf - 1), 1) if ppsf and len(cur) >= 5 else None,
                }.items() if v is not None}
            # Rental yield (18 Dec 2026 review): only from 20+ rent contracts and 20+ sales, and only when it lands in a
            # believable 1.5-15% (Al Warsan showed 59.6% from a few mismatched rents and land-like sales). One yearly
            # figure: Ejari rents and sale prices of the past 12 months, the same in every period.
            rp = med(d["r"]) if len(d["r"]) >= 20 else None
            y1 = m.get("1y", {})
            if rp and y1.get("psf") and y1.get("n", 0) >= 20:
                yv = round(100 * rp / y1["psf"], 1)
                if 1.5 <= yv <= 15:
                    for w in m:
                        m[w]["yld"] = yv
            # Capital appreciation over the past 12 months while the archive holds only one year: the latest three
            # months against the first three months of the 12 (both from 30+ sales); dropped beyond +-60%.
            # Off-plan and ready sales are compared each on their own and weighted by sales, so a wave of new launches
            # (priced above the resales around them) does not read as prices rising.
            if "1y" in m and m["1y"].get("chg") is None:
                parts = []
                for g in (0, 1):
                    late = [x[1] for x in s if x[0] < 91 and x[3] == g]
                    early = [x[1] for x in s if 274 <= x[0] < 365 and x[3] == g]
                    if len(late) >= 30 and len(early) >= 30:
                        parts.append((100 * (statistics.median(late) / statistics.median(early) - 1), len(late) + len(early)))
                if parts:
                    c = round(sum(c * n for c, n in parts) / sum(n for _, n in parts), 1)
                    if abs(c) <= 60:
                        m["1y"]["chg"] = c
                        m["1y"]["c12"] = 1
            # monthly median price/sqft, oldest first, for the panel chart
            months = {}
            for x in s:
                key = (today - dt.timedelta(days=x[0])).strftime("%Y-%m")
                months.setdefault(key, []).append(x[1])
            o[t] = {"m": m, "rent_psf": rp, "hist": [[k, med(v), len(v)] for k, v in sorted(months.items())]}
        # "All homes" appreciation from apartments and villas each on their own, weighted by their sales, so a shift
        # in the mix of what sold (more villas late in the year) does not read as a price change
        al = o.get("all", {}).get("m", {}).get("1y")
        if al and al.get("c12"):
            parts = [(o[t]["m"]["1y"]["chg"], o[t]["m"]["1y"]["n"]) for t in ("apt", "villa") if o.get(t, {}).get("m", {}).get("1y", {}).get("c12")]
            if parts:
                al["chg"] = round(sum(c * n for c, n in parts) / sum(n for _, n in parts), 1)
        top = sorted(names.get(a, {}).items(), key=lambda kv: -kv[1])
        out[a] = {"t": o, "mp": [k for k, _ in top if k][:5]}

    # latest 12 sales per area for the panel
    recent = {}
    for r in sorted(sales, key=lambda r: r.get("INSTANCE_DATE") or "", reverse=True):
        a = r.get("_poly")
        if not a or a not in out or len(recent.setdefault(a, [])) >= 12 or not ptype(r):
            continue
        sqm = r.get("PROCEDURE_AREA") or r.get("ACTUAL_AREA") or 0
        recent[a].append({k: v for k, v in {
            "d": (r.get("INSTANCE_DATE") or "")[:10], "p": r.get("PROJECT_EN"), "t": r.get("PROP_SB_TYPE_EN"), "b": r.get("ROOMS_EN"),
            "sqft": round(sqm * SQM_TO_SQFT) if sqm else None, "v": r.get("TRANS_VALUE"), "o": 1 if r.get("IS_OFFPLAN") else 0,
        }.items() if v not in (None, "")})
    for a, rows in recent.items():
        out[a]["recent"] = rows

    first = min((r["_day"] for r in sales), default=None)
    doc = {"source": "Dubai Land Department open data (sales and Ejari rents), compiled by Obelum",
           "updated": dt.datetime.now(dt.timezone(dt.timedelta(hours=4))).isoformat(timespec="minutes"),
           "from": first, "to": today.isoformat(), "windows": list(W), "keyed_by": "community shape name (data/communities.json)",
           "placed": {k: v for k, v in stats.items() if k != "area_to"}, "areas": out}
    os.makedirs(OUT, exist_ok=True)
    tmp = os.path.join(OUT, "area-metrics.json.tmp")
    with open(tmp, "w") as f:
        json.dump(doc, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, os.path.join(OUT, "area-metrics.json"))
    # names list, to keep the map's area matching up to date
    with open(os.path.join(OUT, "area-names.json"), "w") as f:
        json.dump(sorted(([a, sum(len(d["s"]) for t, d in v.items() if t == "all"), out[a]["mp"]] for a, v in areas.items()), key=lambda x: -x[1]), f, ensure_ascii=False)
    log("wrote area-metrics.json:", len(out), "areas")
    if os.environ.get("LOG_NAMES", "1") == "1":       # area names, for matching them to the map's community shapes
        rows = sorted(((a, sum(len(d["s"]) for t, d in v.items() if t == "all")) for a, v in areas.items()), key=lambda x: -x[1])
        for i in range(0, len(rows), 40):
            log("SHAPES", json.dumps([[a, n, out[a]["mp"][:3]] for a, n in rows[i:i + 40]], ensure_ascii=False))


# ---------- the latest DLD sales for the site's "DLD transactions" lists (18 Dec 2026) ----------
# NICO'S RULE (given six times, do not change): the list is refreshed ONLY when someone (new or returning visitor)
# opens the Market Data page AND the last refresh is 8 hours old or more. No visit = no refresh, however old the list.
# No timers, no hourly or nightly refresh of this list.
# How: the Market Data page calls data.obelum.ae/visit (nginx logs it to /flags/visit.log); this job looks at that log
# once a minute and, when a visit came 8+ hours after the last refresh, reads today's sales (and the days before, until
# there are 50) from DLD's open-data gateway, newest first, into /data/out/dld-latest.json. Developer names: our
# project list, then the DLD project register, the "by X" in a project name, then single-developer communities.
MASTER_DEV = [("burj khalifa", "Emaar"), ("downtown", "Emaar"), ("dubai hills", "Emaar"), ("arabian ranches", "Emaar"), ("emaar", "Emaar"),
              ("dubai creek harbour", "Emaar"), ("the greens", "Emaar"), ("the views", "Emaar"), ("the springs", "Emaar"),
              ("the meadows", "Emaar"), ("the lakes", "Emaar"), ("the valley", "Emaar"), ("the oasis", "Emaar"), ("grand polo", "Emaar"),
              ("sobha", "Sobha"), ("damac", "Damac"), ("tilal al ghaf", "Majid Al Futtaim"), ("international city", "Nakheel"),
              ("discovery gardens", "Nakheel"), ("jumeirah islands", "Nakheel"), ("jumeirah park", "Nakheel"), ("royal atlantis", "Kerzner"),
              ("town square", "Nshama"), ("mudon", "Dubai Properties"), ("serena", "Dubai Properties"), ("villanova", "Dubai Properties"),
              ("remraam", "Dubai Properties"), ("nad al sheba gardens", "Meraas"), ("azizi", "Azizi"), ("binghatti", "Binghatti"),
              ("danube", "Danube"), ("wasl gate", "Wasl"), ("hillside residences", "Wasl"), ("samana", "Samana"), ("ellington", "Ellington"), ("imtiaz", "Imtiaz"), ("nakheel", "Nakheel")]


def _norm(s):
    return "".join(ch for ch in (s or "").lower() if ch.isalnum())


def _title(s):
    s = (s or "").strip()
    return s.title() if s and s == s.upper() else s


def dev_names():
    devs = {}
    try:
        for p in json.loads(urllib.request.urlopen(SITE + "data/projects.json", timeout=60).read())["projects"]:
            if p.get("dv"):
                devs.setdefault(_norm(p["n"]), p["dv"])
    except Exception as e:
        log("latest: project list", repr(e)[:120])
    try:
        for r in json.loads(urllib.request.urlopen(SITE + "data/dld-projects.json", timeout=60).read())["rows"]:
            d = (r.get("DEVELOPER_EN") or "")
            d = " ".join(w for w in d.replace(".", " ").split() if w.upper() not in {"L", "C", "LLC", "PJSC", "P", "J", "S", "FZE", "(P", "C)"})
            if d:
                devs.setdefault(_norm(r.get("PROJECT_EN")), _title(d.title()))
    except Exception as e:
        log("latest: DLD register", repr(e)[:120])
    return devs


def latest_row(r, devs):
    proj = _title(r.get("PROJECT_EN") or "")
    sqm = r.get("ACTUAL_AREA") or r.get("PROCEDURE_AREA") or 0
    rooms = (r.get("ROOMS_EN") or "").replace(" B/R", " bed")
    row = {"n": r.get("TRANSACTION_NUMBER") or "", "d": (r.get("INSTANCE_DATE") or "").replace(" ", "T")[:16],
           "a": _title(r.get("AREA_EN") or ""), "p": proj, "t": r.get("PROP_SB_TYPE_EN") or r.get("PROP_TYPE_EN") or "",
           "b": "" if rooms in ("NA", "") else rooms, "m": sqm, "v": int(round(r.get("TRANS_VALUE") or 0)), "o": 1 if r.get("IS_OFFPLAN") else 0}
    dv = devs.get(_norm(proj)) or devs.get(_norm(r.get("MASTER_PROJECT_EN")))
    if not dv and " by " in proj.lower():            # "Tria By Deyaar", "Oceanz 1 By Danube"
        dv = proj[proj.lower().rindex(" by ") + 4:].strip() or None
    if not dv:
        hay = " ".join([proj, r.get("MASTER_PROJECT_EN") or "", r.get("AREA_EN") or ""]).lower()
        dv = next((d for k, d in MASTER_DEV if k in hay), None)
    if dv:
        row["dv"] = dv
    return row


def latest(today, devs=None):
    devs = devs if devs is not None else dev_names()
    rows = []
    for back in range(0, 5):
        day = today - dt.timedelta(days=back)
        try:
            rows += fetch_day("transactions", day)
        except Exception as e:
            log("latest: skip", day, repr(e)[:120])
        if len(rows) >= 50:
            break
    rows = [r for r in rows if (r.get("TRANS_VALUE") or 0) > 0 and r.get("INSTANCE_DATE")]
    rows.sort(key=lambda r: r["INSTANCE_DATE"], reverse=True)
    if not rows:
        log("latest: no sales from DLD"); return
    try:
        sales30 = json.loads(urllib.request.urlopen(SITE + "data/dld-latest.json", timeout=60).read()).get("sales30")
    except Exception:
        sales30 = None
    doc = {"source": "Dubai Land Department open data (sales)", "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "rows": [latest_row(r, devs) for r in rows[:50]]}
    if sales30:
        doc["sales30"] = sales30
    os.makedirs(OUT, exist_ok=True)
    tmp = os.path.join(OUT, "dld-latest.json.tmp")
    with open(tmp, "w") as f:
        json.dump(doc, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, os.path.join(OUT, "dld-latest.json"))
    log("latest: wrote", len(doc["rows"]), "sales, newest", doc["rows"][0]["d"])


def run_once():
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=4))).date()
    start = dt.date(today.year, 1, 1)
    collect("transactions", start, today)
    build(today)                                   # sales figures go live first; rents take hours on the first run
    if os.environ.get("RENTS", "1") == "1":
        collect("rents", start, today)
        build(today)


VISITS = os.environ.get("VISITS", "/flags/visit.log")
EIGHT_HOURS = 8 * 3600


def refresh_on_visits_until_night():
    """NICO'S RULE: refresh the DLD sales list only on a Market Data visit that comes 8+ hours after the last refresh.
    Checked once a minute until 02:50 Dubai time, then return (the container's loop sleeps to 03:00 for the build)."""
    devs, devs_at = None, 0
    out = os.path.join(OUT, "dld-latest.json")
    while True:
        now = dt.datetime.now(dt.timezone(dt.timedelta(hours=4)))
        if now.hour == 2 and now.minute >= 50:
            return
        try:
            last = os.path.getmtime(out) if os.path.exists(out) else 0
            visit = os.path.getmtime(VISITS) if os.path.exists(VISITS) else 0
            tried = os.path.join(OUT, "dld-latest.tried")
            recent_try = os.path.exists(tried) and time.time() - os.path.getmtime(tried) < 900
            if visit and visit >= last + EIGHT_HOURS and not recent_try:   # a visit, and the list was 8+ hours old then
                open(tried, "w").close()                    # a failed try waits 15 minutes before the next
                if devs is None or time.time() - devs_at > 86400:
                    devs, devs_at = dev_names(), time.time()
                log("latest: Market Data visit, list", round((visit - last) / 3600, 1), "h old -> refresh")
                latest(now.date(), devs)
                if os.path.exists(out) and os.path.getmtime(out) <= last:
                    os.utime(out, None)                     # DLD had nothing new: still counts as this visit's refresh
        except Exception as e:
            log("latest failed:", repr(e)[:160])
        time.sleep(60)


if __name__ == "__main__":
    if "--latest" in sys.argv:
        latest(dt.datetime.now(dt.timezone(dt.timedelta(hours=4))).date()); sys.exit()
    if "--once" in sys.argv:
        run_once()                                    # nightly area figures (not the sales list: that waits for a visit)
        refresh_on_visits_until_night()
        sys.exit()
    while True:                                    # nightly at 03:00 Dubai time, and once at start
        try:
            run_once()
        except Exception as e:
            log("run failed:", repr(e))
        now = dt.datetime.now(dt.timezone(dt.timedelta(hours=4)))
        nxt = (now + dt.timedelta(days=1)).replace(hour=3, minute=0, second=0, microsecond=0)
        if now.hour < 3:
            nxt = now.replace(hour=3, minute=0, second=0, microsecond=0)
        log("next run", nxt.isoformat())
        time.sleep(max(60, (nxt - now).total_seconds()))
