/* Obelum property map (map.html).
 *
 * A full-screen satellite map of every project in data/projects.json, with a filter bar on top:
 * Search, District, Developer, Price, Payments, Handover, Unit type, Bedrooms and Status.
 * Filters apply as soon as they change and are kept in the address, so a filtered map can be
 * shared as a link. Clicking a project opens the same project pop-up as the search
 * (assets/js/property-search.js, window.ObelumSearch.openModal).
 *
 * Data: data/projects.json (projects), data/payments.json (payment-plan summary, from
 * tools/build_payments.py), data/developers.json (developer logos for the markers).
 */
(() => {
  const S = () => window.ObelumSearch || {};
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const money = (v) => (v >= 1e6 ? `${parseFloat((v / 1e6).toFixed(2))}M` : `${Math.round(v / 1e3)}K`);
  const IMG = (u, w, h) => (S().IMG ? S().IMG(u, w, h) : u);

  const TYPE_LABEL = { Apartments: 'Apartment' };
  const STATUS_ORDER = ['On Sale', 'Presale (EOI)', 'Start of Sales', 'Announced', 'Out of Stock'];
  const STATUS_LABEL = { 'Out of Stock': 'Sold out' };
  const PRICE_STEPS = [500000, 750000, 1000000, 1500000, 2000000, 3000000, 4000000, 6000000, 8000000, 10000000, 15000000, 20000000, 30000000, 50000000, 100000000];
  const PAY_OPTS = [
    ['post', 'Post-handover payment plan'],
    ['b10', 'Down payment 10% or less'],
    ['b20', 'Down payment 20% or less'],
    ['h50', '50% or less paid by handover'],
  ];

  // Filter state. Sets for the multi-choice menus.
  const F = { base: 'sat', outl: true, pins: true, sort: '', c: 'United Arab Emirates', saved: false, ids: new Set(), q: '', reg: new Set(), area: new Set(), dev: new Set(), pmin: 0, pmax: 0, pay: new Set(), ho: new Set(), type: new Set(), beds: new Set(), st: new Set() };
  const DEFAULT_ST = ['On Sale', 'Presale (EOI)', 'Start of Sales', 'Announced'];

  let data = [], pay = {}, cards = {}, logos = {}, map, cluster, markers = new Map(), listOpen = false;
  let shownList = []; // the projects that pass the filters (also drawn by the 3D view)
  const SELF = (document.currentScript && document.currentScript.src) || '';

  /* ------------------------------------------------------------ URL <-> filters */
  const LIST_KEYS = ['reg', 'area', 'dev', 'pay', 'ho', 'type', 'beds', 'st'];
  const EMIRATE_MENU = ['Dubai', 'Abu Dhabi', 'Ras al-Khaimah'];   // the Emirate menu (7 Dec 2026)
  function readURL() {
    const p = new URLSearchParams(location.search);
    F.q = p.get('q') || '';
    F.c = p.get('c') || 'United Arab Emirates'; F.saved = p.get('saved') === '1';
    // A shared selection: ?ids=12.345.678 shows only those projects (from someone's saved list).
    F.ids = new Set((p.get('ids') || '').split('.').filter((x) => /^\d+$/.test(x)).slice(0, 200));
    F.pmin = +p.get('pmin') || 0; F.pmax = +p.get('pmax') || 0;
    F.base = p.get('base') === 'map' ? 'map' : 'sat'; // Satellite (default) or Map (street map), 3 Dec 2026
    F.outl = p.get('outl') !== '0'; F.pins = p.get('pins') !== '0'; // both layers on unless turned off (29 Nov 2026)
    F.sort = /^(asc|desc)$/.test(p.get('sort') || '') ? p.get('sort') : '';
    LIST_KEYS.forEach((k) => { F[k] = new Set((p.get(k) || '').split('|').filter(Boolean)); });
    if (!p.has('st')) F.st = new Set(DEFAULT_ST);
    F.ai = null; F.aiLabel = '';
    if (p.get('ai')) { try { const a = new URLSearchParams(p.get('ai')); const f = {}; a.forEach((v, k) => { if (k !== 'label') f[k] = v; }); if (Object.keys(f).length) { F.ai = f; F.aiLabel = a.get('label') || ''; } } catch (e) {} }
  }
  function writeURL() {
    const p = new URLSearchParams();
    const view = new URLSearchParams(location.search).get('view'); if (view) p.set('view', view); // Buy page (map view)
    const mode = new URLSearchParams(location.search).get('mode'); if (mode) p.set('mode', mode); // Areas mode (map-areas.js)
    if (F.q) p.set('q', F.q);
    if (F.ai) { const a = new URLSearchParams(F.ai); if (F.aiLabel) a.set('label', F.aiLabel); p.set('ai', a.toString()); }
    if (F.c !== 'United Arab Emirates') p.set('c', F.c);
    if (F.saved) p.set('saved', '1');
    if (F.ids.size) p.set('ids', [...F.ids].join('.'));
    if (F.pmin) p.set('pmin', F.pmin);
    if (F.pmax) p.set('pmax', F.pmax);
    if (F.sort) p.set('sort', F.sort);
    if (F.base === 'map') p.set('base', 'map');
    if (!F.outl) p.set('outl', '0');
    if (!F.pins) p.set('pins', '0');
    LIST_KEYS.forEach((k) => {
      if (k === 'st' && sameSet(F.st, DEFAULT_ST)) return;
      if (F[k].size || k === 'st') p.set(k, [...F[k]].join('|'));
    });
    const qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + (/^#project-/.test(location.hash) ? location.hash : ''));
  }
  const sameSet = (a, arr) => a.size === arr.length && arr.every((x) => a.has(x));

  /* ---------------------------------------------------------------- matching */
  // Country of a project: from its region, else from where its pin is (148 projects have no region).
  const UAE_R = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras al-Khaimah', 'Umm al-Quwain', 'Fujairah'];
  const REGION_COUNTRY = {
    Bali: 'Indonesia', Badung: 'Indonesia', 'East Nusa Tenggara': 'Indonesia', 'Muscat Governorate': 'Oman', 'Dhofar Governorate': 'Oman',
    'Riyadh Region': 'Saudi Arabia', 'Makkah Region': 'Saudi Arabia', England: 'United Kingdom', 'Marmara Region': 'Türkiye',
    Cairo: 'Egypt', Matruh: 'Egypt', 'Aj Jiza': 'Egypt', 'Nairobi County': 'Kenya', 'Tashkent Region': 'Uzbekistan',
    'Baghdad Governorate': 'Iraq', Andalusia: 'Spain', 'Al-Daayen': 'Qatar', 'Malé Atoll': 'Maldives', 'Rif Dimashq Governorate': 'Syria',
    Uri: 'Switzerland', 'Autonomous Republic of Adjara': 'Georgia', Amman: 'Jordan', Florida: 'United States', 'Addis Ababa': 'Ethiopia',
    Punjab: 'Pakistan', 'Lagos State': 'Nigeria', 'Federal Capital Territory': 'Nigeria', "Provence-Alpes-Côte d'Azur": 'France',
    'Bengo Province': 'Angola', 'Central Region': 'Uganda',
  };
  const BOXES = [ // [country, latMin, latMax, lonMin, lonMax] for pins without a region
    ['United Arab Emirates', 22.5, 26.3, 51.5, 56.5], ['Thailand', 5.5, 20.5, 97, 106], ['Azerbaijan', 38, 42, 44.8, 51],
    ['Georgia', 41, 43.6, 39.9, 46.8], ['Rwanda', -3, -1, 28.8, 31], ['Indonesia', -11, 6, 95, 141], ['Oman', 16.5, 26.5, 52, 60],
  ];
  function countryOf(p) {
    if (p._c) return p._c;
    if (p.r) return (p._c = UAE_R.includes(p.r) ? 'United Arab Emirates' : REGION_COUNTRY[p.r] || 'Other countries');
    const b = BOXES.find(([, a, z, w, e]) => p.la >= a && p.la <= z && p.lo >= w && p.lo <= e);
    return (p._c = b ? b[0] : 'Other countries');
  }
  const hoKey = (p) => (p.st === 'ready' ? 'ready' : p.y ? (p.y >= 2031 ? '2031+' : String(p.y)) : 'tba');
  function test(p, skip) {
    // Saved / shared selection: show exactly those projects, whatever the other filters say.
    if (F.saved) return !!(S().isSaved && S().isSaved(p.id));
    if (F.ids.size) return F.ids.has(String(p.id));
    // A sentence from the AI search bar: the very same rule as the catalogue's search (Home and Buy).
    if (F.ai && S().matches && !S().matches(p, F.ai)) return false;
    if (skip !== 'c' && F.c !== 'All' && countryOf(p) !== F.c) return false;
    if (skip !== 'st' && F.st.size && !F.st.has(p.ss)) return false;
    if (skip !== 'reg' && F.reg.size && !F.reg.has(p.r)) return false;
    if (skip !== 'area' && F.area.size && !F.area.has(p.a || p.r)) return false;
    if (skip !== 'dev' && F.dev.size && !F.dev.has(p.dv)) return false;
    if (skip !== 'type' && F.type.size && !p.t.some((t) => F.type.has(t))) return false;
    if (skip !== 'ho' && F.ho.size && !F.ho.has(hoKey(p))) return false;
    if (skip !== 'beds' && F.beds.size) {
      if (p.b1 === null || p.b2 === null) return false;
      if (![...F.beds].some((b) => (+b >= 5 ? p.b2 >= 5 : +b >= p.b1 && +b <= p.b2))) return false;
    }
    if (skip !== 'price') {
      if (F.pmax && !(p.p1 && p.p1 <= F.pmax)) return false;
      if (F.pmin && !((p.p2 || p.p1) && (p.p2 || p.p1) >= F.pmin)) return false;
    }
    if (skip !== 'pay' && F.pay.size) {
      const v = pay[p.id]; if (!v) return false;
      if (F.pay.has('post') && !v[0]) return false;
      if (F.pay.has('b10') && !(v[1] != null && v[1] <= 10)) return false;
      if (F.pay.has('b20') && !(v[1] != null && v[1] <= 20)) return false;
      if (F.pay.has('h50') && !(v[2] != null && v[2] <= 50)) return false;
    }
    if (F.q) {
      const hay = norm(`${p.n} ${p.dv} ${p.a} ${p.r}`);
      if (!norm(F.q).split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  }

  /* ----------------------------------------------------------------- markers */
  // Every pin is a round thumbnail of the project's own photo; the developer logo is only a
  // fallback for the few projects without a photo (white logos sit on anthracite, others on white).
  function pinHTML(p) {
    const logo = logos[p.dv], own = logo && /assets\/img\/devs\//.test(logo);
    const inner = p.img
      ? `<img src="${esc(IMG(p.img, 120, 120))}" alt="" decoding="async" data-full="${esc(p.img)}">`
      : logo ? `<img class="mpin__logo" src="${esc(logo)}" alt="" decoding="async">`
        : `<b>${esc((p.dv || p.n || '?').trim().charAt(0))}</b>`;
    const cls = !p.img && logo ? (own ? ' mpin--logo mpin--logo-dark' : ' mpin--logo') : '';
    return `<span class="mpin${p.ss === 'Out of Stock' ? ' mpin--sold' : ''}${cls}">${inner}</span>`;
  }
  // If the image service is slow or blocked (Brave Shields), switch the pin to the original photo.
  const pinGuard = (m) => {
    const img = m.getElement && m.getElement() && m.getElement().querySelector('img[data-full]');
    if (!img || img.src === img.dataset.full) return;
    setTimeout(() => { if (img.isConnected && !(img.complete && img.naturalWidth)) img.src = img.dataset.full; }, 4000);
  };

  const priceTxt = (v) => (S().money ? S().money(v) : 'AED ' + money(v));
  const tipHTML = (p) => `<strong>${esc(p.n)}</strong><br>${esc(p.dv || '')}${p.p1 ? ' · from ' + priceTxt(p.p1) : ''}`;
  function buildTips() { data.forEach((p) => { const m = markers.get(p.id); if (m) m.setTooltipContent(tipHTML(p)); }); }

  function buildMarkers() {
    data.forEach((p) => {
      if (p.la == null || p.lo == null) return;
      const m = L.marker([p.la, p.lo], {
        icon: L.divIcon({ className: 'mpin-wrap', html: pinHTML(p), iconSize: [44, 44], iconAnchor: [22, 22] }),
        title: p.n, riseOnHover: true,
      });
      m.bindTooltip(tipHTML(p), { direction: 'top', offset: [0, -22], className: 'mtip' });
      // A tap on a pin first shows its banner (name, developer, from price); a second tap on the same pin,
      // while the banner shows, opens the full project. With a mouse the banner already shows on hover,
      // so one click opens. (A banner opened by this very tap doesn't count.)
      // Whether the banner was already up is read when the finger or button goes down, because Leaflet
      // re-opens the banner as part of the click itself.
      m.on('tooltipopen', () => { if (!m._tipUp) { m._tipUp = true; m._tipAt = Date.now(); } });
      m.on('tooltipclose', () => { m._tipUp = false; });
      const armed = () => { m._wasUp = m._tipUp && Date.now() - (m._tipAt || 0) > 350; };
      m.on('add', () => { const el = m.getElement(); if (el && !el._armed) { el._armed = true; ['pointerdown', 'mousedown', 'touchstart'].forEach((t) => el.addEventListener(t, armed, { passive: true, capture: true })); } });
      m.on('click', () => {
        const go = m._wasUp; m._wasUp = false;
        if (go) return open(p);
        markers.forEach((o) => { if (o !== m && o.isTooltipOpen()) o.closeTooltip(); });
        m.openTooltip();
      });
      m.on('add', () => pinGuard(m));
      markers.set(p.id, m);
    });
  }

  function open(p) { if (S().openModal) S().openModal(p); }
  let lastTap = { id: 0, t: 0 };

  let focusId = null;
  function markFocus() {
    document.querySelectorAll('.mcard.is-focus').forEach((c) => c.classList.remove('is-focus'));
    document.querySelectorAll('.mpin.is-focus').forEach((x) => x.classList.remove('is-focus'));
    if (focusId == null) return;
    const c = document.querySelector(`.mcard[data-id="${focusId}"]`); if (c) c.classList.add('is-focus');
    const m = markers.get(focusId), el = m && m.getElement && m.getElement(); if (el) el.querySelector('.mpin').classList.add('is-focus');
  }
  // The list floats over the right of the map (desktop): keep what matters in the visible part.
  const listPad = () => (listOpen && matchMedia('(min-width: 52.01rem)').matches ? ($('.mlist') || {}).offsetWidth || 0 : 0);
  // Travel to a project: one smooth flight (out a little, across, and in), its length set by the
  // distance - about 1 s next door, up to 2.2 s across the city. Then the pin is shown and lit.
  function focusProject(p) {
    focusId = p.id;
    const m = markers.get(p.id);
    const to = L.latLng(p.la, p.lo), from = map.getCenter();
    const km = from.distanceTo(to) / 1000;
    const zoom = Math.max(map.getZoom(), 16);
    const duration = Math.min(2.2, Math.max(0.9, 0.9 + Math.log10(1 + km) * 0.75));
    map.stop();
    const pad = listPad(); const aim = pad ? map.unproject(map.project(to, zoom).add([pad / 2, 0]), zoom) : to;
    map.flyTo(aim, zoom, { duration, easeLinearity: 0.2 });
    map.once('moveend', () => {
      const show = () => { markFocus(); if (m && m.openTooltip) m.openTooltip(); };
      // Still inside a cluster at this zoom (very close neighbours): open it gently.
      if (m && cluster.hasLayer(m) && !m.getElement()) cluster.zoomToShowLayer(m, show); else show();
    });
    markFocus();
  }

  // Where most of the chosen projects are: the pins within 35 km of their median point, when that
  // holds at least 60% of them. Keeps one far-away project (RAK, London...) from zooming the map out.
  function coreBounds(list) {
    if (list.length < 3) return null;
    const med = (a) => { const v = a.slice().sort((x, y) => x - y); return v[v.length >> 1]; };
    const c = L.latLng(med(list.map((p) => p.la)), med(list.map((p) => p.lo)));
    const near = list.filter((p) => c.distanceTo([p.la, p.lo]) < 35000);
    return near.length >= list.length * 0.6 ? L.latLngBounds(near.map((p) => [p.la, p.lo])) : null;
  }

  let first = true, totalShown = 0, soldShown = 0;
  function apply(fit) {
    // "Saved" with nothing saved (e.g. an old ?saved=1 link): show every project instead of an empty map.
    if (F.saved && !(S().saved && S().saved.size)) { F.saved = false; fit = true; }
    const list = data.filter((p) => test(p));
    // The total counts every project under the other filters whatever its sale status (On sale, EOI, Start of sales,
    // Announced and Sold out), as Nico asked on 29 Nov 2026.
    totalShown = data.reduce((n, p) => n + (test(p, 'st') ? 1 : 0), 0);
    soldShown = data.reduce((n, p) => n + (p.ss === 'Out of Stock' && test(p, 'st') && !test(p) ? 1 : 0), 0); // in the total but hidden by Status
    cluster.clearLayers();
    cluster.addLayers(list.map((p) => markers.get(p.id)).filter(Boolean));
    shownList = list; if (window.ObelumMap3D) window.ObelumMap3D.update(list);
    $('[data-map-count]').textContent = `${totalShown.toLocaleString()} ${totalShown === 1 ? 'project' : 'projects'}`;
    $('[data-map-empty]').hidden = list.length > 0 || F.saved || F.ids.size > 0;
    renderChips();
    writeURL();
    drawAreas();
    if ((fit || first) && list.length) {
      const b = L.latLngBounds(list.map((p) => [p.la, p.lo]));
      // With no place filter in the UAE, show Dubai rather than the whole world (also after a district is unticked).
      if (!F.area.size && !F.q && !F.dev.size && !F.saved && !F.ids.size && F.c === 'United Arab Emirates') map.setView([25.13, 55.25], 11);
      else {
        // A search or filter: frame every result in the UAE (Sobha: Dubai, Umm Al Quwain and Abu Dhabi),
        // leaving out only projects abroad; results only abroad are framed on their own.
        const uae = list.filter((p) => countryOf(p) === 'United Arab Emirates');
        const pts = uae.length ? uae : (coreBounds(list) ? null : list);
        map.fitBounds(pts ? L.latLngBounds(pts.map((p) => [p.la, p.lo])) : coreBounds(list) || b, { paddingTopLeft: [60, 60], paddingBottomRight: [60 + listPad(), 60], maxZoom: 15 });
      }
    }
    first = false;
    renderList();
  }

  /* -------------------------------------------------------------- filter bar */
  // Each menu: chip label, how to summarise the current choice, and how to draw its panel.
  const MENUS = {
    // Map layers (29 Nov 2026): the coloured communities and the project pins, in their own menu left of Districts.
    layers: { label: 'Layers', panel: layersPanel },
    // Emirate (29 Nov 2026, desktop): Dubai, Abu Dhabi, Sharjah... The Districts menu then lists that emirate's districts.
    reg: { label: 'Emirate', panel: () => checklist('reg', EMIRATE_MENU.map((v) => ({ v, l: v.replace('Ras al-Khaimah', 'Ras Al Khaimah').replace('Umm al-Quwain', 'Umm Al Quwain'), n: countWith('reg', v) }))) } /* only Dubai, Abu Dhabi and Ras Al Khaimah listed (7 Dec 2026) */,
    area: { label: 'Districts', panel: () => checklist('area', options((p) => p.a || p.r, 'area', true).filter((o) => !UAE_R.includes(o.v) || F.area.has(o.v)).sort((a, b) => a.l.localeCompare(b.l)), true) },
    dev: { label: 'Developers', panel: () => checklist('dev', topDevsThenAlpha(options((p) => p.dv, 'dev', true)), true, true) },
    price: { label: 'Price', panel: pricePanel },
    pay: { label: 'Payments', panel: () => checklist('pay', PAY_OPTS.map(([k, l]) => ({ v: k, l, n: countWith('pay', k) }))) },
    ho: { label: 'Handover', panel: () => checklist('ho', handoverOptions()) },
    type: { label: 'Unit type', panel: () => checklist('type', options((p) => p.t, 'type').map((o) => ({ ...o, l: TYPE_LABEL[o.v] || o.v }))) },
    beds: { label: 'Bedrooms', panel: bedsPanel },
    st: { label: 'Status', panel: () => checklist('st', STATUS_ORDER.map((s) => ({ v: s, l: STATUS_LABEL[s] || s, n: countWith('st', s) }))) },
    cur: { label: 'Currency', top: true, panel: currencyPanel },
  };
  const CURRENCIES = [['AED', 'UAE dirham'], ['USD', 'US dollar'], ['EUR', 'Euro'], ['GBP', 'British pound'], ['RUB', 'Russian rouble'], ['CNY', 'Chinese yuan'], ['INR', 'Indian rupee'], ['SAR', 'Saudi riyal']];
  function radioPanel(items, current, onPick, note, cls) {
    const box = document.createElement('div');
    box.className = 'mpanel__body' + (cls ? ' ' + cls : '');
    box.innerHTML = `<ul class="mcheck mradio" role="listbox">${items.map((o) => `<li><label class="${o.n === 0 ? 'is-zero' : ''}">
        <input type="radio" name="mradio" value="${esc(o.v)}"${o.v === current ? ' checked' : ''}>
        ${o.flag ? `<i class="mflag" aria-hidden="true">${o.flag}</i>` : ''}<span>${o.html || esc(o.l)}</span>${o.n != null ? `<em>${o.n.toLocaleString()}</em>` : o.sub ? `<em>${esc(o.sub)}</em>` : ''}</label></li>`).join('')}</ul>
      ${note ? `<p class="mpanel__note">${note}</p>` : ''}
      <div class="mpanel__foot"><span></span><button type="button" class="is-main" data-close-panel>Done</button></div>`;
    box.addEventListener('change', (e) => { const r = e.target.closest('input[type=radio]'); if (r) onPick(r.value); });
    return box;
  }
  function currencyPanel() {
    // Short name in gold and bold, then its symbol, then the full name: "USD ($) · US dollar" (28 Nov 2026).
    const SYM = { AED: 'د.إ', USD: '$', EUR: '€', GBP: '£', RUB: '₽', CNY: '¥', INR: '₹', SAR: 'ر.س' };
    const items = CURRENCIES.map(([v, l]) => ({ v, l: `${v} (${SYM[v]}) · ${l}`, html: `<b class="mcur">${esc(v)}</b> <span class="mcur__sym">(${esc(SYM[v])})</span> · ${esc(l)}`, sub: v === 'AED' ? 'Developer price' : v === 'USD' ? 'Fixed peg' : 'Daily rate' }));
    return radioPanel(items, S().prefs ? S().prefs.cur : 'AED', (v) => {
      const go = () => { S().setPref('cur', v); renderTop(); renderList(); buildTips(); };
      if (v === 'AED' || v === 'USD') go(); else S().loadRates().then(go);
    }, '', 'mpanel__body--cur'); // no footnote: Done sits right under the list (28 Nov 2026)
  }

  // The N with the most projects first, then everything else A–Z (a thin line marks the split).
  // Developers (6 Dec 2026): Dubai's top 10 first, in this order, then every other developer A-Z.
  const TOP_DEVS = ['Emaar', 'DAMAC', 'Nakheel', 'Sobha', 'Meraas', 'Binghatti', 'Azizi', 'Ellington', 'Danube', 'Omniyat'];
  function topDevsThenAlpha(opts) {
    const top = TOP_DEVS.map((n) => opts.find((o) => o.v === n)).filter(Boolean);
    const rest = opts.filter((o) => !TOP_DEVS.includes(o.v)).sort((a, b) => a.l.localeCompare(b.l));
    if (rest.length && top.length) rest[0] = { ...rest[0], first: true };
    return [...top, ...rest];
  }
  function topThenAlpha(opts, n) {
    const top = opts.slice(0, n), rest = opts.slice(n).sort((a, b) => a.l.localeCompare(b.l));
    if (rest.length) rest[0] = { ...rest[0], first: true };
    return [...top, ...rest];
  }
  // Options with live counts: how many projects each choice would show given the other filters.
  function options(get, key, full) {
    const c = new Map();
    // full: list every value in the whole catalogue (all countries, sold out too); counts still follow the filters.
    if (full) data.forEach((p) => [].concat(get(p) || []).forEach((v) => { if (v && !c.has(v)) c.set(v, 0); }));
    data.forEach((p) => {
      if (!test(p, key)) return;
      [].concat(get(p) || []).forEach((v) => { if (v) c.set(v, (c.get(v) || 0) + 1); });
    });
    F[key].forEach((v) => { if (!c.has(v)) c.set(v, 0); });
    // Districts and developers with no projects under the other filters are left out (28 Nov 2026), unless ticked.
    if (key === 'area' || key === 'dev') [...c].forEach(([v, n]) => { if (!n && !F[key].has(v)) c.delete(v); });
    return [...c].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(b[0])).map(([v, n]) => ({ v, l: v, n }));
  }
  function countWith(key, val) {
    const saved = F[key]; F[key] = new Set([val]);
    const n = data.reduce((s, p) => s + (test(p) ? 1 : 0), 0);
    F[key] = saved; return n;
  }
  function handoverOptions() {
    const c = new Map();
    data.forEach((p) => { if (test(p, 'ho')) { const k = hoKey(p); c.set(k, (c.get(k) || 0) + 1); } });
    const keys = ['ready', ...[...c.keys()].filter((k) => /^\d/.test(k)).sort(), 'tba'];
    return keys.filter((k) => c.has(k) || F.ho.has(k)).map((k) => ({
      v: k, n: c.get(k) || 0,
      l: k === 'ready' ? 'Ready / completed' : k === 'tba' ? 'Date to be announced' : k === '2031+' ? '2031 and later' : `Handover ${k}`,
    }));
  }

  const lastTick = {}; // the option last ticked/unticked in each menu, to reopen the menu there
  function checklist(key, opts, searchable, withLogo) {
    const box = document.createElement('div');
    box.className = 'mpanel__body';
    box.innerHTML = `
      ${searchable ? `<input class="mpanel__find" type="search" placeholder="Search ${esc(MENUS[key].label.toLowerCase())}…" aria-label="Search">` : ''}
      <ul class="mcheck" role="listbox" aria-multiselectable="true">
        ${opts.map((o) => `<li${o.first ? ' class="mcheck__split"' : ''}><label class="${o.n ? '' : 'is-zero'}">
          <input type="checkbox" value="${esc(o.v)}"${F[key].has(o.v) ? ' checked' : ''}>
          ${withLogo && logos[o.v] ? `<img class="mcheck__logo${/assets\/img\/devs\//.test(logos[o.v]) ? ' mcheck__logo--dark' : ''}" src="${esc(logos[o.v])}" alt="" loading="lazy">` : ''}
          <span>${o.html || esc(o.l)}</span><em>${o.n.toLocaleString()}</em></label></li>`).join('')}
      </ul>
      <div class="mpanel__foot"><button type="button" data-clear="${key}">Clear</button><button type="button" class="is-main" data-close-panel>Done</button></div>`;
    box.addEventListener('change', (e) => {
      const cb = e.target.closest('input[type=checkbox]'); if (!cb) return;
      if (cb.checked) F[key].add(cb.value); else F[key].delete(cb.value); // several districts can be chosen together
      lastTick[key] = cb.value;
      // Ticking a district or developer with nothing under the current filters (another country, or
      // only sold-out projects): widen the country and status so its projects appear.
      if (cb.checked && (key === 'area' || key === 'dev') && cb.closest('label').classList.contains('is-zero')) {
        F.c = 'All'; F.st = new Set(STATUS_ORDER);
      }
      // No district or developer chosen any more: back to UAE projects.
      if (!F.area.size && !F.dev.size) F.c = 'United Arab Emirates';
      // Districts (29 Nov 2026): the map stays where it is, no zoom; if the district is off screen it pans to it.
      // Districts (29 Nov 2026): the map stays exactly where it is. Emirate: it glides over to that emirate.
      if (key === 'area') { apply(false); if (cb.checked) goDistrict(cb.value); } // ticked: glide over to it; unticked: the map stays (30 Nov 2026)
      else if (key === 'reg') { apply(false); if (cb.checked) goEmirate(cb.value); }
      else apply(key === 'dev');
      refreshPanel();
    });
    const find = box.querySelector('.mpanel__find');
    if (find) find.addEventListener('input', () => {
      const t = norm(find.value);
      box.querySelectorAll('.mcheck li').forEach((li) => { li.hidden = t && !norm(li.textContent).includes(t); });
    });
    return box;
  }

  function layersPanel() {
    const box = document.createElement('div');
    box.className = 'mpanel__body mpanel__body--layers';
    box.innerHTML = `
      <div class="mbase" role="radiogroup" aria-label="Map style">
        <label><input type="radio" name="mbase" value="sat"${F.base === 'sat' ? ' checked' : ''}><span>Satellite</span></label>
        <label><input type="radio" name="mbase" value="map"${F.base === 'map' ? ' checked' : ''}><span>Map</span></label>
      </div>
      <ul class="mcheck">
        <li><label><input type="checkbox" data-outl${F.outl ? ' checked' : ''}><span>Show Districts</span></label></li>
        <li><label><input type="checkbox" data-pins${F.pins ? ' checked' : ''}><span>Show Pins</span></label></li>
      </ul>
      <div class="mpanel__foot"><button type="button" data-clear="layers">Clear</button><button type="button" class="is-main" data-close-panel>Done</button></div>`;
    box.addEventListener('change', (e) => {
      const rb = e.target.closest('input[name=mbase]'); if (rb) { F.base = rb.value; writeURL(); setBase(); return; }
      const cb = e.target.closest('input[type=checkbox]'); if (!cb) return;
      if (cb.hasAttribute('data-outl')) { F.outl = cb.checked; writeURL(); drawAreas(); }
      if (cb.hasAttribute('data-pins')) { F.pins = cb.checked; writeURL(); updatePins(); }
    });
    return box;
  }
  function pricePanel() {
    const box = document.createElement('div');
    box.className = 'mpanel__body mpanel__body--price';
    const opt = (v, sel) => `<option value="${v}"${+sel === v ? ' selected' : ''}>${v ? 'AED ' + money(v) : 'Any'}</option>`;
    box.innerHTML = `
      <p class="mprice__label">Order the list</p>
      <div class="mquick mquick--sort">${[['asc', 'Min &lt; Max'], ['desc', 'Max &gt; Min']].map(([v, l]) => `<button type="button" data-sort="${v}" class="${F.sort === v ? 'is-on' : ''}" aria-pressed="${F.sort === v}">${l}</button>`).join('')}</div>
      <div class="mprice">
        <label><span>Min price</span><select data-p="pmin">${[0, ...PRICE_STEPS].map((v) => opt(v, F.pmin)).join('')}</select></label>
        <label><span>Max price</span><select data-p="pmax">${[0, ...PRICE_STEPS].map((v) => opt(v, F.pmax)).join('')}</select></label>
      </div>
      <div class="mquick">${[[0, 1e6, 'Under 1M'], [1e6, 2e6, '1M – 2M'], [2e6, 4e6, '2M – 4M'], [4e6, 8e6, '4M – 8M'], [1e7, 0, '10M+'], [3e7, 0, '30M+'], [5e7, 0, '50M+'], [1e8, 0, '100M+']]
        .map(([a, b, l]) => `<button type="button" data-range="${a},${b}" class="${F.pmin === a && F.pmax === b ? 'is-on' : ''}">${l}</button>`).join('')}</div>
      <p class="mpanel__note">Developer starting prices. A project shows if any of its units fits the range.</p>
      <div class="mpanel__foot"><button type="button" data-clear="price">Clear</button><button type="button" class="is-main" data-close-panel>Done</button></div>`;
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-sort]'); if (!b) return; F.sort = F.sort === b.dataset.sort ? '' : b.dataset.sort; if (!listOpen) toggleList(true); writeURL(); renderChips(); renderList(); refreshPanel(); });
    box.addEventListener('change', (e) => { const s = e.target.closest('[data-p]'); if (!s) return; F[s.dataset.p] = +s.value; apply(); refreshPanel(); });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-range]'); if (!b) return;
      const [a, z] = b.dataset.range.split(',').map(Number); F.pmin = a; F.pmax = z; apply(); refreshPanel();
    });
    return box;
  }

  function bedsPanel() {
    const box = document.createElement('div');
    box.className = 'mpanel__body';
    const opts = [['0', 'Studio'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5+']];
    box.innerHTML = `
      <div class="mbeds">${opts.map(([v, l]) => `<button type="button" data-bed="${v}" class="${F.beds.has(v) ? 'is-on' : ''}" aria-pressed="${F.beds.has(v)}">${l}</button>`).join('')}</div>
      <p class="mpanel__note">Choose one or more. Offices and shops have no bedrooms and are hidden while this is set.</p>
      <div class="mpanel__foot"><button type="button" data-clear="beds">Clear</button><button type="button" class="is-main" data-close-panel>Done</button></div>`;
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-bed]'); if (!b) return;
      F.beds.has(b.dataset.bed) ? F.beds.delete(b.dataset.bed) : F.beds.add(b.dataset.bed);
      apply(); refreshPanel();
    });
    return box;
  }

  function summary(key) {
    if (key === 'layers') return '';
    if (key === 'price') {
      const ord = F.sort === 'asc' ? 'Min < Max' : F.sort === 'desc' ? 'Max > Min' : '';
      if (!F.pmin && !F.pmax) return ord;
      return F.pmin && F.pmax ? `${money(F.pmin)} – ${money(F.pmax)}` : F.pmin ? `${money(F.pmin)}+` : `Up to ${money(F.pmax)}`;
    }
    if (key === 'st' && sameSet(F.st, DEFAULT_ST)) return '';
    const s = F[key]; if (!s || !s.size) return '';
    if (s.size > 1) return String(s.size);
    const v = [...s][0];
    if (key === 'beds') return v === '0' ? 'Studio' : v === '5' ? '5+ bed' : `${v} bed`;
    if (key === 'ho') return v === 'ready' ? 'Ready' : v === 'tba' ? 'TBA' : v;
    if (key === 'pay') return (PAY_OPTS.find((o) => o[0] === v) || [, v])[1].replace(' payment plan', '').replace('Down payment ', '').replace(' or less', '');
    if (key === 'type') return TYPE_LABEL[v] || v;
    if (key === 'st') return STATUS_LABEL[v] || v;
    return v;
  }

  function renderTop() {
    const cu = $('[data-top-cur]'); if (cu) cu.textContent = S().curNow ? S().curNow() : 'AED';
    const u = $('[data-top-unit-label]'); if (u) u.innerHTML = S().prefs && S().prefs.unit === 'm2' ? 'm<sup>2</sup>' : 'sq ft';
    const sv = $('[data-top-saved]'); if (sv) { const n = S().saved ? S().saved.size : 0; sv.classList.toggle('is-on', F.saved); sv.setAttribute('aria-pressed', String(F.saved)); sv.querySelector('em').textContent = n ? n : ''; }
    const ls = $('[data-top-list]'); if (ls) { ls.classList.toggle('is-on', listOpen); ls.setAttribute('aria-checked', String(listOpen)); const nm = $('[data-view-name]', ls); if (nm) nm.textContent = listOpen ? 'Projects' : 'Map'; }
    // Share: with saved projects it shares that list (a link that opens just those on the map);
    // with nothing saved it shares the map as it is.
    const sh = $('.mtop [data-share]');
    if (sh) {
      const ids = S().saved ? [...S().saved] : [];
      const lbl = sh.querySelector('span');
      if (ids.length) {
        const u = new URL(location.pathname, location.origin); u.searchParams.set('ids', ids.join('.'));
        const view = new URLSearchParams(location.search).get('view'); if (view) u.searchParams.set('view', view);
        sh.dataset.shareUrl = u.href;
        sh.dataset.shareTitle = `My property shortlist (${ids.length} ${ids.length === 1 ? 'project' : 'projects'})`;
        if (lbl) lbl.textContent = `Share saved (${ids.length})`;
      } else {
        delete sh.dataset.shareUrl; sh.dataset.shareTitle = 'Dubai off-plan map';
        if (lbl) lbl.textContent = 'Share';
      }
    }
    const tag = $('[data-shared-tag]');
    if (tag) { tag.hidden = !F.ids.size; const n = tag.querySelector('b'); if (n) n.textContent = F.ids.size; }
  }
  function renderChips() {
    renderTop();
    document.querySelectorAll('.mbar__chips [data-menu]').forEach((b) => {
      const k = b.dataset.menu, s = summary(k);
      b.classList.toggle('is-active', !!s);
      b.querySelector('span').textContent = s ? `${MENUS[k].label}: ${s}` : MENUS[k].label;
      // District and Developer show how many there are in the whole catalogue.
      if (k === 'area' || k === 'dev') {
        let n = b.querySelector('.mchip__n');
        if (!n) { n = document.createElement('b'); n.className = 'mchip__n'; b.appendChild(n); }
        const get = k === 'area' ? (p) => p.a || p.r : (p) => p.dv;
        const seen = new Set(); data.forEach((p) => { const v = get(p); if (v && !(k === 'area' && UAE_R.includes(v))) seen.add(v); }); // whole catalogue
        n.textContent = seen.size.toLocaleString(); n.hidden = !!s || !seen.size;
      }
    });
    const any = F.ai || F.q || F.pmin || F.pmax || LIST_KEYS.some((k) => (k === 'st' ? !sameSet(F.st, DEFAULT_ST) : F[k].size));
    $('[data-map-reset]').hidden = !any;
  }

  /* ------------------------------------------------------------ panel popover */
  let openKey = null;
  const panel = () => $('[data-map-panel]');
  function showPanel(key, btn) {
    if (openKey === key) return hidePanel();
    openKey = key;
    const pn = panel();
    pn.classList.toggle('mpanel--layers', key === 'layers'); // compact Layers menu (30 Nov 2026)
    pn.innerHTML = `<div class="mpanel__head"><strong>${esc(MENUS[key].label)}</strong></div>`;
    pn.appendChild(MENUS[key].panel());
    // Desktop (30 Nov 2026): no Clear / Done row; Clear sits top right, level with the menu's title. A click outside closes it.
    { const fc = pn.querySelector('.mpanel__foot [data-clear]'); if (fc) { const hc = fc.cloneNode(true); hc.className = 'mpanel__hclear'; pn.querySelector('.mpanel__head').appendChild(hc); } }
    pn.hidden = false;
    document.querySelectorAll('[data-menu]').forEach((b) => b.setAttribute('aria-expanded', String(b === btn)));
    // The panel drops down under its chip, only as tall as its content (desktop and phones).
    const r = btn.getBoundingClientRect(), host = $('.mapapp').getBoundingClientRect();
    pn.style.top = `${r.bottom - host.top + 8}px`;
    // Use the room left below the button, so the list never shrinks to one row on short screens.
    if (matchMedia('(min-width: 52.01rem)').matches) pn.style.maxHeight = `${Math.max(260, Math.min(560, host.bottom - r.bottom - 20))}px`;
    else pn.style.maxHeight = `${Math.max(200, Math.min(innerHeight, host.bottom) - r.bottom - 16)}px`; // phones too: drops down under its button (29 Nov 2026)
    pn.style.left = `${Math.max(8, Math.min(r.left - host.left, host.width - pn.offsetWidth - 8))}px`;
    const f = pn.querySelector('.mpanel__find'); if (f && matchMedia('(hover: hover)').matches) f.focus({ preventScroll: true });
    // Reopened with choices already ticked: start the list at the first ticked one, not at the top.
    const ul = pn.querySelector('.mcheck');
    const last = ul && lastTick[key] != null && [...ul.querySelectorAll('input')].find((i) => i.value === lastTick[key]);
    const on = ul && (last || ul.querySelector('input:checked'));
    if (on && ul.scrollHeight > ul.clientHeight) {
      const li = on.closest('li'); ul.scrollTop = Math.max(0, li.offsetTop - ul.offsetTop - ul.clientHeight / 2 + li.offsetHeight / 2);
    }
  }
  function refreshPanel() {
    if (!openKey) return;
    const pn = panel(), old = pn.querySelector('.mpanel__body'), scroll = old && (old.querySelector('.mcheck') || old).scrollTop;
    const find = old && old.querySelector('.mpanel__find'), term = find && find.value;
    const fresh = MENUS[openKey].panel(); old.replaceWith(fresh);
    const f2 = fresh.querySelector('.mpanel__find'); if (f2 && term) { f2.value = term; f2.dispatchEvent(new Event('input')); }
    const list = fresh.querySelector('.mcheck') || fresh; list.scrollTop = scroll || 0;
  }
  function hidePanel() {
    openKey = null; panel().hidden = true;
    document.querySelectorAll('[data-menu]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }

  // Side-list card (Reelly-style): photo with status + handover pills, developer logo, name,
  // "District · by Developer", then "Price from" and "Payment plan".
  const SS_LABEL = { 'Presale (EOI)': 'EOI', 'Out of Stock': 'Sold out' };
  function cardHTML(p) {
    const logo = logos[p.dv], own = logo && /assets\/img\/devs\//.test(logo);
    const extra = cards[p.id] || [];
    const ho = p.st === 'ready' ? 'Ready' : extra[0] || (p.y ? String(p.y) : 'TBA');
    const v = pay[p.id], split = v && v[3] ? (v[3] === '100/0' ? '100%' : `${v[3]}%`) : null;
    const price = p.p1 ? (S().moneyFull ? S().moneyFull(p.p1) : `AED ${Math.round(p.p1).toLocaleString('en-US')}`) : 'On request';
    const on = S().isSaved && S().isSaved(p.id);
    return `
      <button type="button" class="mcard${p.ss === 'Out of Stock' ? ' mcard--sold' : ''}" data-id="${p.id}">
        <span class="mcard__img">
          ${p.img ? `<img src="${esc(IMG(p.img, 480, 300))}" data-full="${esc(p.img)}" alt="" loading="lazy" decoding="async">` : ''}
          <span class="mcard__save${on ? ' is-on' : ''}" data-save="${p.id}" role="button" tabindex="0" aria-pressed="${!!on}" aria-label="Save ${esc(p.n)}">${S().HEART_SVG || '♥'}</span>
          <span class="mcard__pills"><i>${esc(SS_LABEL[p.ss] || p.ss || '')}</i><i>${esc(ho)}</i></span>
          ${logo ? `<span class="mcard__logo${own ? ' mcard__logo--dark' : ''}"><img src="${esc(logo)}" alt="" loading="lazy" decoding="async"></span>` : ''}
        </span>
        <span class="mcard__txt">
          <b>${esc(p.n)}</b>
          <small>${esc([p.a || p.r, p.dv ? 'by ' + p.dv : ''].filter(Boolean).join(' \u2022 '))}</small>
          <span class="mcard__nums">
            <span><small>Price from</small><strong>${esc(price)}</strong></span>
            ${split ? `<span class="mcard__plan"><small>Payment plan</small><strong>${esc(split)}${extra[1] ? `<i class="mcard__info" role="button" tabindex="0" data-tip="${esc(extra[1])}" aria-label="Payment plan: ${esc(extra[1])}"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 9v4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="10" cy="6.4" r="1" fill="currentColor"/></svg></i>` : ''}</strong></span>` : ''}
          </span>
        </span>
      </button>`;
  }

  /* ---------------------------------------------------------------- the list */
  // Projects inside the visible part of the map, newest first.
  function renderList() {
    const el = $('[data-map-list]'); if (!listOpen || !el) return;
    const b = map.getBounds();
    // Saved / shared: the list holds the whole selection and does not change as the map moves.
    const fixed = F.saved || F.ids.size > 0;
    // Price order chosen in the Price menu (29 Nov 2026): lowest or highest starting price first; projects without a price go last.
    const byPrice = F.sort ? (a, z) => (F.sort === 'asc' ? (a.p1 || 9e15) - (z.p1 || 9e15) : (z.p1 || 0) - (a.p1 || 0)) : null;
    const inView = data.filter((p) => test(p) && (fixed || b.contains([p.la, p.lo]))).sort((a, z) => (!fixed && ((z.id === focusId) - (a.id === focusId))) || (byPrice ? byPrice(a, z) : 0) || z.id - a.id);
    const shown = inView.slice(0, 60);
    const sig = (fixed ? 'f:' : 'v:') + shown.map((p) => p.id).join('.') + ':' + (S().curNow ? S().curNow() : '');
    if (fixed && el.dataset.sig === sig) { markFocus(); return; } // same selection: keep the list (and its scroll) as it is
    el.dataset.sig = sig;
    $('[data-map-list-count]').textContent = fixed
      ? `${inView.length.toLocaleString()} ${F.saved ? 'saved' : 'shared'} ${inView.length === 1 ? 'project' : 'projects'}`
      : `${inView.length.toLocaleString()} in this area`;
    // Buy map on phones shows the whole count here too ("… of 1,258 projects"); hidden elsewhere by CSS.
    // The chosen district(s) named above the count, else the developer(s) or the search (29 Nov 2026).
    const named = F.area.size ? [...F.area] : F.dev.size ? [...F.dev] : F.aiLabel ? [F.aiLabel.replace(/^by\s+/i, '')] : [];
    if (!fixed && named.length) {
      const ar = named.map((a) => a.replace(/\u00a0/g, ' '));
      const nm = document.createElement('em'); nm.className = 'mlist__area';
      nm.textContent = ar.length <= 2 ? ar.join(' · ') : `${ar.slice(0, 2).join(' · ')} +${ar.length - 2}`;
      $('[data-map-list-count]').prepend(nm);
    }
    if (!fixed) { const of = document.createElement('span'); of.className = 'mlist__of'; of.textContent = `, of ${totalShown.toLocaleString()} ${totalShown === 1 ? 'project' : 'projects'}` + (soldShown ? '. ' : ''); if (soldShown) { const so = document.createElement('span'); so.className = 'mlist__sold'; so.textContent = `(${soldShown.toLocaleString()} Sold out)`; of.appendChild(so); } /* sold-out count, 30 Nov 2026 */ $('[data-map-list-count]').appendChild(of); }
    // 1–3 projects: a narrow one-card-wide list; 4 or more: the wide two-column list.
    const narrow = inView.length <= 3, app = $('.mapapp');
    if (app.classList.contains('is-narrow') !== narrow) {
      app.classList.toggle('is-narrow', narrow);
      setTimeout(() => map.invalidateSize({ pan: false }), 270); // no re-centre, so no list re-render loop
    }
    if (!fixed && focusId != null && shown[0] && shown[0].id === focusId) el.scrollTop = 0;
    el.innerHTML = shown.map(cardHTML).join('') + (inView.length > shown.length ? `<p class="mlist__more">Zoom in to see the other ${(inView.length - shown.length).toLocaleString()}.</p>` : '');
    markFocus();
    sizeList();
  }
  function toggleList(on) {
    listOpen = on ?? !listOpen;
    $('.mapapp').classList.toggle('is-list', listOpen);
    document.querySelectorAll('[data-map-list-toggle]').forEach((b) => b.setAttribute('aria-pressed', String(listOpen)));
    renderTop();
    const tab = $('[data-map-list-tab]');
    if (tab) { tab.setAttribute('aria-expanded', String(listOpen)); tab.setAttribute('aria-label', listOpen ? 'Hide project list' : 'Show project list'); tab.querySelector('span').textContent = listOpen ? 'Hide list' : 'Show list'; }
    if (listOpen) renderList(); // cards first, so the list opens straight to its real height
    setTimeout(() => { map.invalidateSize(); renderList(); }, 260);
    setTimeout(() => { const h = $('.mzoom-hint'); if (h) placeMid(h, map.getContainer()); }, 330); // re-centred once the list has slid
    sizeList();
  }

  /* Desktop: swipe the side list to the right to hide it (29 Nov 2026) - drag it with the mouse, a finger or
     pen, or a sideways two-finger swipe on a trackpad. A 50px strip just left of the list starts the same
     drag; a plain click there still reaches the map underneath. */
  function listSwipe() {
    const stage = $('.mstage'), list = $('.mlist'), tab = $('[data-map-list-tab]'); if (!stage || !list) return;
    const strip = document.createElement('div'); strip.className = 'mlist-swipe'; strip.setAttribute('aria-hidden', 'true'); stage.appendChild(strip);
    const wide = () => !phone.matches && listOpen;
    // move the list (and the Hide list tab with it) by dx px; dx null = back to normal
    const follow = (dx) => {
      const on = dx != null;
      list.classList.toggle('is-swiping', on); if (tab) tab.classList.toggle('is-swiping', on);
      list.style.transform = on ? `translateX(${dx}px)` : '';
      if (tab) tab.style.transform = on ? `translate(${dx}px, -50%)` : '';
    };
    // let go: past a quarter of the list (or a quick flick) it slides out and hides, otherwise it slides back
    const finish = (dx, fast) => {
      const w = list.offsetWidth;
      list.classList.remove('is-swiping'); if (tab) tab.classList.remove('is-swiping');
      if (dx > w * 0.25 || (fast && dx > 30)) {
        list.style.transform = `translateX(${w}px)`; if (tab) tab.style.transform = `translate(${w}px, -50%)`;
        setTimeout(() => { list.classList.add('is-swiping'); if (tab) tab.classList.add('is-swiping'); toggleList(false); requestAnimationFrame(() => follow(null)); }, 300);
      } else follow(null);
    };
    let st = null;
    const move = (e) => {
      if (!st) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.on) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (dx <= 0 || Math.abs(dy) > Math.abs(dx)) { st = null; return; } // up/down: the list scrolls as usual
        st.on = true;
      }
      st.dx = Math.max(0, dx); st.v = st.dx / Math.max(1, Date.now() - st.t); follow(st.dx); e.preventDefault();
    };
    const up = (e) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      const s0 = st; st = null; if (!s0) return;
      if (!s0.on) {
        // a plain click on the strip: hand it to whatever is under it (the map, a pin)
        if (s0.strip && e.type === 'pointerup') { strip.style.pointerEvents = 'none'; const t = document.elementFromPoint(e.clientX, e.clientY); strip.style.pointerEvents = '';
          if (t) ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((type) => t.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, view: window }))); }
        return;
      }
      finish(s0.dx, (s0.v || 0) > 0.6);
      // the click that ends a drag must not open a project card
      const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, true), 60);
    };
    const down = (e) => {
      if (!wide() || e.button > 0 || st) return;
      if (e.target.closest && e.target.closest('input, select, textarea, button.mlist__hide')) return;
      if (e.pointerType === 'mouse') e.preventDefault(); // no text selection or picture dragging while swiping
      st = { x: e.clientX, y: e.clientY, t: Date.now(), dx: 0, on: false, strip: e.currentTarget === strip };
      addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    };
    [list, strip].forEach((el) => el.addEventListener('pointerdown', down));
    list.addEventListener('dragstart', (e) => e.preventDefault()); // pictures in the cards: no browser drag
    // trackpad: two fingers sideways to the right over the list (or the strip); the list follows, then hides or comes back
    let acc = 0, idle = 0;
    const wheel = (e) => {
      if (!wide() || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault(); // not the browser's back/forward swipe
      acc = Math.max(0, acc - e.deltaX); follow(acc);
      clearTimeout(idle); idle = setTimeout(() => { const d = acc; acc = 0; finish(d, false); }, 140);
    };
    list.addEventListener('wheel', wheel, { passive: false }); strip.addEventListener('wheel', wheel, { passive: false });

    // List hidden: a 150px band along the right edge; swiping left there (finger, mouse or trackpad) brings the
    // list back (on Android this edge swipe would otherwise go back a page). A plain tap still reaches the map.
    const edge = document.createElement('div'); edge.className = 'mlist-edge'; edge.setAttribute('aria-hidden', 'true'); stage.appendChild(edge);
    const shut = () => !phone.matches && !listOpen;
    let es = null;
    const emove = (e) => {
      if (!es) return;
      const dx = e.clientX - es.x, dy = e.clientY - es.y;
      if (!es.on) { if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return; if (dx >= 0 || Math.abs(dy) > Math.abs(dx)) { es.cancel = true; return; } es.on = true; }
      es.dx = Math.min(0, dx); e.preventDefault();
    };
    const eup = (e) => {
      removeEventListener('pointermove', emove); removeEventListener('pointerup', eup); removeEventListener('pointercancel', eup);
      const s0 = es; es = null; if (!s0) return;
      if (s0.on) { if (s0.dx < -40) toggleList(true); return; }
      if (!s0.cancel && e.type === 'pointerup') { edge.style.pointerEvents = 'none'; const t = document.elementFromPoint(e.clientX, e.clientY); edge.style.pointerEvents = '';
        if (t) ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((type) => t.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, view: window }))); }
    };
    edge.addEventListener('pointerdown', (e) => {
      if (!shut() || e.button > 0) return;
      if (e.pointerType === 'mouse') e.preventDefault();
      es = { x: e.clientX, y: e.clientY, dx: 0, on: false };
      addEventListener('pointermove', emove, { passive: false }); addEventListener('pointerup', eup); addEventListener('pointercancel', eup);
    });
    let eacc = 0, eidle = 0;
    edge.addEventListener('wheel', (e) => {
      if (!shut() || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault(); eacc += e.deltaX;
      clearTimeout(eidle); eidle = setTimeout(() => { eacc = 0; }, 160);
      if (eacc > 60) { eacc = 0; toggleList(true); }
    }, { passive: false });
  }

  /* ---------------------------------------------------------------- phones: list size and top menu */
  const phone = matchMedia('(max-width: 52rem)');
  let rows = 1; // rows of cards when the list is open on a phone: 1 (2 projects) or 2 (4 projects)
  // Height of the open list on a phone: its header plus exactly 1 or 2 rows of cards.
  function sizeList() {
    const stage = $('.mstage'), app = $('.mapapp'); if (!stage) return;
    const ctl = $('[data-map-list-ctl]'), st = listOpen ? rows : 0;
    if (ctl) {
      // Closing: the Show list button waits until the list has slid down, instead of popping up first.
      if (st === 0 && ctl.dataset.rows && ctl.dataset.rows !== '0') { ctl.classList.add('is-wait'); clearTimeout(sizeList.t); sizeList.t = setTimeout(() => ctl.classList.remove('is-wait'), 260); }
      ctl.dataset.rows = String(st);
      const less = $('[data-rows-less] span', ctl), more = $('[data-rows-more] span', ctl);
      if (less) less.textContent = st === 2 ? 'Less' : 'Hide list';
      if (more) more.textContent = st === 0 ? 'Show list' : 'More';
    }
    app.classList.toggle('is-rows2', listOpen && rows === 2);
    if (!phone.matches || !listOpen) { stage.style.removeProperty('--mlh'); return; }
    stage.style.setProperty('--mlh', heightFor(rows) + 'px');
  }
  // Height of the phone list showing n rows of cards (header + n rows), capped below the top menu.
  function heightFor(n) {
    const stage = $('.mstage'); if (!n || !stage) return 0;
    const head = $('.mlist__head'), card = $('.mlist__body .mcard'), body = $('.mlist__body');
    const cs = body ? getComputedStyle(body) : null;
    // The last card height seen is kept, so opening the list goes straight to its final height (no second hop).
    if (card && card.offsetHeight) heightFor.cardH = card.offsetHeight;
    const cardH = heightFor.cardH || (card ? card.offsetHeight : 250), gap = cs ? parseFloat(cs.rowGap) || 11 : 11, pad = cs ? parseFloat(cs.paddingTop) || 11 : 11;
    const want = (head ? head.offsetHeight : 46) + pad + n * cardH + (n - 1) * gap + pad;
    return Math.min(want, stage.offsetHeight - 56);
  }
  // Phones: the open list is a sliding sheet. Drag its grab line (or header) up or down and it settles
  // on the nearest of the same three sizes as before: hidden, one row (2 projects), two rows (4).
  // A quick flick goes one step in that direction; a tap on the line switches between 1 and 2 rows.
  // Phones: both map menus slide with the finger.
  //  - The project list (bottom): drag its grab line or header, or swipe up on "Show list" when it is
  //    hidden. It settles on the nearest of hidden, one row (2 projects) or two rows (4); a quick flick
  //    goes one step that way. A tap on the grab line switches between 2 and 4; "Show list" still opens
  //    on a tap too.
  //  - The top menu (count, search, filters): swipe up on its tab to slide it away, down to bring it back.
  //    A tap still toggles it.
  const drag = (el, { start, move, end, tap }) => {
    let d = null;
    el.addEventListener('pointerdown', (e) => {
      if (!phone.matches || (e.button != null && e.button > 0)) return;
      d = { y: e.clientY, lastY: e.clientY, lastT: performance.now(), vy: 0, moved: false, id: e.pointerId, tgt: e.target };
    });
    addEventListener('pointermove', (e) => {
      if (!d || e.pointerId !== d.id) return;
      const dy = e.clientY - d.y; if (!d.moved && Math.abs(dy) < 6) return;
      if (!d.moved) { if (start(d) === false) { d = null; return; } d.moved = true; $('.mapapp').classList.add('is-dragging'); }
      const now = performance.now(); d.vy = (e.clientY - d.lastY) / Math.max(1, now - d.lastT); d.lastY = e.clientY; d.lastT = now;
      move(dy, d); if (e.cancelable) e.preventDefault();
    }, { passive: false });
    const up = (e) => {
      if (!d || e.pointerId !== d.id) return;
      const was = d; d = null; $('.mapapp').classList.remove('is-dragging');
      if (!was.moved) { if (tap) tap(was); return; }
      el._dragged = Date.now(); end(was);
    };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    el.addEventListener('touchmove', (e) => { if (d && d.moved && e.cancelable) e.preventDefault(); }, { passive: false });
  };
  const justDragged = (el) => el && el._dragged && Date.now() - el._dragged < 400;
  function sheetDrag() {
    const sheet = $('.mlist'), stage = $('.mstage'), ctl = $('[data-map-list-ctl]'); if (!sheet || !stage || $('.mlist__grab', sheet)) return;
    const grab = document.createElement('div'); grab.className = 'mlist__grab'; grab.setAttribute('aria-hidden', 'true');
    sheet.prepend(grab);
    const settle = (d) => {
      const h = sheet.offsetHeight, stops = [0, heightFor(1), heightFor(2)];
      let n = stops.reduce((best, v, i) => (Math.abs(v - h) < Math.abs(stops[best] - h) ? i : best), 0);
      const from = d.from; // rows when the drag began (0 = hidden)
      if (Math.abs(d.vy) > 0.5) n = d.vy > 0 ? Math.max(0, from - 1) : Math.min(2, from + 1); // a flick: one step that way
      setRows(n);
    };
    const follow = (dy, d) => stage.style.setProperty('--mlh', Math.max(0, Math.min(stage.offsetHeight - 56, d.h - dy)) + 'px');
    const onSheet = { start: (d) => { if (!listOpen || d.tgt.closest('button, a, input')) return false; d.from = rows; d.h = sheet.offsetHeight; }, move: follow, end: settle, tap: (d) => { if (d.tgt.closest('.mlist__grab')) setRows(rows === 1 ? 2 : 1); } };
    drag(grab, onSheet);
    if ($('.mlist__head', sheet)) drag($('.mlist__head', sheet), onSheet);
    // Hidden list: swipe up on "Show list" pulls it up under the finger.
    if (ctl) drag(ctl, {
      start: (d) => { if (listOpen) return false; d.from = 0; d.h = 0; rows = 1; toggleList(true); },
      move: (dy, d) => follow(Math.min(0, dy), d),
      end: settle,
    });
  }
  function topDrag() {
    const tab = $('[data-map-top-toggle]'), top = $('.mtop'), bar = $('.mbar'), app = $('.mapapp'); if (!tab || !top) return;
    drag(tab, {
      start: (d) => { d.H = top.offsetHeight + (bar ? bar.offsetHeight : 0); d.shown = !app.classList.contains('is-topless'); app.style.setProperty('--toph', d.H + 'px'); },
      move: (dy, d) => { const m = d.shown ? Math.max(-d.H, Math.min(0, dy)) : Math.max(-d.H, Math.min(0, -d.H + dy)); top.style.marginTop = m + 'px'; d.m = m; },
      end: (d) => {
        let show = (d.m ?? 0) > -d.H / 2;
        if (Math.abs(d.vy) > 0.5) show = d.vy > 0;
        top.style.marginTop = ''; setTop(show);
      },
    });
  }
  function setRows(n) {
    if (n <= 0) { if (listOpen) toggleList(false); else sizeList(); return; }
    rows = Math.min(2, n);
    if (!listOpen) toggleList(true); else { sizeList(); setTimeout(() => map.invalidateSize({ pan: false }), 260); }
  }
  function setTop(show) {
    const app = $('.mapapp'), b = $('[data-map-top-toggle]'); if (!app) return;
    const t = $('.mtop'), br = $('.mbar'); if (t && !show && !app.classList.contains('is-topless')) app.style.setProperty('--toph', t.offsetHeight + (br ? br.offsetHeight : 0) + 'px'); // how far it slides
    app.classList.toggle('is-topless', !show);
    if (b) { b.setAttribute('aria-expanded', String(show)); b.setAttribute('aria-label', show ? 'Hide the top menu' : 'Show the top menu'); $('span', b).textContent = show ? 'Hide menu' : 'Show menu'; }
    if (!show) hidePanel();
    setTimeout(() => { map.invalidateSize({ pan: false }); sizeList(); }, 30);
    setTimeout(() => { map.invalidateSize({ pan: false }); sizeList(); }, 320); // after the slide
  }

  /* ---------------------------------------------------------------- AI search */
  // Turn what the search understood ({loc, dev, type, beds, pmin, pmax, status, year, sold}) into the
  // map's own filters. Returns short labels of what was applied.
  function aiLabels(f) {
    const labels = [];
    if (f.loc) labels.push(String(f.loc));
    if (f.dev) {
      const n = norm(f.dev); const d = data.find((p) => p.dv && norm(p.dv).includes(n));
      labels.push(`by ${d ? d.dv : f.dev}`);
    }
    if (f.type) labels.push(TYPE_LABEL[f.type] || f.type);
    if (f.beds !== undefined) labels.push(f.beds === '0' ? 'Studio' : `${f.beds}${f.beds === '5' ? '+' : ''} bed`);
    if (f.pmin) labels.push(`from AED ${money(+f.pmin)}`);
    if (f.pmax) labels.push(`up to AED ${money(+f.pmax)}`);
    if (f.year) labels.push(`keys by ${f.year}`);
    else if (f.status === 'ready') labels.push('Ready');
    else if (f.status === 'offplan') labels.push('Off-plan');
    return labels;
  }
  // A search handed over in the address (from the catalogue): the same rule as the catalogue, all countries.
  function adoptAI() {
    if (!F.ai) return;
    F.st = new Set(F.ai.sold ? STATUS_ORDER : DEFAULT_ST); F.c = 'All';
    if (!F.aiLabel) F.aiLabel = aiLabels(F.ai).join(' · ');
    const hint = $('[data-map-ai-hint]'); if (hint) hint.hidden = true; // no 'Searching for' label (29 Nov 2026)
  }
  function applyAI(f, text) {
    const labels = [];
    F.q = ''; F.reg = new Set(); F.area = new Set(); F.dev = new Set(); F.type = new Set(); F.beds = new Set(); F.ho = new Set(); F.pay = new Set();
    F.pmin = 0; F.pmax = 0; F.saved = false; F.ids = new Set();
    // Statuses: the sentence decides (sold-out only when asked), as in the catalogue.
    F.st = new Set(f.sold ? STATUS_ORDER : DEFAULT_ST);
    // Every country, like the catalogue (a few developers also build abroad); the map still frames the main group.
    F.c = 'All';
    if (f.loc) labels.push(String(f.loc));
    if (f.dev) {
      const n = norm(f.dev); const d = data.find((p) => p.dv && norm(p.dv).includes(n));
      labels.push(`by ${d ? d.dv : f.dev}`);
    }
    if (f.type) labels.push(TYPE_LABEL[f.type] || f.type);
    if (f.beds !== undefined) labels.push(f.beds === '0' ? 'Studio' : `${f.beds}${f.beds === '5' ? '+' : ''} bed`);
    if (f.pmin) labels.push(`from AED ${money(+f.pmin)}`);
    if (f.pmax) labels.push(`up to AED ${money(+f.pmax)}`);
    if (f.year) labels.push(`keys by ${f.year}`);
    else if (f.status === 'ready') labels.push('Ready');
    else if (f.status === 'offplan') labels.push('Off-plan');
    if (labels.length) { F.ai = { ...f }; F.aiLabel = labels.join(' · '); } else { F.ai = null; F.aiLabel = ''; F.q = text; }
    hidePanel(); apply(true);
    return labels;
  }

  /* Buy's Map/Catalogue switch (buy-view.js): what the map is showing, so the catalogue can show the same. */
  window.ObelumMap = {
    leaflet: () => map, comm: () => commLayer,
    // any filter beyond the default map (all UAE projects on sale)
    active: () => {
      const lists = ['reg', 'area', 'dev', 'pay', 'ho', 'type', 'beds'].some((k) => F[k].size);
      const scope = !F.ai && (F.c !== 'United Arab Emirates' || !sameSet(F.st, DEFAULT_ST)); // set by hand (an AI search sets them itself)
      return !!(F.ai || F.q || F.saved || F.ids.size || F.pmin || F.pmax || lists || scope);
    },
    // only the catalogue's own search, unchanged (as handed over from the catalogue)
    onlyAI: () => !!F.ai && !(F.q || F.saved || F.ids.size || F.pmin || F.pmax || ['reg', 'area', 'dev', 'pay', 'ho', 'type', 'beds'].some((k) => F[k].size)),
    ai: () => (F.ai ? { ...F.ai } : null),
    ids: () => data.filter((p) => test(p)).map((p) => String(p.id)),
    label: () => {
      const parts = [];
      if (F.saved) parts.push('Saved');
      if (F.ids.size && !F.saved) parts.push('Shared selection');
      if (F.aiLabel) parts.push(F.aiLabel);
      if (F.q) parts.push(`"${F.q}"`);
      Object.keys(MENUS).forEach((k) => { if (MENUS[k].top) return; const v = summary(k); if (v) parts.push(`${MENUS[k].label}: ${v}`); });
      return parts.join(' · ');
    },
  };

  /* ------------------------------------------------------- community outlines */
  // Coloured community areas with their outline and name (29 Nov 2026, like GenieMap). Shown only on the map:
  // for the ticked districts, or for every community when "Dubai" or "Show all communities on the map" is ticked.
  // Tapping an area shows its projects in the list. Outlines: data/communities.json (249 Dubai communities — 49 more from Dubai Municipality's map on 30 Nov 2026, the airport and desert ones too —
  // from github.com/QWCIA/data, sub-areas merged, a few filled from github.com/tdaduy2104/dubai-geojson;
  // other emirates from Who's On First neighbourhoods (github.com/whosonfirst-data/whosonfirst-data-admin-ae)). Districts without an outline there just keep their pins.
  const AREA_ALIAS = {
    'dubai hills': 'Dubai Hills Estate', 'dubai south': 'Dubai South Residential District', 'dubai motor city': 'Uptown Motorcity',
    'maritime city': 'Dubai Maritime City', 'mina rashid': 'Al Mina', 'world of islands': 'World Islands', 'meydan nad al sheba 1': 'Meydan City',
    'mbr district 1': 'District One', 'mbr district 11 meydan south': 'District Eleven', 'damac suncity': 'Damac Sun City', 'damac riverside': 'Riverside',
    'al jaddaf waterfront': 'Al Jaddaf', 'dubai land residence complex': 'Dubailand Residence Complex', 'nadd al hamar': 'Nad Al Hamar',
    'nad al sheba gardens': 'Nad Al Sheba', 'safa park': 'Al Safa', 'saih shuaib': 'Saih Shuaib 1', 'zabeel 1 2': 'Zabeel', 'jumeirah second': 'Jumeirah',
    'dubai investments park': 'Dubai Investment Park', 'dubai international city': 'International City', 'green gate at dubai creek harbour': 'Dubai Creek Harbour',
    'dubai creek': 'Dubai Creek Harbour', 'azizi riviera at meydan one': 'Meydan One', 'jebel ali freezone extension': 'Jebel Ali Freezone',
    'hessyan first': 'Hessyan', 'beach front': 'Dubai Harbour', 'port de la mer': 'La Mer', 'dubai expo city': 'Expo City', 'al mamzar': 'Al Mamzar',
  };
  const SEA_RINGS = new Set(['World Islands', 'Dubai Islands']);
  const PASTEL = ['#F4A261', '#8AC27A', '#6FA8DC', '#C88FC4', '#E9C46A', '#5FB8A5', '#E07A5F', '#9D8EDB', '#BFCF5C', '#5DB4D0'];
  let comms = null, commLoad = null, commLayer = null;
  const nk = (s) => String(s || '').replace(/ /g, ' ').replace(/Н/g, 'H').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // Outside Dubai (29 Nov 2026): our district names that differ from the outline names, per emirate.
  const REG_ALIAS = {
    Sharjah: { 'muwaileh commercial': 'Muwailih', 'maryam island': 'Al Khan', 'al khan 2': 'Al Khan', 'al hamriya': 'Hamriya West', 'al mamzar 1': 'Al Khan', 'al rifa ah': "Al Rifa'a", 'al bedea': "Albade'i" },
    'Abu Dhabi': { 'reem island': 'Al Reem Island', 'al raha beach': 'Al Raha', 'al saadiyat island': 'Al Saadiyat Island' },
    Ajman: { 'al zorah city': 'Al Zawarah', 'al yasmeen': 'Yasmeen', 'al heliow': 'Al Helio', 'al nuaimia 1 2': 'Al Nuaimia' },
    'Umm al-Quwain': { 'al rawdah': 'Al Rowdah' },
    'Ras al-Khaimah': { 'rak central': 'Rak City', 'al hamra village': 'Al Jazeera Al Hamra', 'al jazeera al hamra industrial': 'Al Jazeera Al Hamra' },
  };
  // Each outline has an id: its name in Dubai, "Emirate|Name" elsewhere (names repeat between emirates).
  const fid = (f) => (f.properties.r && f.properties.r !== 'Dubai' ? f.properties.r + '|' : '') + f.properties.n;
  const commCache = new Map();
  function commOf(a, r) {
    r = r || 'Dubai';
    const ck = r + '|' + a;
    if (commCache.has(ck)) return commCache.get(ck);
    let hit = '';
    if (comms) {
      const by = comms._by[r] || {}, al = r === 'Dubai' ? AREA_ALIAS : REG_ALIAS[r] || {};
      const m = /^(.*?)\s*\((.*)\)\s*$/.exec(a);
      const c = [a].concat(m ? [m[1], m[2]] : []);
      c.slice().forEach((x) => c.push(x.replace(/^(dubai|the)\s+/i, ''), 'The ' + x, x.replace(/\s+\d+$/, '')));
      for (const x of c) {
        const k = nk(x);
        if (al[k] && by[nk(al[k])]) { hit = by[nk(al[k])]; break; }
        if (by[k]) { hit = by[k]; break; }
      }
      commCache.set(ck, hit);
    }
    return hit;
  }
  function loadComms() {
    if (!commLoad) commLoad = fetch('data/communities.json?v=5').then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (d) {
        d._by = {};
        d.features.forEach((f, i) => {
          f.properties.i = i; f.properties.r = f.properties.r || 'Dubai'; f.properties.id = fid(f);
          const by = d._by[f.properties.r] || (d._by[f.properties.r] = {});
          by[nk(f.properties.n)] = f.properties.id;
          const bare = f.properties.n.replace(/\s*\(.*\)\s*$/, ''); if (!by[nk(bare)]) by[nk(bare)] = f.properties.id;
        });
      }
      comms = d; return d;
    }).catch(() => null);
    return commLoad;
  }
  // The emirate of one of our districts (from its projects); an emirate's own name stands for all of it.
  const EMIRATES = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras al-Khaimah', 'Umm al-Quwain', 'Fujairah'];
  const areaReg = new Map();
  function regionOf(a) {
    if (!areaReg.size) data.forEach((p) => { if (p.a && !areaReg.has(p.a)) areaReg.set(p.a, p.r || 'Dubai'); });
    return areaReg.get(a) || 'Dubai';
  }
  function drawAreas() {
    if (!map) return;
    const areasOn = (window.ObelumAreas && window.ObelumAreas.on);
    if (!F.outl && !areasOn) { if (commLayer) { map.removeLayer(commLayer); commLayer = null; } updatePins(); return; } // Layers > Show Districts off: no district shapes or names, even for a chosen emirate or district (30 Nov 2026)
    loadComms().then((d) => {
      if (!d || (!F.outl && !areasOn)) return;
      const all2 = F.outl;
      const regs = new Set([...F.area].filter((a) => EMIRATES.includes(a))); // e.g. "Dubai" or "Abu Dhabi" ticked: all of it
      if (!F.area.size) F.reg.forEach((r) => regs.add(r)); // Emirate menu: all that emirate's districts
      const sel = new Set(); F.area.forEach((a) => { if (EMIRATES.includes(a)) return; const g = commOf(a, regionOf(a)); if (g) sel.add(g); });
      if (picked && picked.key === [...F.area].sort().join('|')) sel.add(picked.id);
      if (commLayer) { map.removeLayer(commLayer); commLayer = null; }
      // A district chosen: only that district is drawn (29 Nov 2026); none chosen: all of them (Show Districts).
      const chosen = sel.size || regs.size;
      const feats = areasOn ? d.features.filter((f) => f.properties.r === 'Dubai') : d.features.filter((f) => (chosen ? regs.has(f.properties.r) || sel.has(f.properties.id) : all2));
      if (!feats.length) { updatePins(); return; }
      if (!map.getPane('mcomm')) { const pn = map.createPane('mcomm', map.getPane('norotatePane') || undefined); pn.style.zIndex = 550; pn.style.pointerEvents = 'none'; }
      commLayer = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
        style: (f) => {
          const xs = areasOn && window.ObelumAreas.style(f); if (xs) return xs;
          const on = sel.has(f.properties.id);
          const col = PASTEL[f.properties.i % PASTEL.length];
          // The World and Dubai Islands (29 Nov 2026): the outline files have only one shape around all the islands, so it is drawn as a
          // light dashed ring with almost no fill, letting the real islands on the photo show through.
          if (SEA_RINGS.has(f.properties.id)) return { color: '#F7F5F1', weight: on ? 2 : 1.3, opacity: 0.85, dashArray: '3 7', lineCap: 'round', fillColor: col, fillOpacity: on ? 0.16 : 0.05 };
          return { color: col, weight: on ? 3 : 1.5, opacity: 1, fillColor: col, fillOpacity: on ? (phone.matches ? 0.6 : 0.27) : 0.42 }; // desktop: a chosen district gets lighter (15 points less), not darker (30 Nov 2026)
        },
        onEachFeature: (f, l) => {
          l.bindTooltip(esc(f.properties.n), { permanent: true, direction: 'center', className: 'mcomm-lbl' + (sel.has(f.properties.id) ? ' is-on' : ''), pane: 'mcomm' });
          l._lines = splitName(f.properties.n);
          l.on('click', (e) => { if (e.originalEvent) L.DomEvent.stopPropagation(e); if (window.ObelumAreas && window.ObelumAreas.click(f, l)) return; pickComm(f.properties.id, l); });
          l.on('mousemove', (e) => { if (window.ObelumAreas) window.ObelumAreas.hover(f, e); });
          l.on('mouseout', (e) => { if (window.ObelumAreas) window.ObelumAreas.hover(f, e, true); });
        },
      }).addTo(map);
      const ct = map.getContainer();
      ct.classList.toggle('mcomm-all', all2 || regs.size > 0);
      updatePins();
      fitLabels();
    });
  }
  // Names fit inside their own community (29 Nov 2026): the size follows the area on screen, so they grow as you
  // zoom in; a name that cannot fit even small is hidden until you zoom in. Long names go on two lines.
  function splitName(n) {
    const w = n.split(' '); if (w.length < 2 || n.length < 12) return [n];
    let best = [n], bl = n.length;
    for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '); const m = Math.max(a.length, b.length); if (m < bl) { bl = m; best = [a, b]; } }
    return best;
  }
  // Outer rings of a community as [lng, lat] lists, for "is this point inside it?".
  function ringsOf(l) {
    if (l._rg) return l._rg;
    const g = l.feature.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    return (l._rg = polys.map((pp) => {
      const r = pp[0]; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      r.forEach(([x, y]) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; });
      return { r, x0, x1, y0, y1 };
    }));
  }
  function inside(l, ll) {
    const x = ll.lng, y = ll.lat;
    return ringsOf(l).some(({ r, x0, x1, y0, y1 }) => {
      if (x < x0 || x > x1 || y < y0 || y > y1) return false;
      let c = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    });
  }
  // Names (29 Nov 2026): always the same, readable size. A community shows its name only when the name fits
  // inside the part of it you can see (on one line, or on two), so far away only the big ones are named and
  // the others appear as you zoom in. The name sits in the middle of that visible part.
  const LBL = 13, LBL_MIN = 11;
  let fitRAF = 0;
  function fitLabels() { cancelAnimationFrame(fitRAF); fitRAF = requestAnimationFrame(fitNow); }
  function fitNow() {
    if (!commLayer || !map) return;
    // Everything in screen pixels (works when the map is turned too); a margin keeps names off the edges and
    // clear of the buttons at the top and bottom of the map.
    const ps = map.getSize(), rc = map.getContainer().getBoundingClientRect();
    const X0 = Math.max(0, -rc.left) + 10, X1 = Math.min(ps.x, innerWidth - rc.left) - 10;
    const Y0 = Math.max(0, -rc.top) + 46, Y1 = Math.min(ps.y, innerHeight - rc.top) - 56;
    // Pins on screen (30 Nov 2026): a name is placed clear of them where it can be.
    const pinR = cluster && map.hasLayer(cluster) ? [...map.getContainer().querySelectorAll('.leaflet-marker-pane .leaflet-marker-icon')].map((e) => { const r = e.getBoundingClientRect(); return [r.left - rc.left - 4, r.top - rc.top - 4, r.right - rc.left + 4, r.bottom - rc.top + 4]; }).filter((r) => r[2] > r[0]) : [];
    const onPin = (x, y) => pinR.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]);
    let avoid = true;
    commLayer.eachLayer((l) => {
      const t = l.getTooltip && l.getTooltip(); const el = t && t.getElement && t.getElement(); if (!el) return;
      const hide = () => { el.style.display = 'none'; };
      const lb = l.getBounds();
      const pts = [lb.getNorthWest(), lb.getNorthEast(), lb.getSouthWest(), lb.getSouthEast()].map((q) => map.latLngToContainerPoint(q));
      const x0 = Math.max(X0, Math.min(...pts.map((q) => q.x))), x1 = Math.min(X1, Math.max(...pts.map((q) => q.x)));
      const y0 = Math.max(Y0, Math.min(...pts.map((q) => q.y))), y1 = Math.min(Y1, Math.max(...pts.map((q) => q.y)));
      const ibW = x1 - x0, ibH = y1 - y0;
      const n = l.feature.properties.n, two = l._lines;
      const need = (lines, fs) => [Math.max(...lines.map((x) => x.length)) * fs * 0.92 + 12, lines.length * fs * 1.3 + 2];
      const sm = need(two.length > 1 ? two : [n], LBL_MIN);
      if (Math.max(ibW, ibH) < Math.min(sm[0], need([n], LBL_MIN)[0]) * 0.7 || Math.min(ibW, ibH) < sm[1] * 0.6) return hide(); // far too small: no maths
      // A grid over the visible part: which cells are inside the community.
      const C = 16, R = 16, cw = ibW / C, chh = ibH / R, B = [];
      const cell = (r, c) => map.containerPointToLatLng([x0 + cw * (c + 0.5), y0 + chh * (r + 0.5)]);
      for (let r = 0; r < R; r++) { B.push([]); for (let c = 0; c < C; c++) B[r].push(inside(l, cell(r, c))); }
      const cnt = (r, c, dr, dc) => { let k = 0; r += dr; c += dc; while (r >= 0 && r < R && c >= 0 && c < C && B[r][c]) { k++; r += dr; c += dc; } return k; };
      // Does a name of this size, centred at (cx, cy) and turned by ang degrees, lie wholly inside the community
      // and on screen? Checked on points along its edges and middle.
      const inPx = (x, y) => x >= X0 && x <= X1 && y >= Y0 && y <= Y1 && inside(l, map.containerPointToLatLng([x, y]));
      const rectOk = (cx, cy, w, h, ang) => {
        const ca = Math.cos((ang * Math.PI) / 180), sa = Math.sin((ang * Math.PI) / 180);
        for (let i = 0; i <= 6; i++) for (const j of [-1, 0, 1]) {
          const dx = (i / 6 - 0.5) * w, dy = (j * h) / 2;
          const px = cx + dx * ca - dy * sa, py = cy + dx * sa + dy * ca;
          if (!inPx(px, py) || (avoid && onPin(px, py))) return false;
        }
        return true;
      };
      const options = (fs) => [[n], ...(two.length > 1 ? [two] : [])].map((lines) => ({ lines, fs, wh: need(lines, fs) }));
      const tryAt = (cx, cy, ang) => {
        for (const fs of [LBL, LBL_MIN]) for (const o of options(fs)) if (rectOk(cx, cy, o.wh[0] - 8, o.wh[1] - 2, ang)) return { ...o, cx, cy, ang };
        return null;
      };
      // 1. Level: the best few cells by room around them.
      const cand = [];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (!B[r][c]) continue;
        const w = (Math.min(cnt(r, c, 0, -1), cnt(r, c, 0, 1)) * 2 + 1) * cw, h = (Math.min(cnt(r, c, -1, 0), cnt(r, c, 1, 0)) * 2 + 1) * chh;
        cand.push({ s: Math.min(w, h * 3) - ((r - R / 2) ** 2 + (c - C / 2) ** 2) / 1000, x: x0 + cw * (c + 0.5), y: y0 + chh * (r + 0.5) });
      }
      cand.sort((p1, p2) => p2.s - p1.s);
      let pick = null;
      for (const q of cand.slice(0, pinR.length ? 120 : 6)) { pick = tryAt(q.x, q.y, 0); if (pick) break; }
      // 2. Narrow or slanted communities (29 Nov 2026): the name turns to run along the community's length.
      if (!pick) {
        const P = [];
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (B[r][c]) P.push([x0 + cw * (c + 0.5), y0 + chh * (r + 0.5)]);
        if (P.length >= 3) {
          const mx = P.reduce((s2, q) => s2 + q[0], 0) / P.length, my = P.reduce((s2, q) => s2 + q[1], 0) / P.length;
          let sxx = 0, syy = 0, sxy = 0; P.forEach(([x, y]) => { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); });
          const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
          const ux = Math.cos(th), uy = Math.sin(th), st = Math.max(3, Math.min(cw, chh) / 2);
          const c0 = P.reduce((m, q) => (!m || (q[0] - mx) ** 2 + (q[1] - my) ** 2 < (m[0] - mx) ** 2 + (m[1] - my) ** 2 ? q : m), null);
          const run = (x, y, dx, dy) => { let k = 0; while (k < 200 && inPx(x + dx * st * (k + 1), y + dy * st * (k + 1))) k++; return k; };
          let [cx, cy] = c0;
          for (let it = 0; it < 3; it++) {
            const f = run(cx, cy, ux, uy), bk = run(cx, cy, -ux, -uy); cx += ((f - bk) / 2) * st * ux; cy += ((f - bk) / 2) * st * uy;
            const up = run(cx, cy, -uy, ux), dn = run(cx, cy, uy, -ux); cx += ((up - dn) / 2) * st * -uy; cy += ((up - dn) / 2) * st * ux;
          }
          let ang = (th * 180) / Math.PI; if (ang > 90) ang -= 180; if (ang <= -90) ang += 180;
          pick = tryAt(cx, cy, ang);
          // A few more spots along the length.
          for (let k = 1; !pick && k <= 4; k++) for (const sg of [1, -1]) { if (!pick) pick = tryAt(cx + sg * k * 3 * st * ux, cy + sg * k * 3 * st * uy, ang); }
        }
      }
      if (!pick && avoid && pinR.length) { // no spot clear of every pin: the one covering the fewest
        avoid = false; let best = 1e9;
        const hits = (o) => pinR.filter((r) => r[2] > o.cx - o.wh[0] / 2 && r[0] < o.cx + o.wh[0] / 2 && r[3] > o.cy - o.wh[1] / 2 && r[1] < o.cy + o.wh[1] / 2).length;
        for (const q of cand.slice(0, 60)) { const o = tryAt(q.x, q.y, 0); if (o) { const h = hits(o); if (h < best) { best = h; pick = o; if (!h) break; } } }
        avoid = true;
      }
      if (pick) pick.at = map.containerPointToLatLng([pick.cx, pick.cy]);
      const ang = pick ? pick.ang : 0, at = pick && pick.at;
      if (!pick) return hide();
      // Text first, then the position: Leaflet centres the name using its width at that moment.
      el.style.display = ''; el.style.fontSize = pick.fs === LBL ? '' : pick.fs + 'px';
      const txt = pick.lines.map(esc).join('<br>');
      // Through Leaflet (setContent), so its own refresh never puts the plain one-line name back.
      const html = Math.abs(ang) > 4 ? `<span class="mcomm-rot" style="transform:rotate(${ang.toFixed(1)}deg)">${txt}</span>` : txt;
      if (t.getContent() !== html) t.setContent(html);
      t.setLatLng(at); if (t.update) t.update();
    });
  }
  // Pins (29 Nov 2026): with the communities on, far away the map shows only the coloured areas and their names;
  // from PIN_ZOOM in, the project pins appear. "Show pins" off hides them at every zoom. The list always shows
  // the projects in the map window.
  const PIN_ZOOM = 12.5; // half steps allowed (zoomSnap 0.5) so Palm Jumeirah to Arabian Ranches fits with its pins
  function updatePins() {
    if (!map || !cluster) return;
    const ct = map.getContainer();
    const far = !!commLayer && map.getZoom() < PIN_ZOOM && !F.reg.size && !F.area.size; // a chosen emirate or district shows its pins at any zoom
    // 9 Dec 2026: pins (grouped with their counts) show at every zoom, so the map never looks empty from far away.
    const show = F.pins && !(window.ObelumAreas && window.ObelumAreas.on); // Areas mode (map-areas.js, 16 Dec 2026): coloured areas only
    if (show && !map.hasLayer(cluster)) map.addLayer(cluster);
    if (!show && map.hasLayer(cluster)) map.removeLayer(cluster);
    if (window.ObelumMap3D) window.ObelumMap3D.refresh();
    ct.classList.toggle('mcomm-far', far);
    let hint = ct.querySelector('.mzoom-hint');
    if (!hint) {
      hint = document.createElement('button'); hint.type = 'button'; hint.className = 'mzoom-hint'; hint.textContent = 'Zoom in to see the projects';
      // 30 Nov 2026: flies in over Palm Jumeirah to Arabian Ranches (close enough for the pins); once used, never shown again
      hint.addEventListener('click', () => {
        hintDone = true; try { localStorage.setItem('obelum-zoomhint', '1'); } catch (e) { /* private mode */ }
        hint.hidden = true;
        const bb = L.latLngBounds([25.03, 55.11], [25.145, 55.31]), vm = visMid(), mr = map.getContainer().getBoundingClientRect();
        const padR = Math.max(0, mr.right - (2 * vm.x - mr.left));
        const cz = map._getBoundsCenterZoom ? map._getBoundsCenterZoom(bb, { paddingTopLeft: [40, 60], paddingBottomRight: [padR + 40, 60] }) : { center: bb.getCenter(), zoom: PIN_ZOOM };
        prefetchView(bb, Math.max(PIN_ZOOM, cz.zoom));
        map.flyTo(cz.center, Math.max(PIN_ZOOM, cz.zoom), { duration: 1.4, easeLinearity: 0.2 });
      });
      ct.appendChild(hint);
    }
    hint.hidden = true; // no longer needed: the pins show at every zoom (9 Dec 2026)
    placeMid(hint, ct);
  }
  // The middle of the part of the map you can see: on desktop the side list covers the map's right side (30 Nov 2026).
  function visMid() {
    const mr = map.getContainer().getBoundingClientRect(); let right = mr.right;
    const li = $('.mapapp .mlist');
    if (li && $('.mapapp').classList.contains('is-list') && matchMedia('(min-width: 52.01rem)').matches) { const lr = li.getBoundingClientRect(); if (lr.width && lr.left > mr.left && lr.left < right) right = lr.left; }
    return { x: (mr.left + right) / 2, y: mr.top + mr.height / 2 };
  }
  function placeMid(el, host) {
    if (!el || !matchMedia('(min-width: 52.01rem)').matches) { if (el) { el.style.left = ''; el.style.top = ''; } return; }
    const m = visMid(), hr = host.getBoundingClientRect();
    el.style.left = `${m.x - hr.left}px`; el.style.top = `${m.y - hr.top}px`;
  }
  // Tapping a community: its projects in the list (every district of ours that sits in it).
  // The middle of each emirate's property areas, for the Emirate menu (29 Nov 2026).
  const EMIRATE_AT = { Dubai: [25.13, 55.25], 'Abu Dhabi': [24.47, 54.45], Sharjah: [25.32, 55.43], Ajman: [25.41, 55.48], 'Ras al-Khaimah': [25.7, 55.82], 'Umm al-Quwain': [25.55, 55.62], Fujairah: [25.13, 56.33] };
  // Map photos (30 Nov 2026): the tiles of a place are fetched before the map flies there, and the seven
  // emirates' views are fetched quietly once the page is idle, so a jump to another emirate shows it at once.
  const TILE_URLS = ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'];
  const fetched = new Set();
  function prefetch(bb, z, cap = 90) {
    if (!map || !bb || !bb.isValid()) return;
    z = Math.max(3, Math.min(18, Math.round(z)));
    const a = map.project(bb.getNorthWest(), z).divideBy(256).floor(), b2 = map.project(bb.getSouthEast(), z).divideBy(256).floor();
    let n = 0;
    for (let x = a.x - 1; x <= b2.x + 1; x++) for (let y = a.y - 1; y <= b2.y + 1; y++) {
      if (n >= cap) return;
      TILE_URLS.forEach((u) => { const url = u.replace('{z}', z).replace('{y}', y).replace('{x}', x); if (fetched.has(url)) return; fetched.add(url); const im = new Image(); im.decoding = 'async'; im.src = url; });
      n++;
    }
  }
  let setBase = () => {};
  let hintDone = false; try { hintDone = localStorage.getItem('obelum-zoomhint') === '1'; } catch (e) { /* private mode */ }
  function prefetchView(bb, z) { prefetch(bb, z); prefetch(bb, z - 1, 40); }
  function prefetchEmirates() {
    const go = () => UAE_R.forEach((r, i) => setTimeout(() => {
      const pts = data.filter((p) => p.r === r && p.la != null && p.lo != null).map((p) => [p.la, p.lo]);
      if (!pts.length) return;
      const bb = L.latLngBounds(pts); prefetch(bb.pad(0.1), Math.min(11, map.getBoundsZoom(bb)), 40);
    }, 1500 * i));
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 6000 }); else setTimeout(go, 4000);
  }
  function goEmirate(r) {
    // To where that emirate's projects are (Fujairah's only one is up in Dibba, far from the city), so they are on screen.
    const pts = data.filter((p) => p.r === r && p.la != null && test(p, 'reg'));
    // 30 Nov 2026: zooms in (or out) so the emirate's projects fill the part of the map you can see, list aside.
    if (pts.length) {
      // the main cluster: a few far-off projects (an island resort, Al Ain) don't zoom the whole emirate out
      const q = (arr, f) => { const v = arr.slice().sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.max(0, Math.round(f * (v.length - 1))))]; };
      const las = pts.map((p) => p.la), los = pts.map((p) => p.lo), cut = pts.length >= 12 ? 0.04 : 0;
      const bb = L.latLngBounds([q(las, cut), q(los, cut)], [q(las, 1 - cut), q(los, 1 - cut)]), vm = visMid(), mr = map.getContainer().getBoundingClientRect();
      const padR = Math.max(0, mr.right - (2 * vm.x - mr.left)) + 40;
      prefetchView(bb.pad(0.15), Math.min(14, map.getBoundsZoom(bb, false, L.point(padR + 60, 140))));
      map.flyToBounds(bb, { paddingTopLeft: [60, 70], paddingBottomRight: [padR, 70], maxZoom: 14, duration: 1.4, easeLinearity: 0.2 });
      return;
    }
    const at = EMIRATE_AT[r]; if (!at) return;
    prefetchView(L.latLng(at).toBounds(30000), 11);
    map.flyTo(at, 11, { duration: 1.4, easeLinearity: 0.2 });
  }
  // Bring the chosen district into view without zooming: pan only when none of its projects is on screen.
  function showArea() {
    const pts = data.filter((p) => (F.area.size ? F.area.has(p.a || p.r) : F.reg.has(p.r)) && p.la != null);
    if (!pts.length) return;
    const b = map.getBounds();
    if (pts.some((p) => b.contains([p.la, p.lo]))) return;
    const bb = L.latLngBounds(pts.map((p) => [p.la, p.lo]));
    map.panTo(bb.getCenter(), { animate: true, duration: 0.6 });
  }
  // 'No projects in this area.' — a small banner that goes after 2 s, or at the next tap/click anywhere (30 Nov 2026)
  function noProjects() {
    const stage = $('.mapapp .mstage'); if (!stage) return;
    let t = $('.mtoast', stage);
    if (!t) { t = document.createElement('div'); t.className = 'mtoast'; t.setAttribute('role', 'status'); t.textContent = 'No Projects in this area.'; stage.appendChild(t); }
    clearTimeout(noProjects.t); document.removeEventListener('pointerdown', noProjects.off, true);
    const hide = () => { t.classList.remove('is-on'); clearTimeout(noProjects.t); document.removeEventListener('pointerdown', noProjects.off, true); };
    noProjects.off = (e) => { if (!t.contains(e.target)) hide(); };
    // In the middle of the map that is showing (the list, when open, takes part of the stage)
    const vm = visMid(), sr = stage.getBoundingClientRect();
    t.style.left = `${vm.x - sr.left}px`; t.style.top = `${vm.y - sr.top}px`;
    void t.offsetWidth; t.classList.add('is-on'); // reflow first so it fades in
    setTimeout(() => document.addEventListener('pointerdown', noProjects.off, true), 0);
    noProjects.t = setTimeout(hide, 2000);
  }
  // A district ticked in the menu: the map glides to it, never zooming in (zooms out only if it would not fit).
  function goDistrict(a) {
    const pts = data.filter((p) => (p.a || p.r) === a && p.la != null && p.lo != null).map((p) => [p.la, p.lo]);
    let bb = pts.length ? L.latLngBounds(pts) : null;
    const id = commOf(a, regionOf(a));
    if (commLayer && id) commLayer.eachLayer((l) => { if (l.feature && l.feature.properties.id === id) bb = bb ? bb.extend(l.getBounds()) : l.getBounds(); });
    if (!bb || !bb.isValid()) return;
    const z = Math.min(map.getZoom(), map.getBoundsZoom(bb.pad(0.1)));
    prefetchView(bb.pad(0.6), z);
    map.flyTo(bb.getCenter(), z, { duration: 0.9, easeLinearity: 0.25 });
  }
  let picked = null;
  function pickComm(id, lay) {
    // Projects of this community: by their district's name, and also every pin that stands inside its outline
    // (some projects carry a district name that differs from the outline's, 30 Nov 2026).
    const byName = data.filter((p) => p.a && commOf(p.a, p.r || 'Dubai') === id);
    const bb = lay && lay.getBounds && lay.getBounds();
    const byPin = bb ? data.filter((p) => p.la != null && p.lo != null && bb.contains([p.la, p.lo]) && test(p, 'area') && p.ss !== 'Out of Stock' && inside(lay, L.latLng(p.la, p.lo))) : [];
    const inIt = [...new Set([...byName, ...byPin])];
    byPin.forEach((p) => { if (!p.a && lay.feature) p.a = lay.feature.properties.n; }); // a pin with no district name takes the outline's
    const areas = [...new Set(inIt.map((p) => p.a))];
    if (!inIt.some((p) => test(p, 'area') && p.ss !== 'Out of Stock' && p.la != null && p.lo != null)) { noProjects(); return; } // none available (sold out never counts): banner, no empty list // nothing there (with the other filters): say so, keep the selection as it is

    F.area = new Set(areas); F.c = 'United Arab Emirates';
    picked = { id, key: [...F.area].sort().join('|') }; // the tapped outline stays lit even when its projects' district names differ
    if (!listOpen) toggleList(true);
    apply(false); refreshPanel();
  }


  /* ------------------------------------------------------------------- start */
  function init() {
    const root = $('.mapapp'); if (!root || !window.L) return;
    // Map page on phones: the Map | Projects switch in the header, top left, like the Projects page (29 Nov 2026).
    // Tapping it opens the Projects page. Not on the Projects page itself (it has its own, buy-view.js).
    if (!document.querySelector('[data-view-switch]')) {
      const hd = document.querySelector('.site-header');
      const tpl = document.querySelector('[data-top-list] .mapsw__track');
      if (hd && tpl) {
        const sw = document.createElement('a');
        const link = document.querySelector('a[href^="projects"]');
        sw.href = link ? link.getAttribute('href') : 'projects'; sw.className = 'btswitch btswitch--map'; sw.setAttribute('aria-label', 'Switch to the projects');
        sw.innerHTML = tpl.outerHTML.replace(/mapsw__/g, 'btswitch__') + '<span class="btswitch__name">Map</span>';
        hd.appendChild(sw); document.body.classList.add('has-mapsw-head');
      }
    }
    readURL();

    // Two-finger rotate on phones and tablets (leaflet-rotate). A compass button appears while the map
    // is turned; tapping it points north again. On desktop: hold Shift and drag, or Shift+Alt+arrows.
    const canRotate = !!(L.Map.prototype.setBearing);
    map = L.map($('[data-map]'), Object.assign({ zoomControl: false, worldCopyJump: !canRotate, minZoom: 3, zoomSnap: 0.5 },
      canRotate ? { rotate: true, touchRotate: true, shiftKeyRotate: true, bearing: 0,
        rotateControl: { closeOnZeroBearing: true, position: 'bottomright' } } : {})).setView([25.13, 55.25], 11);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    // The flat (2D) map stays flat: it can be turned and moved, never tilted (Nico, 15 Dec 2026). Every tilt
    // path in leaflet-rotate (right / Ctrl + drag, two-finger tilt, animations) goes through _setPitchAndBearing,
    // so pitch is held at 0 there; turning keeps working. Tilt lives only in the 3D view.
    if (canRotate && map._setPitchAndBearing) {
      const setPB = map._setPitchAndBearing;
      map._setPitchAndBearing = function (pitch, bearing) { return setPB.call(this, 0, bearing); };
      if (map.touchPitch) map.touchPitch.disable();
      map.setPitch(0);
    }
    // With districts chosen, a tap or click on the map outside them clears the districts and every district shows again.
    map.on('click', () => { if (openKey) return hidePanel(); /* a click on the map first closes an open menu */ if (F.area.size) { F.area.clear(); picked = null; apply(false); refreshPanel(); } }); // desktop too (30 Nov 2026)
    // The compass (point north again) sits top left, right after the locate button (28 Nov 2026).
    if (map.rotateControl && map.rotateControl.getContainer) { const rc = map.rotateControl.getContainer(), tools = $('.mtools'); if (rc && tools) { rc.classList.add('mtools__north'); tools.appendChild(rc); } }
    // Layers button between Locate and the compass: opens the Layers menu (Show Districts / Show Pins), desktop and phones (30 Nov 2026)
    { const tools = $('.mtools');
      if (tools && !$('[data-map-layers]', tools)) {
        const lb = document.createElement('button'); lb.type = 'button'; lb.className = 'mtool mtool--layers'; lb.dataset.mapLayers = ''; lb.dataset.menu = 'layers';
        lb.setAttribute('aria-label', 'Map layers'); lb.setAttribute('aria-expanded', 'false');
        lb.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3.5 21 8.5l-9 5-9-5z"/><path d="M5.6 11.1 3 12.5l9 5 9-5-2.6-1.4"/><path d="M5.6 15.1 3 16.5l9 5 9-5-2.6-1.4"/></svg>';
        const loc = $('[data-map-locate]', tools); tools.insertBefore(lb, loc ? loc.nextSibling : tools.firstChild); // Locate, Layers, compass
      } }
    // 3D (15 Dec 2026): the cube button after Layers tilts the map and stands the buildings up, like Reelly.
    // The 3D view (assets/js/map3d.js + MapLibre) loads only on the first tap. Tap again for the flat map.
    { const tools = $('.mtools');
      if (tools && !$('[data-map3d]', tools)) {
        const b3 = document.createElement('button'); b3.type = 'button'; b3.className = 'mtool mtool--3d'; b3.dataset.map3d = '';
        b3.setAttribute('aria-label', '3D view'); b3.setAttribute('aria-pressed', 'false'); b3.title = '3D view';
        b3.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 2.8 20 7.3v9.4l-8 4.5-8-4.5V7.3z"/><path d="M4 7.3l8 4.5 8-4.5M12 11.8v9.4"/></svg>';
        const lay = $('[data-map-layers]', tools); tools.insertBefore(b3, lay ? lay.nextSibling : null);
        const ctx3 = { lmap: map, list: () => shownList, base: () => F.base, pinsOn: () => F.pins, pinHTML, tipHTML, open };
        const need3d = () => window.ObelumMap3D ? Promise.resolve() : new Promise((res, rej) => {
          const s = document.createElement('script'); s.src = SELF.replace(/map\.js(\?.*)?$/, 'map3d.js?v=11') || 'assets/js/map3d.js?v=1';
          s.onload = res; s.onerror = rej; document.head.appendChild(s);
        });
        const set3d = (on) => { b3.setAttribute('aria-pressed', on ? 'true' : 'false'); $('.mapapp').classList.toggle('is-3d', on); };
        b3.addEventListener('click', () => {
          if (openKey) hidePanel();
          if (b3.getAttribute('aria-pressed') === 'true') { window.ObelumMap3D.exit(); set3d(false); return; }
          b3.classList.add('is-busy'); set3d(true);
          need3d().then(() => window.ObelumMap3D.enter(ctx3))
            .catch(() => { set3d(false); const h = $('[data-map-count]'); if (h) { const t = h.textContent; h.textContent = '3D view could not load on this device'; setTimeout(() => { h.textContent = t; }, 3500); } })
            .finally(() => b3.classList.remove('is-busy'));
        });
        L.DomEvent.disableClickPropagation(b3);
      } }
    // Desktop (30 Nov 2026): a round button in two halves after the compass. Left half turns the map clockwise,
    // right half counter-clockwise, 15 degrees a click (held down: keeps turning).
    { const tools = $('.mtools');
      if (canRotate && tools && !$('.mtool--rot', tools)) {
        const rot = document.createElement('div'); rot.className = 'mtool--rot'; rot.setAttribute('role', 'group'); rot.setAttribute('aria-label', 'Turn the map');
        rot.innerHTML = '<button type="button" data-rot="15" aria-label="Turn the map clockwise"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 19.6A8 8 0 0 1 9.2 4.6"/><path d="M8.2 2.6 11.6 4.4 9.6 7.6" /></svg></button>'
          + '<button type="button" data-rot="-15" aria-label="Turn the map counter-clockwise"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 19.6A8 8 0 0 0 14.8 4.6"/><path d="M15.8 2.6 12.4 4.4 14.4 7.6" /></svg></button>';
        tools.appendChild(rot);
        let hold = null;
        const turn = (d) => { // steps add up even while the last one is still turning
          const to = (((turn.to != null ? turn.to : map.getBearing()) + d) % 360 + 360) % 360; turn.to = to;
          clearTimeout(turn.t); turn.t = setTimeout(() => { turn.to = null; }, 320);
          map.setBearing(to, { animate: true, duration: 0.25 });
        };
        rot.querySelectorAll('[data-rot]').forEach((b) => {
          const d = +b.dataset.rot;
          b.addEventListener('pointerdown', (e) => { e.preventDefault(); turn(d); clearInterval(hold); hold = setTimeout(() => { hold = setInterval(() => turn(d), 260); }, 420); });
          ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => { clearTimeout(hold); clearInterval(hold); }));
          b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turn(d); } });
        });
        L.DomEvent.disableClickPropagation(rot);
      } }
    if (map.attributionControl) map.attributionControl.setPrefix(false); // no 'Leaflet' link; the imagery credit stays (tiny, see map.css)
    const sat = L.layerGroup([
      L.tileLayer(TILE_URLS[0], { maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics', keepBuffer: 6, updateWhenZooming: false }),
      L.tileLayer(TILE_URLS[1], { maxZoom: 19, keepBuffer: 6, updateWhenZooming: false }),
    ]);
    // Map (street map) as the other choice in Layers (3 Dec 2026). CARTO began asking for an API key (7 Dec 2026),
    // so it is Esri's World Street Map now: same free, keyless service as the satellite view.
    const street = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, keepBuffer: 6, updateWhenZooming: false, attribution: 'Map &copy; Esri, HERE, Garmin, OpenStreetMap contributors' });
    setBase = () => {
      const want = F.base === 'map' ? street : sat, other = want === street ? sat : street;
      if (map.hasLayer(other)) map.removeLayer(other); if (!map.hasLayer(want)) want.addTo(map);
      $('.mapapp').classList.toggle('is-street', F.base === 'map');
      if (window.ObelumMap3D) window.ObelumMap3D.setBase(F.base);
    };
    setBase();

    cluster = L.markerClusterGroup({
      showCoverageOnHover: false,
      // Grouping by zoom (28 Nov 2026): far away, pins group widely so the map stays clear; from district level
      // in, only pins that sit almost on top of each other group, so neighbouring projects show as their own pins.
      maxClusterRadius: (z) => (z >= 15 ? 16 : z >= 14 ? 22 : z >= 13 ? 30 : z >= 12 ? 44 : 60), spiderfyOnMaxZoom: true, chunkedLoading: true,
      iconCreateFunction: (c) => {
        const n = c.getChildCount();
        return L.divIcon({ html: `<span>${n}</span>`, className: `mcluster${n > 99 ? ' mcluster--l' : n > 19 ? ' mcluster--m' : ''}`, iconSize: [44, 44] });
      },
    });
    map.addLayer(cluster);
    cluster.on('animationend', () => setTimeout(fitLabels, 60)); // names re-placed once the pins have settled
    map.on('zoomend', updatePins);
    map.on('moveend', fitLabels);
    map.on('dragstart', () => { if (openKey) hidePanel(); });
    const reMid = () => { const h = $('.mzoom-hint'); if (h) placeMid(h, map.getContainer()); };
    addEventListener('resize', reMid); map.on('moveend', reMid); setTimeout(reMid, 600); setTimeout(reMid, 1500);
    { const li = $('.mapapp .mlist'); if (li) li.addEventListener('transitionend', reMid); }
    map.on('rotate', fitLabels); // turning the map moves the names too (29 Nov 2026)
    map.on('moveend', renderList);

    // Filter bar
    root.addEventListener('click', (e) => {
      const m = e.target.closest('[data-menu]'); if (m) return showPanel(m.dataset.menu, m);
      if (e.target.closest('[data-close-panel]')) return hidePanel();
      const c = e.target.closest('[data-clear]');
      if (c) {
        const k = c.dataset.clear;
        if (k === 'layers') { F.base = 'sat'; F.outl = true; F.pins = true; writeURL(); setBase(); drawAreas(); updatePins(); return refreshPanel(); }
        if (k === 'price') { F.pmin = 0; F.pmax = 0; F.sort = ''; } else F[k] = new Set();
        apply(); return refreshPanel();
      }
      const info = e.target.closest('.mcard__info');
      if (info) { document.querySelectorAll('.mcard__info.is-open').forEach((x) => x !== info && x.classList.remove('is-open')); info.classList.toggle('is-open'); return; }
      const card = e.target.closest('.mcard');
      if (card) {
        const p = data.find((x) => x.id === +card.dataset.id); if (!p) return;
        // One click zooms the map to the project; two quick clicks (or taps) open its details.
        const now = Date.now();
        // (The list moves the chosen project to the top, so the second tap can land on another card: open the first one.)
        if (lastTap.id && now - lastTap.t < 450) { const q = data.find((x) => x.id === lastTap.id) || p; lastTap = { id: 0, t: 0 }; return open(q); }
        lastTap = { id: p.id, t: now };
        focusProject(p, card);
      }
    });
    root.addEventListener('mouseover', (e) => {
      const card = e.target.closest('.mcard'); document.querySelectorAll('.mpin.is-hot').forEach((x) => x.classList.remove('is-hot'));
      const m = card && markers.get(+card.dataset.id); const el = m && m.getElement && m.getElement();
      if (el) el.querySelector('.mpin').classList.add('is-hot');
    });
    document.addEventListener('click', (e) => { if (openKey && e.target.isConnected && !e.target.closest('[data-map-panel], [data-menu]')) hidePanel(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openKey) hidePanel(); });
    if (window.ObelumMenus) ObelumMenus.add({ isOpen: () => !!openKey, close: hidePanel, parts: () => [panel(), ...document.querySelectorAll('[data-menu], [data-top-cur], [data-map-cur]')] });

    const q = $('[data-map-q]'); q.value = F.q;
    // Typing narrows by name straight away; Enter (or the AI button) reads the whole sentence -
    // "2 bed off-plan in Business Bay under 2.5M by Emaar" - and sets the map's filters from it.
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { F.q = q.value.trim(); F.ai = null; F.aiLabel = ''; if (hint) hint.hidden = true; apply(true); }, 250); });
    const aiBtn = $('[data-map-ai]'), hint = $('[data-map-ai-hint]');
    if (hint) hint.hidden = true;
    async function aiSearch() {
      const text = q.value.trim(); if (!text || !S().understand) return;
      aiBtn && aiBtn.classList.add('is-busy');
      const res = await S().understand(text, { projects: data });
      aiBtn && aiBtn.classList.remove('is-busy');
      const got = applyAI(res.f || {}, text);
      if (hint) hint.hidden = true;
    }
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(t); aiSearch(); } });
    if (aiBtn) aiBtn.addEventListener('click', aiSearch);
    $('[data-map-reset]').addEventListener('click', () => {
      if ($('[data-map-ai-hint]')) $('[data-map-ai-hint]').hidden = true;
      F.q = ''; q.value = ''; F.ai = null; F.aiLabel = ''; F.pmin = F.pmax = 0; F.sort = ''; F.c = 'United Arab Emirates'; F.ids = new Set(); LIST_KEYS.forEach((k) => { F[k] = new Set(k === 'st' ? DEFAULT_ST : []); });
      hidePanel(); apply(); // Clear all: the map stays where it is (29 Nov 2026)
    });
    document.querySelectorAll('[data-map-list-toggle], [data-map-list-tab]').forEach((b) => b.addEventListener('click', () => toggleList()));
    const lessB = $('[data-rows-less]'), moreB = $('[data-rows-more]'), topB = $('[data-map-top-toggle]');
    sheetDrag(); listSwipe();
    // Desktop (29 Nov 2026): the AI search sits in the top bar, left of the Map | Projects switch; phones keep it
    // above the filter buttons.
    (() => {
      const srch = $('.mbar__search'), bar = $('.mbar'), tools = $('.mtop__tools'); if (!srch || !bar || !tools) return;
      const wide = matchMedia('(min-width: 52.01rem)');
      const place = () => { if (wide.matches) { if (srch.parentNode !== tools) tools.insertBefore(srch, tools.firstChild); } else if (srch.parentNode !== bar) bar.insertBefore(srch, bar.firstChild); };
      place(); wide.addEventListener('change', place);
    })();
    // Sort button (phones 29 Nov, desktop 30 Nov 2026) -> Price: Min < Max / Max > Min.
    (() => {
      const head = $('.mlist__head'); if (!head || $('[data-map-sort]', head)) return;
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'mlist__sort'; btn.dataset.mapSort = '';
      btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><circle cx="12" cy="12" r="10.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9 16.5V7.5M6.6 9.9L9 7.5l2.4 2.4M15 7.5v9M12.6 14.1L15 16.5l2.4-2.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Sort</span>';
      const hideB = $('.mlist__hide', head);
      if (hideB) { const acts = document.createElement('div'); acts.className = 'mlist__acts'; hideB.before(acts); acts.append(btn, hideB); } else head.appendChild(btn); // desktop: Sort left of Hide list (30 Nov 2026)
      const menu = document.createElement('div'); menu.className = 'msort'; menu.hidden = true; menu.setAttribute('role', 'menu');
      head.appendChild(menu);
      const draw = () => { menu.innerHTML = `<p class="msort__label">Price</p>${[['asc', 'Min &lt; Max'], ['desc', 'Max &gt; Min']].map(([v, l]) => `<button type="button" role="menuitemradio" aria-checked="${F.sort === v}" data-sort-pick="${v}" class="${F.sort === v ? 'is-on' : ''}">${l}</button>`).join('')}`; btn.classList.toggle('is-on', !!F.sort); };
      const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
      btn.addEventListener('click', (e) => { e.stopPropagation(); if (!menu.hidden) return close(); draw(); menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); });
      menu.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sort-pick]'); if (!b) return;
        F.sort = F.sort === b.dataset.sortPick ? '' : b.dataset.sortPick;
        writeURL(); renderChips(); renderList(); draw(); close();
      });
      draw();
      if (window.ObelumMenus) ObelumMenus.add({ isOpen: () => !menu.hidden, close, parts: () => [menu, btn] });
    })();
    if (lessB) lessB.addEventListener('click', () => setRows(listOpen ? rows - 1 : 0));
    if (moreB) moreB.addEventListener('click', () => { if (justDragged($('[data-map-list-ctl]'))) return; setRows(listOpen ? rows + 1 : 1); });
    if (topB) topB.addEventListener('click', () => { if (justDragged(topB)) return; setTop($('.mapapp').classList.contains('is-topless')); });
    topDrag();
    phone.addEventListener('change', () => { if (!phone.matches) setTop(true); sizeList(); });
    addEventListener('resize', () => sizeList());
    const tagEl = $('[data-shared-tag]');
    if (tagEl) tagEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-shared-saveall]')) {
        F.ids.forEach((id) => { if (S().isSaved && !S().isSaved(id)) S().toggleSaved(id); });
        e.target.closest('[data-shared-saveall]').textContent = 'Saved ✓';
        return;
      }
      if (e.target.closest('[data-shared-clear]')) { F.ids = new Set(); apply(true); }
    });
    if (F.ids.size && !listOpen) setTimeout(() => toggleList(true), 0);
    const sv = $('[data-top-saved]');
    if (sv) sv.addEventListener('click', () => { if (!F.saved && !(S().saved && S().saved.size)) return; F.saved = !F.saved; if (F.saved && !listOpen) toggleList(true); apply(true); });
    const un = $('[data-top-unit]');
    if (un) un.addEventListener('click', () => { S().setPref('unit', S().prefs.unit === 'm2' ? 'sqft' : 'm2'); renderTop(); });
    document.addEventListener('obelum:saved', (e) => {
      // Last saved project removed while viewing Saved: go back to every project, on the Dubai view.
      if (F.saved && e.detail && !e.detail.count) { F.saved = false; apply(true); return; }
      renderTop(); if (F.saved) apply();
    });
    document.addEventListener('obelum:prefs', () => { renderTop(); renderList(); if (markers.size) buildTips(); });
    // Locate: same zoom as before (the whole community around you), plus a blue dot on your exact
    // spot like Google Maps, with a pale circle for how accurate the phone's fix is. The dot stays
    // put while you look around and moves if you tap again somewhere else.
    let meDot = null, meRing = null;
    map.on('locationfound', (e) => {
      if (!meDot) {
        meRing = L.circle(e.latlng, { radius: e.accuracy, stroke: false, fillColor: '#4285F4', fillOpacity: .12, interactive: false }).addTo(map);
        meDot = L.marker(e.latlng, { icon: L.divIcon({ className: 'mme', html: '<span class="mme__halo"></span><span class="mme__dot"></span>', iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map);
      } else { meDot.setLatLng(e.latlng); meRing.setLatLng(e.latlng).setRadius(e.accuracy); }
    });
    $('[data-map-locate]').addEventListener('click', () => map.locate({ setView: true, maxZoom: 14, enableHighAccuracy: true }));

    const loadJSON = (u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    loadJSON('data/cards.json').then((c) => { cards = c || {}; if (listOpen) renderList(); });
    Promise.all([S().loadData ? S().loadData() : loadJSON('data/projects.json').then((d) => (window.ObelumUnpack ? window.ObelumUnpack(d) : d)), loadJSON('data/payments.json'), loadJSON('data/developers.json')])
      .then(([d, py, dv]) => {
        data = (d && d.projects || []).filter((p) => p.la != null && p.lo != null);
        pay = py || {};
        ((dv && dv.developers) || []).forEach((x) => (x.dv || []).forEach((n) => { logos[n] = x.file || x.logo; }));
        buildMarkers();
        adoptAI();
        apply();
        prefetchEmirates(); // the other emirates' map photos, quietly, once the page is idle
        // A new catalogue search while the map was already open (Buy): read the address again.
        // It waits until the map is on screen and has measured itself again (it was hidden behind the
        // catalogue, size 0), otherwise it frames the wrong place: "27 projects" but 0 in the area.
        document.addEventListener('obelum:map-url', () => {
          readURL(); adoptAI(); hidePanel(); const qi = $('[data-map-q]'); if (qi) qi.value = F.q;
          requestAnimationFrame(() => requestAnimationFrame(() => { map.invalidateSize({ pan: false }); apply(true); }));
        });
        // A shared link ending in #project-123 opens that project straight away.
        const deep = location.hash.match(/^#project-(\d+)$/);
        const hit = deep && data.find((x) => String(x.id) === deep[1]);
        if (hit) { map.setView([hit.la, hit.lo], 15); open(hit); }
        root.classList.remove('is-loading');
        if (matchMedia('(min-width: 64rem)').matches) toggleList(true);
      })
      .catch(() => { $('[data-map-count]').textContent = 'Projects could not be loaded. Please refresh.'; });
  }
  // For Areas mode (assets/js/map-areas.js, 16 Dec 2026)
  window.ObelumMap = {
    comms: () => comms,
    ready: () => loadComms(),
    map: () => map,
    layerOf: (name) => { let lay = null; if (commLayer) commLayer.eachLayer((l) => { if (l.feature && l.feature.properties.n === name) lay = l; }); return lay; },
    redraw: () => { loadComms().then(() => { drawAreas(); updatePins(); }); },
    restyle: () => { if (commLayer) commLayer.eachLayer((l) => { if (l.feature) l.setStyle(commLayer.options.style(l.feature)); }); },
    showDistrict: (name) => { const id = comms && comms.features.find((f) => f.properties.n === name); let lay = null; if (commLayer && id) commLayer.eachLayer((l) => { if (l.feature && l.feature.properties.id === id.properties.id) lay = l; }); if (id) pickComm(id.properties.id, lay); },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
