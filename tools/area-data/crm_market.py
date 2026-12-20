"""Brkeroo CRM market data, built on the obelum-data job from its own DLD archive (21 Dec 2026).

The CRM's Market Data page reads data/market/*.json: every 2026 sale (DLD transactions) and Ejari rent contract, by
community > sub-community > building. Until now those files came from a third-party mirror of DLD open data that stopped
updating; this builds the same files from the raw DLD days the job already keeps (/data/raw), with the CRM's own rules
for community names (copied from brkeroo-crm tools/build_locations.py; the CRM's community list is crm/canon.txt and
crm/communities.txt next to this file). Standard library only. collect.py downloads this file and calls build_crm().

Output folder (served by the job's web container behind a secret path): _all.json, index.json, <community>.json,
status.json {done, through, sales, rents, files}. The CRM downloads them when someone presses Sync (or each night).
"""
import datetime as dt, json, os, re, shutil, urllib.request

ORD = r'\s+(First|Second|Third|Fourth|Fifth|Sixth|Seventh|1|2|3|4|5|6|7)$'
ORDN = {'First': '1', 'Second': '2', 'Third': '3', 'Fourth': '4', 'Fifth': '5', 'Sixth': '6', 'Seventh': '7'}

# DLD official area / master-project spellings -> the names brokers use
COMM = {
    'Marsa Dubai': 'Dubai Marina', 'Burj Khalifa': 'Downtown Dubai', 'Downtown Dubai': 'Downtown Dubai', 'DownTown Dubai': 'Downtown Dubai',
    'Down Town Jabal Ali': 'Downtown Jebel Ali', 'Jabal Ali': 'Jebel Ali', 'Jabal Ali Industrial': 'Jebel Ali Industrial',
    'Jabal Ali Village': 'Jebel Ali Village', 'Jebel Ali Village Townhouses': 'Jebel Ali Village', 'JABEL ALI HILLS': 'Jebel Ali Hills',
    'Palm Jabal Ali': 'Palm Jebel Ali', 'Hadaeq Sheikh Mohammed Bin Rashid': 'Mohammed Bin Rashid City',
    'Silicon Oasis': 'Dubai Silicon Oasis', 'Liwan1': 'Liwan', 'Liwan2': 'Liwan 2', 'Bluewaters Island': 'Bluewaters',
    'Falcon City': 'Falcon City of Wonders', 'Dubai Life Style City': 'Dubai Lifestyle City', 'City Of Arabia': 'City of Arabia',
    'Dubai World Central': 'Dubai South', 'Dubai South Residential District': 'Dubai South', 'Madinat Al Mataar': 'Dubai South',
    'International Media Production Zone': 'Dubai Production City (IMPZ)', 'Meydan One Community': 'Meydan', 'Meydan Racecourse Community': 'Meydan',
    'DMCC-EZ1': 'Jumeirah Lakes Towers', 'DMCC-EZ2': 'Jumeirah Lakes Towers', 'Barsha Heights': 'Barsha Heights (Tecom)',
    'TECOM Site B': 'Barsha Heights (Tecom)', 'TECOM Site D': 'Barsha Heights (Tecom)', 'Jumeriah Beach Residence - JBR': 'Jumeirah Beach Residence',
    'Arabian Ranches II': 'Arabian Ranches 2', 'Arabian Ranches - 1': 'Arabian Ranches', 'Arabian Ranches III': 'Arabian Ranches 3',
    'Springs': 'The Springs', 'Lakes': 'The Lakes', 'Meadows': 'The Meadows', 'DUBAI HILLS': 'Dubai Hills Estate', 'Dubai Hills': 'Dubai Hills Estate',
    'International City Phase 1': 'International City', 'International City Phase 3': 'International City', 'Jumeira Bay': 'Jumeira Bay Island',
    'Dubai Health Care City Phase 1': 'Dubai Healthcare City', 'Dubai Health Care City Phase 2': 'Dubai Healthcare City',
    'Al Thanayah': 'Al Thanyah', 'Al Barshaa South': 'Al Barsha South', 'Al Barsha South': 'Al Barsha South', 'Al Khairan': 'Al Khairan',
    'Al-Muhaisnah North': 'Al Muhaisnah', 'Muhaisanah': 'Al Muhaisnah', 'Muhaisna': 'Al Muhaisnah', 'Al Saffa': 'Al Safa', 'Al Safaa': 'Al Safa',
    'Al Goze': 'Al Quoz', 'Al Goze Industrial': 'Al Quoz Industrial', 'Al Qoaz': 'Al Quoz', 'Um Suqaim': 'Umm Suqeim', 'Um Hurair': 'Umm Hurair',
    'Um Ramool': 'Umm Ramool', 'Um Al Sheif': 'Umm Al Sheif', 'Zaabeel': 'Zabeel', 'Al Safouh': 'Al Sufouh', 'Sufouh Gardens': 'Al Sufouh',
    'Trade Center': 'World Trade Center', 'Nad Al Shiba': 'Nad Al Sheba', 'Nad Al Sheba Gardens': 'Nad Al Sheba', 'Al Hebiah': 'Al Hebiah',
    'Wadi Al Safa': 'Wadi Al Safa', 'Saih Shuaib': 'Saih Shuaib', 'Al Yelayiss': 'Al Yelayiss', 'Al Warqa': "Al Warqa'a", 'Me\'Aisem': "Me'aisem",
    'Madinat Dubai Almelaheyah': 'Dubai Maritime City', 'Dubai Maritime City': 'Dubai Maritime City', 'Dubai Investment Park': 'Dubai Investment Park (DIP)',
    'Dubai Investment Park First': 'Dubai Investment Park (DIP)', 'Dubai Investment Park Second': 'Dubai Investment Park (DIP)',
    'Al Jadaf': 'Al Jaddaf', 'Jaddaf Waterfront': 'Al Jaddaf', 'Sama Al Jadaf': 'Al Jaddaf', 'Al Jafliya': 'Al Jafiliya',
    'Al Barsha': 'Al Barsha', 'Al Twar': 'Al Twar', 'Al-Tawar': 'Al Twar', 'Al Khawaneej': 'Al Khawaneej', 'Al Mizhar': 'Al Mizhar',
    'Al Warsan': 'Al Warsan', 'Warsan': 'Al Warsan', 'WARSAN FIRST DEVELOPMENT': 'Al Warsan', 'Al Rowaiyah': 'Al Rowaiyah', 'Al Ruwayyah': 'Al Rowaiyah',
    'Al Nahda': 'Al Nahda', 'Al-Nahdah': 'Al Nahda', 'Lehbab': 'Lehbab', 'Al Aweer': 'Al Aweer', 'Al-Aweer': 'Al Aweer', 'Madinat Hind': 'Madinat Hind',
    'Jumeirah': 'Jumeirah', 'Al Qusais Industrial': 'Al Qusais', 'AL QUSAIS': 'Al Qusais', 'Al Qusais Old': 'Al Qusais', 'Island': 'Dubai Islands',
    'Palm Deira': 'Dubai Islands', 'Jumeira Island': 'Dubai Islands', 'Business Park': 'Dubai Investment Park (DIP)', 'Hessyan': 'Hessyan',
    'Ras Al Khor Industrial': 'Ras Al Khor', 'Al Yufrah': 'Al Yufrah', 'Al Layan': 'Al Layan', 'Al Layan1': 'Al Layan', 'Remraam - Al Ramth': 'Remraam',
    'Dubai Science Park': 'Dubai Science Park', 'Dubiotech': 'Dubai Science Park', 'Mohammed Bin Rashid AL Maktoum District 11': 'Mohammed Bin Rashid City',
    'Uptown Mirdif': 'Mirdif', 'The Palmarosa': 'Palmarosa', 'Wasl 1': 'Al Wasl', 'Jumeirah Garden City': 'Al Satwa', 'Dubai Water Canal': 'Al Safa',
}
COMM.update({
    'Arabian Ranches I': 'Arabian Ranches', 'Arabian Ranches Ii': 'Arabian Ranches 2', 'Arabian Ranches Iii': 'Arabian Ranches 3', 'Arabian Ranches Polo Club': 'Arabian Ranches',
    'DIFC (Dubai International Financial Center)': 'DIFC', 'Dubai International Financial Center': 'DIFC', 'Dubai Investments Park': 'Dubai Investment Park (DIP)',
    'Dubai Motor City': 'Motor City', 'Dubai Production City': 'Dubai Production City (IMPZ)', 'Emaar South': 'Dubai South', 'Jabel Ali Hills': 'Jebel Ali Hills',
    'Jumeirah Beach Residence (JBR)': 'Jumeirah Beach Residence', 'Jumeirah Golf': 'Jumeirah Golf Estates', 'Pearl Jumeirah': 'Pearl Jumeira',
    'Sobha Heartland': 'Sobha Hartland', 'Sustainable City': 'The Sustainable City', 'Tecom Site A': 'Barsha Heights (Tecom)', 'Tecom Site D': 'Barsha Heights (Tecom)',
    'The World': 'The World Islands', 'World of Islands': 'The World Islands', 'Mbr District': 'Mohammed Bin Rashid City', 'Medyan Race Course Villas': 'Meydan',
    'Meydan Avenue': 'Meydan', 'Meydan One': 'Meydan', 'Dmcc-Ez2': 'Jumeirah Lakes Towers', 'Dubai Water Front': 'Dubai Waterfront', 'Emirate Living': 'Emirates Hills',
    'International City Ph': 'International City', 'International City Ph 2 &': 'International City', 'Dubai Healthcare City - Phase': 'Dubai Healthcare City',
    'Dubai Expo City': 'Expo City', 'Nad Al Hamar': 'Nadd Al Hammar', 'Al Mamzer': 'Al Mamzar', 'The Oasis': 'The Oasis by Emaar', 'Mankhool': 'Bur Dubai',
    'Oud Metha': 'Bur Dubai', 'Al Raffa': 'Bur Dubai', 'Al Kifaf': 'Bur Dubai', 'Al Hudaiba': 'Bur Dubai', 'Umm Hurair': 'Bur Dubai', 'Dubai International Academic City': 'Academic City',
    'Al Jaddaf Waterfront': 'Al Jaddaf', 'Al Khail Gate': 'Al Quoz', 'Al Khail Heights': 'Al Quoz', 'Al Quoz Industrial': 'Al Quoz', 'Al Bada': 'Al Badaa',
    'Shandagha': 'Al Shindagah', 'Zabeel 1&2': 'Zabeel', 'Muragab': 'Murqquab', 'Polo Townhouses Igo': 'Meydan', 'Grand Hills Dubai': 'Dubai Land',
    'Al Barsha South': 'Al Barsha', 'Jumeirah Heights': 'Jumeirah Lakes Towers', 'Jumeirah Living': 'Jumeirah Village Circle', 'Port De La Mer': 'La Mer',
    'Green Gate at Dubai Creek Harbour': 'Dubai Creek Harbour', 'Dubai Creek': 'Dubai Creek Harbour', 'Sobha Central': 'Sobha Hartland', 'Damac Suncity': 'Dubai Land',
    'Damac Riverside': 'Dubai Investment Park (DIP)', 'Jumeira Bay Island': 'Jumeira Bay Island', 'MJL (Madinat Jumeirah Living)': 'Umm Suqeim',
})
SUB_KEEP = {'Al Barsha South', 'Al Khail Gate', 'Al Khail Heights', 'Al Quoz Industrial', 'Mankhool', 'Oud Metha', 'Al Raffa', 'Al Kifaf', 'Al Hudaiba', 'Umm Hurair',
            'Jumeirah Heights', 'Jumeirah Living', 'Port De La Mer', 'Green Gate at Dubai Creek Harbour', 'Sobha Central', 'Damac Suncity', 'Damac Riverside',
            'MJL (Madinat Jumeirah Living)', 'Polo Townhouses Igo', 'Grand Hills Dubai', 'Al Jaddaf Waterfront', 'Meydan Avenue', 'Meydan One', 'Medyan Race Course Villas'}
