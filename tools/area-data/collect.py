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


# ---------- metrics ----------
def ptype(r):
    """apt | villa | None (land, buildings, commercial are left out of the area metrics)."""
    sub = (r.get("PROP_SB_TYPE_EN") or r.get("PROP_SUB_TYPE_EN") or "").lower()
    typ = (r.get("PROP_TYPE_EN") or "").lower()
    use = (r.get("USAGE_EN") or "").lower()
    if use and "resid" not in use:
        return None
    if "villa" in sub or "villa" in typ or "townhouse" in sub:
        return "villa"
    if "flat" in sub or "apartment" in sub or "flat" in typ or "unit" in typ or "hotel apartment" in sub:
        return "apt"
    return None


def area_key(r):
    return (r.get("AREA_EN") or "").strip().upper() or None


def med(v):
    return round(statistics.median(v)) if v else None


def build(today):
    since = today - dt.timedelta(days=730)
    sales = load("transactions", since)
    rents = load("rents", today - dt.timedelta(days=365))
    log("building from", len(sales), "sales and", len(rents), "rent contracts")
    W = {"3m": 91, "6m": 182, "1y": 365}
    areas = {}
    names = {}

    def slot(a, t):
        return areas.setdefault(a, {}).setdefault(t, {"s": [], "r": []})

    for r in sales:
        a, t = area_key(r), ptype(r)
        if not a or not t:
            continue
        sqm = r.get("PROCEDURE_AREA") or r.get("ACTUAL_AREA")
        val = r.get("TRANS_VALUE")
        if not sqm or not val or sqm < 15 or val < 100000:
            continue
        psf = val / (sqm * SQM_TO_SQFT)
        if not (150 <= psf <= 40000):
            continue
        age = (today - dt.date.fromisoformat(r["_day"])).days
        row = (age, psf, val, 1 if r.get("IS_OFFPLAN") else 0)
        slot(a, t)["s"].append(row); slot(a, "all")["s"].append(row)
        names.setdefault(a, {}).setdefault(r.get("MASTER_PROJECT_EN") or "", 0)
        names[a][r.get("MASTER_PROJECT_EN") or ""] += 1
    for r in rents:
        a, t = area_key(r), ptype(r)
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
            rp = med(d["r"]) if len(d["r"]) >= 5 else None
            y = m.get("1y", {}).get("psf")
            if rp and y:
                for w in m:
                    m[w]["yld"] = round(100 * rp / y, 1)
            # monthly median price/sqft, oldest first, for the panel chart
            months = {}
            for x in s:
                key = (today - dt.timedelta(days=x[0])).strftime("%Y-%m")
                months.setdefault(key, []).append(x[1])
            o[t] = {"m": m, "rent_psf": rp, "hist": [[k, med(v), len(v)] for k, v in sorted(months.items())]}
        top = sorted(names.get(a, {}).items(), key=lambda kv: -kv[1])
        out[a] = {"t": o, "mp": [k for k, _ in top if k][:5]}

    # latest 12 sales per area for the panel
    recent = {}
    for r in sorted(sales, key=lambda r: r.get("INSTANCE_DATE") or "", reverse=True):
        a = area_key(r)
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
           "from": first, "to": today.isoformat(), "windows": list(W), "areas": out}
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
            log("NAMES", json.dumps([[a, n, out[a]["mp"][:3]] for a, n in rows[i:i + 40]], ensure_ascii=False))


def run_once():
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=4))).date()
    start = dt.date(today.year, 1, 1)
    collect("transactions", start, today)
    build(today)                                   # sales figures go live first; rents take hours on the first run
    if os.environ.get("RENTS", "1") == "1":
        collect("rents", start, today)
        build(today)


if __name__ == "__main__":
    if "--once" in sys.argv:
        run_once(); sys.exit()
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