COMM_CI = {}
def cm(name):
    if not COMM_CI: COMM_CI.update({k.lower(): v for k, v in COMM.items()})
    return COMM_CI.get(name.lower()) if name else None
SUB_OF = {  # master projects that are a district inside a bigger community
    'Dubai South Residential District': 'Residential District', 'Dubai World Central': None, 'International City Phase 1': 'Phase 1',
    'International City Phase 3': 'Phase 3', 'Mohammed Bin Rashid AL Maktoum District 11': 'District 11', 'Meydan One Community': 'Meydan One',
    'Meydan Racecourse Community': 'Meydan Racecourse', 'Dubai Health Care City Phase 1': 'Phase 1', 'Dubai Health Care City Phase 2': 'Phase 2',
    'Liwan2': None, 'TECOM Site B': None, 'TECOM Site D': None, 'DMCC-EZ1': None, 'DMCC-EZ2': None, 'Jumeirah Garden City': 'Jumeirah Garden City',
    'Sama Al Jadaf': 'Sama Al Jadaf', 'Jaddaf Waterfront': 'Jaddaf Waterfront', 'Uptown Mirdif': 'Uptown Mirdif', 'Dubai Water Canal': 'Dubai Water Canal',
    'Nad Al Sheba Gardens': 'Nad Al Sheba Gardens', 'Sufouh Gardens': 'Sufouh Gardens', 'Palm Deira': 'Dubai Islands', 'Business Park': 'Business Park',
}

def clean(s):
    s = re.sub(r'\s+', ' ', str(s).replace('\xa0', ' ')).strip(' -,')
    if not s or not re.search(r'[A-Za-z]', s) or re.search(r'[\u0600-\u06FF\u0400-\u04FF]', s): return ''
    if s.isupper() and len(s) > 4:
        s = s.title()
        s = re.sub(r"\b(Jvc|Jvt|Jlt|Jbr|Dip|Mbr|Dso|Ii|Iii|Iv|Difc|Dmcc|Uae|Uk|Us)\b", lambda m: m.group(1).upper(), s)
        s = re.sub(r"\bBy\b", "by", s); s = re.sub(r"'S\b", "'s", s)
    return s

KNOWN = set()   # filled by build_crm() from crm/communities.txt

def area_split(area):
    """DLD area -> (community, sub)."""
    a = clean(area)
    if a.lower() in KNOWN: return a, None
    m = re.search(ORD, a)
    base = a[:m.start()] if m else a
    base = re.sub(r'^Al-', 'Al ', base)
    comm = cm(a) or cm(base) or base
    sub = None
    if a in SUB_KEEP and not m: return comm, a
    if m:
        n = ORDN.get(m.group(1), m.group(1))
        sub = f'District {n}' if comm == 'Mohammed Bin Rashid City' else f'{comm} {n}' if comm in (base, cm(base)) else a
    elif comm != a and not cm(a):
        sub = a
    return comm, sub

def master_split(mp, area):
    raw = clean(mp)
    raw2 = re.sub(r'\s*-\s*', ' - ', raw)
    if cm(raw) or cm(mp):
        c = cm(raw) or cm(mp)
        return c, SUB_OF.get(mp, SUB_OF.get(raw))
    if ' - ' in raw2:
        head, tail = raw2.split(' - ', 1)
        head = clean(head)
        c = cm(head) or head
        if c.isupper(): c = clean(c.title())
        tail = tail.strip()
        if head in ('Springs', 'Lakes') and tail[:1].isdigit(): tail = f'{head} {tail}'
        tail = clean(tail)
        if head.startswith('Mohammed Bin Rashid') or head.upper().startswith('HADAEQ'):
            c = 'Mohammed Bin Rashid City'; d = re.search(r'(\d+|One)', raw); tail = f"District {d.group(1)}" if d else None
        return c, tail or None
    if raw.startswith('Mohammed Bin Rashid') or raw.upper().startswith('HADAEQ'):
        return 'Mohammed Bin Rashid City', ('District One' if 'One' in raw or '-1' in raw else None)
    return None, raw  # unknown master project = a development inside the area

def locate(area, mp, big):
    """DLD area + master project -> (community, sub-community or None)."""
    ac, asub = area_split(area)
    if isinstance(mp, str) and mp.strip():
        c, s = master_split(mp, area)
        if c is None:
            c, s = (clean(mp), None) if big.get(mp, 0) >= 8 else (ac, s)
        return c, s
    return ac, asub



# ---------------------------------------------------------------- the builder
SQM_TO_SQFT = 10.7639
RENT_CAP = 25000
D0 = dt.date(2026, 1, 1)


def _rooms(v):
    if not isinstance(v, str) or not v.strip(): return ''
    v = v.strip()
    if re.search(r'studio', v, re.I): return 'Studio'
    m = re.match(r'(\d+)', v)
    return m.group(1) if m else ''


def _first(r, *keys):
    for k in keys:
        v = r.get(k)
        if v not in (None, ''): return v
    return None


def _num(v):
    try: return float(v)
    except (TypeError, ValueError): return 0.0


def _renewal(r):
    for k, v in r.items():
        if ('VERSION' in k or 'REG_TYPE' in k) and isinstance(v, str) and 'renew' in v.lower(): return 1
    return 0


def _offplan(v):
    if isinstance(v, str): return 1 if v.strip().lower() in ('1', 't', 'true', 'yes', 'y', 'off-plan', 'offplan', 'off plan') else 0
    return 1 if v else 0


def build_crm(load, out_dir, data_url, log, today=None):
    """load(kind, since) -> raw DLD rows with r['_day']; writes the CRM's market files into out_dir."""
    today = today or dt.datetime.now(dt.timezone(dt.timedelta(hours=4))).date()
    txt = lambda name: urllib.request.urlopen(data_url + name, timeout=60).read().decode('utf-8')
    KNOWN.clear(); KNOWN.update(l.strip().lower() for l in txt('communities.txt').splitlines() if l.strip() and '>' not in l)
    ckey = lambda c: re.sub(r'[^a-z0-9]', '', c.lower().replace('the ', ''))
    CANON = {ckey(c): c for c in txt('canon.txt').splitlines() if c.strip()}
    sales = [r for r in load('transactions', D0) if r.get('_day', '') >= D0.isoformat()]
    rents = [r for r in load('rents', D0) if D0.isoformat() <= r.get('_day', '') <= today.isoformat()]   # no contracts starting later
    log('crm: from', len(sales), 'sales and', len(rents), 'rent contracts')
    # "big" master projects (8+ projects) count as their own community, as in the CRM's own build
    mp = {}
    for r in sales + rents:
        m, p = r.get('MASTER_PROJECT_EN'), r.get('PROJECT_EN')
        if m and p: mp.setdefault(m, set()).add(p)
    big = {m: len(ps) for m, ps in mp.items()}
    cache = {}

    def where(area, master):
        k = (area or '', master or '')
        if k not in cache:
            c, s = locate(area, master, big) if area else (None, None)
            c = CANON.get(ckey(clean(c))) if c else None
            s = clean(s) if s else ''
            if s.isupper() and len(s) > 2: s = s.title()
            s = re.sub(r'^District One\b', 'District 1', s); s = re.sub(r'^Disrict', 'District', s)
            cache[k] = (c, s or c)
        return cache[k]

    out = {}
    def bucket(c):
        if c not in out: out[c] = {'b': [], 'bi': {}, 'sb': [], 'si': {}, 's': [], 'r': []}
        return out[c]
    def bidx(o, name):
        if name not in o['bi']: o['bi'][name] = len(o['b']); o['b'].append(name)
        return o['bi'][name]
    def sidx(o, name):
        if name not in o['si']: o['si'][name] = len(o['sb']); o['sb'].append(name)
        return o['si'][name]
    day = lambda r: (dt.date.fromisoformat(r['_day'][:10]) - D0).days

    # sales: plausible prices, no land, no multi-unit (bulk / portfolio) deals
    seen = {}
    for r in sales:
        n = r.get('TRANSACTION_NUMBER')
        if n: seen[n] = seen.get(n, 0) + 1
    last_sale = 0
    for r in sales:
        if (r.get('PROP_TYPE_EN') or '').strip().lower() == 'land': continue
        if r.get('TRANSACTION_NUMBER') and seen.get(r['TRANSACTION_NUMBER'], 0) > 1: continue
        val = _num(r.get('TRANS_VALUE')); sqm = _num(_first(r, 'PROCEDURE_AREA', 'ACTUAL_AREA'))
        sqft = sqm * SQM_TO_SQFT
        if val < 100000 or (sqft and not (150 <= val / sqft <= 40000)) or (sqft and sqft < 100): continue
        c, s = where(r.get('AREA_EN'), r.get('MASTER_PROJECT_EN'))
        if not c: continue
        o = bucket(c); d = day(r); last_sale = max(last_sale, d)
        o['s'].append([d, bidx(o, clean(r.get('PROJECT_EN') or '')), sidx(o, s), _first(r, 'PROP_SB_TYPE_EN', 'PROP_SUB_TYPE_EN') or '',
                       _rooms(_first(r, 'ROOMS_EN', 'ROOMS')), round(sqft), int(val), _offplan(r.get('IS_OFFPLAN'))])
    # rents: Ejari contracts of one property, plausible yearly rents, started in 2026
    last_rent = 0
    for r in sorted(rents, key=lambda x: x['_day']):
        if _num(r.get('NO_OF_PROP') or 1) > 1: continue
        amt = _num(_first(r, 'ANNUAL_AMOUNT', 'CONTRACT_AMOUNT')); sqft = _num(r.get('ACTUAL_AREA')) * SQM_TO_SQFT
        if amt < 3000 or amt > 20000000 or (sqft >= 100 and not (5 <= amt / sqft <= 2000)): continue
        c, s = where(r.get('AREA_EN'), r.get('MASTER_PROJECT_EN'))
        if not c: continue
        o = bucket(c); d = day(r); last_rent = max(last_rent, d)
        o['r'].append([d, bidx(o, clean(r.get('PROJECT_EN') or '')), sidx(o, s), _first(r, 'PROP_SUB_TYPE_EN', 'PROP_SB_TYPE_EN') or '',
                       _rooms(_first(r, 'ROOMS', 'ROOMS_EN')), round(sqft) if sqft >= 100 else 0, int(amt), _renewal(r)])
    ns, nr = sum(len(o['s']) for o in out.values()), sum(len(o['r']) for o in out.values())
    log('crm: placed', ns, 'sales and', nr, 'rent contracts in', len(out), 'communities')
    if ns < 1000: raise RuntimeError('crm: too few sales, files left as they were')

    tmp = out_dir.rstrip('/') + '.tmp'
    shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    dump = lambda name, obj: json.dump(obj, open(os.path.join(tmp, name), 'w'), ensure_ascii=False, separators=(',', ':'))
    index, files = {}, []
    for c, o in sorted(out.items()):
        o['s'].sort(key=lambda x: x[0])
        slug = re.sub(r'[^a-z0-9]+', '-', c.lower()).strip('-')
        dump(slug + '.json', {'c': c, 'b': o['b'], 'sb': o['sb'], 's': o['s'], 'r': o['r'][-RENT_CAP:], 'rAll': len(o['r'])})
        index[c] = {'f': slug, 's': len(o['s']), 'r': len(o['r'])}; files.append(slug + '.json')
    A = {'b': [], 'bi': {}, 'sb': [], 'si': {}, 'sbc': [], 's': [], 'r': []}
    names = sorted(out)
    for ci, c in enumerate(names):
        o = out[c]
        def gb(i):
            n = o['b'][i]
            if n not in A['bi']: A['bi'][n] = len(A['b']); A['b'].append(n)
            return A['bi'][n]
        def gs(i):
            k = (c, o['sb'][i])
            if k not in A['si']: A['si'][k] = len(A['sb']); A['sb'].append(o['sb'][i]); A['sbc'].append(ci)
            return A['si'][k]
        for key in ('s', 'r'):
            for row in (o[key] if key == 's' else o[key][-RENT_CAP:]): A[key].append([row[0], gb(row[1]), gs(row[2])] + row[3:])
    A['s'].sort(key=lambda x: x[0]); A['r'].sort(key=lambda x: x[0])
    dump('_all.json', {'c': 'All', 'cs': names, 'b': A['b'], 'sb': A['sb'], 'sbc': A['sbc'], 's': A['s'], 'r': A['r'], 'rAll': len(A['r'])})
    through = (D0 + dt.timedelta(days=last_sale)).isoformat()
    dump('index.json', {'updated': today.isoformat(), 'through': (D0 + dt.timedelta(days=last_sale)).isoformat(), 'd0': D0.isoformat(),
                        'source': 'Dubai Land Department open data (sales transactions and Ejari rent contracts, 2026)', 'communities': index})
    files += ['_all.json', 'index.json']
    now = dt.datetime.now(dt.timezone(dt.timedelta(hours=4))).isoformat(timespec='seconds')
    dump('status.json', {'done': now, 'through': through, 'sales': ns, 'rents': nr, 'communities': len(index), 'files': files})
    shutil.rmtree(out_dir, ignore_errors=True); os.replace(tmp, out_dir)
    log('crm: files ready, data through', through)
    return through
