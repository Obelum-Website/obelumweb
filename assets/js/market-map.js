/* Obelum Market Map: the full-window map behind the data menu of the Market Data page (market-data; ?tab=market-map opens it with the menu hidden, 17 Dec 2026).
 *
 * Dubai's communities coloured by a market figure computed from Dubai Land Department open data (sales and Ejari rents)
 * by the obelum-data job on our VPS (tools/area-data/collect.py, served at data.obelum.ae/area-metrics.json):
 * median price per sqft, sales volume, price change or gross rental yield; for all homes, apartments or villas; over
 * the last 12, 6 or 3 months. A ranked list sits beside the map; hovering an area shows its figure and clicking it (on
 * the map or in the list) opens a panel with its trend and latest sales. The shapes are data/communities.json, the same
 * as on the projects map.
 */
(() => {
  const DATA_URL = 'https://data.obelum.ae/area-metrics.json';
  const SHAPES_URL = 'data/communities.json';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const aed = (v) => (v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)}M` : `${Math.round(v / 1e3)}K`);
  const nk = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

  const METRICS = {
    psf: { label: 'Avg price /sqft', short: 'Price / sqft', unit: 'AED', fmt: (v) => `AED ${Math.round(v).toLocaleString()}`, legend: (v) => Math.round(v).toLocaleString(), list: (v) => Math.round(v).toLocaleString() },
    n: { label: 'Sales volume', short: 'Sales', fmt: (v) => `${v.toLocaleString()} sales`, legend: (v) => Math.round(v).toLocaleString(), list: (v) => v.toLocaleString() },
    chg: { label: 'Capital appreciation', short: 'Capital appreciation · 12 months', fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`, legend: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%`, list: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`, diverging: true },
    yld: { label: 'Rental yield', short: 'Gross yield', fmt: (v) => `${v.toFixed(1)}%`, legend: (v) => `${v.toFixed(1)}%`, list: (v) => `${v.toFixed(1)}%` },
    // Supply as of today (17 Dec 2026): projects we track (data/projects.json: developers' lists and the DLD project
    // register) placed on the area shapes. Market supply = completed projects; upcoming = off-plan / under construction.
    mk: { label: 'Market supply', short: 'Completed projects', supply: 'mk', fmt: (v) => `${v.toLocaleString()} completed ${v === 1 ? 'project' : 'projects'}`, legend: (v) => Math.round(v).toLocaleString(), list: (v) => v.toLocaleString() },
    up: { label: 'Upcoming supply', short: 'Off-plan projects', supply: 'up', fmt: (v) => `${v.toLocaleString()} off-plan ${v === 1 ? 'project' : 'projects'}`, legend: (v) => Math.round(v).toLocaleString(), list: (v) => v.toLocaleString() },
    // The Market Data tabs on the map (18 Dec 2026): DLD transactions adds sales value and off-plan share; Projects
    // Status adds projects on sale and construction progress (DLD project register); Service charges adds the
    // average service charge of the buildings in each area. Project figures come from data/market.json.
    vol: { label: 'Sales value', short: 'Sales value', unit: 'AED', fmt: (v) => `AED ${aed(v)}`, legend: (v) => aed(v), list: (v) => aed(v) },
    off: { label: 'Off-plan share', short: 'Off-plan share', unit: '%', fmt: (v) => `${Math.round(v)}% of sales off-plan`, legend: (v) => `${Math.round(v)}%`, list: (v) => `${Math.round(v)}%`, linear: true },
    sale: { label: 'Projects on sale', short: 'Projects on sale', supply: 'sale', fmt: (v) => `${v.toLocaleString()} ${v === 1 ? 'project' : 'projects'} on sale`, legend: (v) => Math.round(v).toLocaleString(), list: (v) => v.toLocaleString() },
    prog: { label: 'Construction progress', short: 'Avg construction progress', supply: 'prog', unit: '%', zero: true, linear: true, fmt: (v) => `${Math.round(v)}% built on average`, legend: (v) => `${Math.round(v)}%`, list: (v) => `${Math.round(v)}%` },
    sc: { label: 'Avg service charge', short: 'Avg service charge', supply: 'sc', unit: 'AED/sqft', zero: true, linear: true, fmt: (v) => `AED ${v.toFixed(1)} /sqft a year`, legend: (v) => v.toFixed(0), list: (v) => v.toFixed(1).replace(/\.0$/, '') },
  };
  const INFO = {
    psf: 'Median price per square foot of the homes sold in each area, from sales registered with the Dubai Land Department in the chosen period.',
    n: 'How many homes were sold in each area in the chosen period, from sales registered with the Dubai Land Department.',
    chg: 'Capital appreciation over the past 12 months: how much the median price per square foot moved, the latest three months against the first three months of the past year. Always 12 months, whatever period is chosen.',
    yld: 'Gross rental yield: median yearly Ejari rent per square foot divided by the median sale price per square foot.',
    mk: 'Market supply as of today: completed projects in each area, from the projects we track (developers and the Dubai Land Department project register). Counted in projects, not units.',
    up: 'Upcoming supply as of today: off-plan projects (launched or under construction) in each area, from the projects we track. Counted in projects, not units.',
    vol: 'Sales value: the total price of the homes sold in each area in the chosen period, from sales registered with the Dubai Land Department.',
    off: 'Off-plan share: the part of the homes sold in each area in the chosen period that were bought off-plan (from the developer, before completion).',
    sale: 'Projects on sale as of today: projects in each area whose developer is selling now (on sale, start of sales, pre-sale / EOI or announced).',
    prog: 'Construction progress as of today: the average building progress of the off-plan projects in each area, as reported in the Dubai Land Department project register.',
    sc: 'Service charges: the average yearly service charge in AED per square foot of the buildings we track in each area (as on the Service charges tab).',
    sup: 'Projects Status and Service charges figures come from the projects we track in each area today (developers and the Dubai Land Department project register). Property type and period do not apply to them.',
  };
  const isSup = () => !!METRICS[st.metric].supply;
  const TYPES = [['all', 'All'], ['apt', 'Apartments'], ['villa', 'Villas']];
  const WINDOWS = [['1y', '1Y'], ['6m', '6M'], ['3m', '3M']];
  const WIN_LONG = { '1y': 'last 12 months', '6m': 'last 6 months', '3m': 'last 3 months' };
  const WIN_PREV = { '1y': '12 months ago', '6m': 'previous 6 months', '3m': 'previous 3 months' };
  // Brand tones: Chalk -> Timberwolf -> Gold -> Raw Umber -> Deep Umber. Price change diverges: falls slate, rises umber.
  const RAMP = ['#F1EBDD', '#E2D3B4', '#CDB585', '#B39F74', '#9C7A4E', '#7A5938', '#4A3522'];
  const DIVERGE = ['#4F6D8A', '#7F97AD', '#B9C6D1', '#EFE9DD', '#D9C08E', '#B3894F', '#7A5938'];
  const MIN_SALES = 3;   // an area is coloured and labelled from 3 sales (18 Dec 2026; was 8, which left areas with details blank)
  const FEW_SALES = 8;   // under this, the hover card and the panel say the figure can swing
  const PROJECTS_URL = 'data/projects.json';
  const MARKET_URL = 'data/market.json';
  const PLACES_URL = 'data/places.json?v=1';

  const st = { metric: 'psf', type: 'all', win: '1y', q: '', open: null };
  try { Object.assign(st, JSON.parse(localStorage.getItem('obelum-market-map') || '{}'), { q: '', open: null }); } catch (e) { /* private mode */ }
  const urlP = new URLSearchParams(location.search);
  if (METRICS[urlP.get('m')]) st.metric = urlP.get('m');
  if (TYPES.some((t) => t[0] === urlP.get('t'))) st.type = urlP.get('t');
  if (WINDOWS.some((w) => w[0] === urlP.get('w'))) st.win = urlP.get('w');
  const save = () => {
    try { localStorage.setItem('obelum-market-map', JSON.stringify({ metric: st.metric, type: st.type, win: st.win })); } catch (e) { /* */ }
    try { const u = new URL(location.href); u.searchParams.set('m', st.metric); u.searchParams.set('t', st.type); u.searchParams.set('w', st.win); if (st.open) u.searchParams.set('a', st.open); else u.searchParams.delete('a'); history.replaceState(null, '', u); } catch (e) { /* */ }
  };

  let map, layer, data, shapes, scale, tip;
  const supply = new Map();      // area name -> { mk, up, ready: [names], off: [names] }
  const layers = new Map();      // area name -> leaflet layer

  /* ---------------------------------------------------------------- figures */
  function figures(name) {
    if (isSup()) { const x = supply.get(name); return x ? { n: 0, mk: x.mk, up: x.up, sale: x.sale, prog: x.prog, sc: x.sc, nPr: x.nPr } : null; }
    return sales(name);
  }
  // Every figure we have is shown (18 Dec 2026): when the chosen period has too few sales for an area (or none), its
  // figure comes from the next longer period (3M -> 6M -> 1Y) and is marked; failing that, the period with any sale.
  const LONGER = { '3m': ['3m', '6m', '1y'], '6m': ['6m', '1y'], '1y': ['1y'] };
  const mkOf = (t, a, m, w, c12) => ({ n: m.n || 0, psf: m.psf, chg: c12, yld: m.yld, off: m.off, vol: m.vol || 0, hist: t.hist, rent: t.rent_psf, recent: a.recent || [], win: w, fb: false });
  const winOf = () => (st.metric === 'chg' ? '1y' : st.win);   // the period a figure covers
  function sales(name, exact) {
    const a = data && data.areas[name]; if (!a || !a.t || !a.t[st.type]) return null;
    const t = a.t[st.type], ms = t.m || {};
    // Capital appreciation is always over the past 12 months (18 Dec 2026), whatever period is chosen
    const c12 = ms['1y'] && ms['1y'].chg != null ? ms['1y'].chg : null;
    if (st.metric === 'chg' && !exact) return ms['1y'] ? { ...mkOf(t, a, ms['1y'], '1y', c12), fb: false } : null;
    const mk = (m, w) => ({ n: m.n || 0, psf: m.psf, chg: c12, yld: m.yld, off: m.off, vol: m.vol || 0, hist: t.hist, rent: t.rent_psf, recent: a.recent || [], win: w, fb: w !== st.win });
    if (exact) return ms[st.win] ? mk(ms[st.win], st.win) : null;
    const has = (m) => m && (st.metric === 'n' || isSup() || m[st.metric] != null);
    for (const w of LONGER[st.win]) if (has(ms[w]) && (ms[w].n || 0) >= MIN_SALES) return mk(ms[w], w);
    for (const w of LONGER[st.win]) if (has(ms[w]) && (ms[w].n || 0) > 0) return mk(ms[w], w);
    return ms[st.win] ? mk(ms[st.win], st.win) : null;
  }
  const value = (f) => (f ? (st.metric === 'n' ? f.n : f[st.metric]) : null);
  const usable = (f) => (isSup() ? !!(f && value(f) != null && (METRICS[st.metric].zero || value(f) > 0)) : f && f.n > 0 && value(f) != null);
  const flagged = (f) => (isSup() ? !!(f && st.metric === 'prog' && f.nPr === 1) : !!(f && (f.fb || f.n < MIN_SALES)));   // figure from a longer period, from very few sales, or progress of one project   // figure from a longer period, or from very few sales
  window.addEventListener('unhandledrejection', (e) => console.error('market-map', e.reason));

  // Capital appreciation over the past 12 months (18 Dec 2026): the data job keeps one year of sales, so it has no
  // earlier year to compare a whole year with. Instead: the median price/sqft of the latest three months against the
  // first three months of the 12 (each side from at least 10 sales, months weighted by their sales).
  function fill12(d) {
    Object.values((d && d.areas) || {}).forEach((a) => Object.values(a.t || {}).forEach((t) => {
      const y = t.m && t.m['1y'], h = t.hist || [];
      if (!y || y.chg != null || h.length < 12) return;
      const side = (rows) => { const n = rows.reduce((s, r) => s + (r[2] || 0), 0); return n >= 10 ? rows.reduce((s, r) => s + r[1] * (r[2] || 0), 0) / n : null; };
      const a0 = side(h.slice(0, 3)), a1 = side(h.slice(-3));
      if (a0 && a1) { y.chg = Math.round(1000 * (a1 / a0 - 1)) / 10; y.c12 = 1; }
    }));
  }
  function buildScale() {
    const vals = [];
    layers.forEach((_, name) => { const f = figures(name); if (usable(f)) vals.push(value(f)); });
    vals.sort((a, b) => a - b);
    const q = (p) => (vals.length ? vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))] : 0);
    if (METRICS[st.metric].diverging) {
      const lim = Math.max(Math.abs(q(0.05)), Math.abs(q(0.95)), 1);
      scale = { lo: -lim, hi: lim, ramp: DIVERGE, at: (v) => Math.max(0, Math.min(1, (v + lim) / (2 * lim))), count: vals.length };
    } else {
      const lo = q(0.05), hi = q(0.95), logish = !METRICS[st.metric].linear && st.metric !== 'yld';
      const tr = (v) => (logish ? Math.log(Math.max(v, 1)) : v);
      scale = { lo, hi, ramp: RAMP, at: (v) => (hi > lo ? Math.max(0, Math.min(1, (tr(v) - tr(lo)) / (tr(hi) - tr(lo)))) : 0.5), count: vals.length };
    }
  }
  function colour(v) {
    const r = scale.ramp, t = scale.at(v) * (r.length - 1), i = Math.floor(t), f = t - i;
    if (i >= r.length - 1) return r[r.length - 1];
    const a = r[i].match(/\w\w/g).map((h) => parseInt(h, 16)), b = r[i + 1].match(/\w\w/g).map((h) => parseInt(h, 16));
    return '#' + a.map((x, k) => Math.round(x + (b[k] - x) * f).toString(16).padStart(2, '0')).join('');
  }
  function style(feature) {
    const name = feature.properties.n, f = figures(name), sel = st.open === name;
    const hit = st.q && nk(name).includes(nk(st.q));
    if (!usable(f) || !scale) return { color: sel ? '#F7F5F1' : 'rgba(247,245,241,.45)', weight: sel ? 2.5 : 0.7, fillColor: '#2D302F', fillOpacity: view.fill ? 0.35 : 0, dashArray: '2 4' };
    if (!view.fill) return { color: sel ? '#B39F74' : 'rgba(247,245,241,.85)', weight: sel ? 3.2 : 1.1, fillColor: '#2D302F', fillOpacity: 0, dashArray: null };
    return { color: sel ? '#2D302F' : hit ? '#F7F5F1' : 'rgba(247,245,241,.85)', weight: sel ? 3.2 : hit ? 2.6 : 0.9, fillColor: colour(value(f)), fillOpacity: st.q && !hit ? 0.35 : 0.82, dashArray: null };
  }

  /* -------------------------------------------------------------------- map */
  const HOME = [25.12, 55.25];                                   // whole of Dubai, menu hidden
  const COAST = [[25.075, 55.09], [25.225, 55.25]];             // Palm Jumeirah and Jumeirah: the quarter left beside the menu (on the left; the menu comes from the right since 18 Dec 2026)
  const view = { base: 'sat', fill: true };
  try { Object.assign(view, JSON.parse(localStorage.getItem('obelum-market-map-view') || '{}')); } catch (e) { /* */ }
  const saveView = () => { try { localStorage.setItem('obelum-market-map-view', JSON.stringify(view)); } catch (e) { /* */ } };
  let baseLayers;
  function initMap() {
    // Turning the map, like the Map page (17 Dec 2026): two fingers or Shift + drag, the compass and the turn buttons.
    const canRotate = !!L.Map.prototype.setBearing;
    map = L.map($('[data-mm-map]'), Object.assign({ zoomControl: false, minZoom: 9, maxZoom: 17, zoomSnap: 0.5 },
      canRotate ? { rotate: true, touchRotate: true, shiftKeyRotate: true, bearing: 0, rotateControl: { closeOnZeroBearing: false, position: 'bottomright' } } : {})).setView(HOME, 11);
    map.setMaxBounds([[24.3, 54.1], [25.9, 56.3]]);   // after the view (leaflet-rotate needs a centre first); wide enough that the menu can cover the west
    homeView(false);
    if (canRotate && map._setPitchAndBearing) {   // the flat map is never tilted; tilt lives in the 3D view
      const setPB = map._setPitchAndBearing;
      map._setPitchAndBearing = function (pitch, bearing) { return setPB.call(this, 0, bearing); };
      if (map.touchPitch) map.touchPitch.disable();
      map.setPitch(0);
    }
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    if (map.attributionControl) map.attributionControl.setPrefix(false);
    baseLayers = {
      sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics', keepBuffer: 4 }),
      map: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Map &copy; Esri, HERE, Garmin, OpenStreetMap contributors', keepBuffer: 4 }),
    };
    setBase();
    map.createPane('mmLabels'); map.getPane('mmLabels').style.zIndex = 450; map.getPane('mmLabels').style.pointerEvents = 'none';
    map.on('moveend', labels);   // labels are drawn for the part of the map in view
    map.on('rotate', labels);
    map.on('click', () => closePanel());
    tools(canRotate);
    // The data menu opening or closing (market.js): beside the menu show the coast, without it the whole city
    document.addEventListener('obelum:mdrawer', () => homeView(true));
  }
  function setBase() {
    const want = baseLayers[view.base] || baseLayers.sat;
    Object.values(baseLayers).forEach((l) => { if (l !== want && map.hasLayer(l)) map.removeLayer(l); });
    if (!map.hasLayer(want)) want.addTo(map);
    $('[data-mm-root]').classList.toggle('is-street', view.base === 'map');
    if (gl) { glReady = false; gl.setStyle(glStyle(), { diff: false }); }
  }
  // How much of the map the data menu covers from the right (its final width, also while it slides)
  function hiddenRight() {
    const app = document.querySelector('.mdapp'), dr = document.querySelector('.mdrawer');
    if (!app || !dr || !app.classList.contains('is-data')) return 0;
    const box = map.getContainer().getBoundingClientRect();
    return Math.max(0, box.right - (app.getBoundingClientRect().right - dr.offsetWidth));
  }
  function homeView(animate) {
    const box = map.getContainer(), cover = hiddenRight(), visW = box.clientWidth - cover;
    if (cover && visW >= 180) {
      if (gl) { gl.fitBounds([[COAST[0][1], COAST[0][0]], [COAST[1][1], COAST[1][0]]], { padding: { right: cover + 16, top: 16, left: 16, bottom: 16 }, duration: animate ? 800 : 0 }); return; }
      // Worked out by hand (fitBounds' side padding is off on a turned map): zoom that fits the coast in the
      // uncovered strip, then the map centre moved right by half the covered width, so the coast sits mid-strip.
      const bb = L.latLngBounds(COAST), z = Math.min(13, map.getBoundsZoom(bb, false, L.point(cover + 32, 32)));
      const th = ((map.getBearing ? map.getBearing() : 0) * Math.PI) / 180, d = cover / 2;
      const centre = map.unproject(map.project(bb.getCenter(), z).add(L.point(d * Math.cos(th), -d * Math.sin(th))), z);
      if (animate) map.flyTo(centre, z, { duration: 0.8 }); else map.setView(centre, z);
    } else if (gl) gl.flyTo({ center: [HOME[1], HOME[0]], zoom: 10, duration: animate ? 800 : 0 });
    else if (animate) map.flyTo(HOME, 11, { duration: 0.8 }); else map.setView(HOME, 11);
  }

  /* ------------------------------------------------------- map tools (like the Map page) */
  // Top left: locate, layers (satellite / street map, area colours), 3D, compass and the turn buttons.
  const SVG = (d, w = 17) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  function tools(canRotate) {
    const t = document.createElement('div'); t.className = 'mm-tools';
    t.innerHTML = `<button type="button" class="mm-tool" data-mm-locate aria-label="Show my location" title="My location">${SVG('<circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="7.5"/><path d="M12 1.8v3M12 19.2v3M1.8 12h3M19.2 12h3"/>')}</button>
      <div class="mm-dd" data-mm-dd><button type="button" class="mm-tool" data-mm-dd-btn aria-expanded="false" aria-label="Map layers" title="Layers">${SVG('<path d="M12 3.5 21 8.5l-9 5-9-5z"/><path d="M5.6 11.1 3 12.5l9 5 9-5-2.6-1.4"/><path d="M5.6 15.1 3 16.5l9 5 9-5-2.6-1.4"/>')}</button>
        <div class="mm-pop mm-pop--layers" data-mm-pop hidden>
          <div class="mm-pop__head"><strong>Layers</strong></div>
          <div class="mm-seg mm-seg--full" role="radiogroup" aria-label="Map style"><button type="button" data-mm-base="sat">Satellite</button><button type="button" data-mm-base="map">Map</button></div>
          <label class="mm-sw"><span>Show area colours</span><input type="checkbox" data-mm-fill><i aria-hidden="true"></i></label>
        </div></div>
      <button type="button" class="mm-tool" data-mm-3d aria-pressed="false" aria-label="3D view" title="3D view">${SVG('<path d="M12 2.8 20 7.3v9.4l-8 4.5-8-4.5V7.3z"/><path d="M4 7.3l8 4.5 8-4.5M12 11.8v9.4"/>')}</button>`;
    $('.mm-stage').appendChild(t);
    const sync = () => {
      t.querySelectorAll('[data-mm-base]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mmBase === view.base)));
      $('[data-mm-fill]', t).checked = view.fill;
    };
    sync();
    t.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mm-base]'); if (b) { view.base = b.dataset.mmBase; saveView(); sync(); setBase(); }
      if (e.target.closest('[data-mm-locate]')) map.locate({ setView: false, enableHighAccuracy: true });   // the map glides there (below)
      if (e.target.closest('[data-mm-3d]')) toggle3d();
    });
    $('[data-mm-fill]', t).addEventListener('change', (e) => { view.fill = e.target.checked; saveView(); restyle(); if (gl) paint3d(); });
    // My location (18 Dec 2026): a soft glide to the spot (zooms out, travels, zooms in) and the blue you-are-here dot
    let me = null;
    map.on('locationfound', (e) => {
      if (me) me.setLatLng(e.latlng); else me = L.marker(e.latlng, { interactive: false, keyboard: false, zIndexOffset: 2000, icon: L.divIcon({ className: 'mm-me', iconSize: [18, 18], iconAnchor: [9, 9], html: '<i></i>' }) }).addTo(map);
      if (gl) gl.flyTo({ center: [e.latlng.lng, e.latlng.lat], zoom: 13, pitch: 55, duration: 2200, curve: 1.6, essential: true });
      else map.flyTo(e.latlng, Math.max(map.getZoom(), 14), { duration: 1.8, easeLinearity: 0.15 });
    });
    if (!canRotate) return;
    // Compass (point north again) next to the 3D button, then the two-half turn button, 15 degrees a click
    if (map.rotateControl && map.rotateControl.getContainer) { const rc = map.rotateControl.getContainer(); rc.classList.add('mm-north'); t.appendChild(rc); }
    const rot = document.createElement('div'); rot.className = 'mm-rot'; rot.setAttribute('role', 'group'); rot.setAttribute('aria-label', 'Turn the map');
    rot.innerHTML = `<button type="button" data-rot="15" aria-label="Turn the map clockwise">${SVG('<path d="M13.5 19.6A8 8 0 0 1 9.2 4.6"/><path d="M8.2 2.6 11.6 4.4 9.6 7.6"/>', 19)}</button><button type="button" data-rot="-15" aria-label="Turn the map counter-clockwise">${SVG('<path d="M10.5 19.6A8 8 0 0 0 14.8 4.6"/><path d="M15.8 2.6 12.4 4.4 14.4 7.6"/>', 19)}</button>`;
    t.appendChild(rot);
    let hold = null;
    const turn = (d) => {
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
  }

  /* --------------------------------------------------------------- 3D view */
  // The cube button: the areas stand up, each as tall as its figure and in its colour, on the satellite photo
  // or the street map (MapLibre, loaded on the first tap). Turn and tilt: right-drag or Ctrl + drag, two fingers.
  let gl = null, glBox = null, glLoading = null, glReady = false, glWired = false;
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
  function loadGL() {
    if (window.maplibregl) return Promise.resolve();
    if (glLoading) return glLoading;
    glLoading = new Promise((res, rej) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'assets/vendor/maplibre/maplibre-gl.css?v=5.24.2'; document.head.appendChild(l);
      const sc = document.createElement('script'); sc.src = 'assets/vendor/maplibre/maplibre-gl.js?v=5.24.2'; sc.onload = res; sc.onerror = () => { glLoading = null; rej(new Error('3D could not load')); };
      document.head.appendChild(sc);
    });
    return glLoading;
  }
  function glStyle() {
    const tiles = view.base === 'map' ? ESRI + '/World_Street_Map/MapServer/tile/{z}/{y}/{x}' : ESRI + '/World_Imagery/MapServer/tile/{z}/{y}/{x}';
    return { version: 8, sources: { base: { type: 'raster', tiles: [tiles], tileSize: 256, maxzoom: 19, attribution: view.base === 'map' ? 'Map &copy; Esri, HERE, Garmin, OpenStreetMap contributors' : 'Imagery &copy; Esri, Maxar, Earthstar Geographics' } },
      layers: [{ id: 'base', type: 'raster', source: 'base' }] };
  }
  function areas3d() {
    return { type: 'FeatureCollection', features: shapes.features.map((f) => {
      const n = f.properties.n, fg = figures(n), ok = usable(fg) && scale;
      const t = ok ? scale.at(value(fg)) : 0;
      return { type: 'Feature', geometry: f.geometry, properties: { n, c: ok ? colour(value(fg)) : '#2D302F', h: ok ? 60 + t * 1600 : 0, o: ok ? 1 : 0, sel: st.open === n ? 1 : 0 } };
    }) };
  }
  function paint3d() {
    if (!gl || !glReady) return;   // isStyleLoaded() waits for every photo tile, so a flag set on style.load instead
    const data3 = areas3d();
    if (gl.getSource('areas')) gl.getSource('areas').setData(data3);
    else {
      gl.addSource('areas', { type: 'geojson', data: data3 });
      gl.addLayer({ id: 'areas-x', type: 'fill-extrusion', source: 'areas', filter: ['==', ['get', 'o'], 1], paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0.88 } });
      gl.addLayer({ id: 'areas-l', type: 'line', source: 'areas', paint: { 'line-color': ['case', ['==', ['get', 'sel'], 1], '#B39F74', 'rgba(247,245,241,0.4)'], 'line-width': ['case', ['==', ['get', 'sel'], 1], 3, 0.8] } });
    }
    if (!glWired) {
      glWired = true;
      gl.on('click', 'areas-x', (e) => { const f = e.features && e.features[0]; if (f) openPanel(f.properties.n); });
      gl.on('mousemove', 'areas-x', (e) => { const f = e.features && e.features[0]; gl.getCanvas().style.cursor = 'pointer'; if (f) hover(f.properties.n, e); });
      gl.on('mouseleave', 'areas-x', () => { gl.getCanvas().style.cursor = ''; if (tip) tip.hidden = true; });
    }
    gl.setPaintProperty('areas-x', 'fill-extrusion-opacity', view.fill ? 0.88 : 0);
    build3dLabels();
  }

  /* ------------------------------------------------- 3D: the figures on top of the blocks (18 Dec 2026) */
  // One label per area, sitting on the roof of its block: the centroid projected to the screen, then lifted by the
  // block's height (metres x pixels per metre at that spot x sine of the tilt). Placed again on every map move;
  // bigger areas first, and a label that would overlap one already placed is left out.
  let lbl3 = null, lbl3Items = [], lbl3Raf = 0;
  function build3dLabels() {
    if (!gl || !glBox) return;
    if (!lbl3) { lbl3 = document.createElement('div'); lbl3.className = 'mm-3dlbls'; glBox.appendChild(lbl3); }
    const M = METRICS[st.metric], items = [];
    if (scale) layers.forEach((l, name) => {
      const f = figures(name); if (!usable(f)) return;
      (spots.get(name) || [{ ...centre(l), r: 50 }]).forEach((sp) => {   // every piece of the area
        const el = document.createElement('div'); el.className = 'mm-lbl mm-lbl--3d' + (flagged(f) ? ' mm-lbl--fb' : '');
        el.innerHTML = `<div class="mm-lbl__in"><b>${esc(M.list(value(f)))}${flagged(f) ? '*' : ''}</b><span>${esc(name)}</span></div>`;
        items.push({ name, lng: sp.lng, lat: sp.lat, size: 2 * sp.r, h: view.fill ? 60 + scale.at(value(f)) * 1600 : 0, el });
      });
    });
    items.sort((a, b) => b.size - a.size);
    lbl3.replaceChildren(...items.map((x) => x.el));
    lbl3Items = items;
    place3dLabels();
  }
  function place3dLabels() {
    lbl3Raf = 0;
    if (!gl || !lbl3) return;
    const W = gl.getCanvas().clientWidth, H = gl.getCanvas().clientHeight, z = gl.getZoom();
    const pitch = (gl.getPitch() * Math.PI) / 180, side = ((gl.getBearing() + 90) * Math.PI) / 180;   // ground direction of the screen's x axis
    const placed = [];
    lbl3.classList.toggle('is-names', z >= 11);
    for (const x of lbl3Items) {
      const p = gl.project([x.lng, x.lat]);
      const k = 100 / 111320, q = gl.project([x.lng + (k * Math.sin(side)) / Math.cos((x.lat * Math.PI) / 180), x.lat + k * Math.cos(side)]);
      const ppm = Math.hypot(q.x - p.x, q.y - p.y) / 100;            // pixels per metre at this spot
      const px = p.x, py = p.y - x.h * ppm * Math.sin(pitch);
      const big = z >= 11 && x.size * ppm >= 60;
      let show = ppm > 0 && x.size * ppm >= 10 && px > -40 && px < W + 40 && py > -20 && py < H + 20;
      if (show) {
        const bw = big ? 110 : 52, bh = big ? 36 : 20, box = [px - bw / 2, py - bh / 2, px + bw / 2, py + bh / 2];
        if (placed.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) show = false; else placed.push(box);
      }
      x.el.hidden = !show;
      if (show) x.el.classList.toggle('is-small', !big);
      if (show) x.el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
    }
  }
  const queue3dLabels = () => { if (!lbl3Raf) lbl3Raf = requestAnimationFrame(place3dLabels); };
  function toggle3d() {
    const b = $('[data-mm-3d]'), root = $('[data-mm-root]');
    if (gl) {   // back to the flat map, at the same place, zoom and turn
      const c = gl.getCenter(); map.setView([c.lat, c.lng], gl.getZoom() + 1, { animate: false });
      if (map.setBearing) map.setBearing(-gl.getBearing());
      glPoi = []; gl.remove(); gl = null; glReady = false; glWired = false; glBox.remove(); glBox = null; lbl3 = null; lbl3Items = [];
      b.setAttribute('aria-pressed', 'false'); root.classList.remove('is-3d'); return;
    }
    if (!shapes) return;
    b.classList.add('is-busy');
    loadGL().then(() => {
      glBox = document.createElement('div'); glBox.className = 'mm-3d'; $('.mm-stage').insertBefore(glBox, $('.mm-map').nextSibling);
      const c = map.getCenter();
      gl = new maplibregl.Map({ container: glBox, style: glStyle(), center: [c.lng, c.lat], zoom: map.getZoom() - 1,
        bearing: map.getBearing ? -map.getBearing() : 0, pitch: 0, maxPitch: 70, attributionControl: { compact: true } });
      gl.on('style.load', () => { const first = !glReady && !glWired; glReady = true; paint3d(); places3d(); if (first) gl.easeTo({ pitch: 55, bearing: gl.getBearing() - 20, duration: 900 }); });
      gl.on('click', (e) => { if (!gl.queryRenderedFeatures(e.point, { layers: ['areas-x'] }).length) closePanel(); });
      gl.on('move', queue3dLabels); gl.on('resize', queue3dLabels);
      b.setAttribute('aria-pressed', 'true'); root.classList.add('is-3d');
    }).catch(() => {}).finally(() => b.classList.remove('is-busy'));
  }
  function draw() {
    if (!spots.size) buildSpots();
    if (layer) map.removeLayer(layer);
    layers.clear();
    layer = L.geoJSON(shapes, {
      style,
      onEachFeature: (feat, l) => {
        layers.set(feat.properties.n, l);
        l.on('mousemove', (e) => hover(feat.properties.n, e));
        l.on('mouseout', () => { if (tip) tip.hidden = true; });
        l.on('click', (e) => { L.DomEvent.stopPropagation(e); openPanel(feat.properties.n); });
      },
    }).addTo(map);
    if (placeLayers && placeLayers.metro && map.hasLayer(placeLayers.metro)) placeLayers.metro.eachLayer((l) => l.bringToFront());
    labels();
  }
  /* --------------------------------------------- where an area's figure sits (18 Dec 2026, afternoon)
     The point deepest inside the shape (pole of inaccessibility, the "polylabel" method), not its centroid: the
     centroid of a shape that curls round others (Al Barsha South around JVC) falls in a neighbour, put the label in
     the wrong area and pushed the neighbour's own label off. Worked out once per shape, in lon x cos(lat) / lat. */
  const spots = new Map();   // area name -> { lat, lng, r } (r: metres from the spot to the shape's nearest edge)
  function ringDist(x, y, rings) {   // signed distance to the nearest edge, positive inside
    let inside = false, min = Infinity;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [ax, ay] = r[i], [bx, by] = r[j];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      let dx = bx - ax, dy = by - ay, t = 0;
      if (dx || dy) t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      const ex = ax + t * dx - x, ey = ay + t * dy - y; min = Math.min(min, ex * ex + ey * ey);
    }
    return (inside ? 1 : -1) * Math.sqrt(min);
  }
  function polylabel(rings) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of rings[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const size = Math.min(x1 - x0, y1 - y0); if (!(size > 0)) return [x0, y0, 0];
    const cell = (x, y, h) => { const d = ringDist(x, y, rings); return { x, y, h, d, max: d + h * Math.SQRT2 }; };
    const q = [], push = (c) => { let lo = 0, hi = q.length; while (lo < hi) { const m = (lo + hi) >> 1; if (q[m].max < c.max) lo = m + 1; else hi = m; } q.splice(lo, 0, c); };
    let h = size / 2;
    for (let x = x0; x < x1; x += size) for (let y = y0; y < y1; y += size) push(cell(x + h, y + h, h));
    let best = cell((x0 + x1) / 2, (y0 + y1) / 2, 0);
    const prec = size / 200;
    for (let n = 0; q.length && n < 4000; n++) {
      const c = q.pop();
      if (c.d > best.d) best = c;
      if (c.max - best.d <= prec) continue;
      h = c.h / 2; push(cell(c.x - h, c.y - h, h)); push(cell(c.x + h, c.y - h, h)); push(cell(c.x - h, c.y + h, h)); push(cell(c.x + h, c.y + h, h));
    }
    return [best.x, best.y, Math.max(0, best.d)];
  }
  function buildSpots() {
    spots.clear();
    shapes.features.forEach((f) => {
      const g = f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      // one spot per separate piece of the area (33 areas have several: Al Quoz Industrial has 4), biggest first
      const parts = polys.map((pp) => {
        const k = Math.cos((pp[0][0][1] * Math.PI) / 180), rings = pp.map((r) => r.map(([lo, la]) => [lo * k, la]));
        const [x, y, d] = polylabel(rings);
        return { lat: y, lng: x / k, r: d * 111320, k, rings };
      }).sort((a, b) => b.r - a.r);
      if (parts.length) spots.set(f.properties.n, parts);
    });
  }

  // A long name on two balanced lines (Dubai South / Residential District), a short one on one line
  function nameLines(n) {
    const w = n.split(' '); if (n.length <= 14 || w.length < 2) return [n];
    let best = [n], worst = Infinity;
    for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '), m = Math.max(a.length, b.length); if (m < worst) { worst = m; best = [a, b]; } }
    return best;
  }
  let labelLayer;
  function labels() {
    if (labelLayer) map.removeLayer(labelLayer);
    labelLayer = L.layerGroup().addTo(map);
    const z = map.getZoom(), M = METRICS[st.metric], items = [], view = map.getBounds().pad(0.1);
    layers.forEach((l, name) => {
      const f = figures(name); if (!usable(f)) return;
      (spots.get(name) || []).forEach((sp, i) => {   // every piece of the area; the extra pieces only when roomy enough
        const at = L.latLng(sp.lat, sp.lng); if (!view.contains(at)) return;
        const mpp = (156543.03 * Math.cos((sp.lat * Math.PI) / 180)) / Math.pow(2, z);
        const room = (2 * sp.r) / mpp;                                 // width of the piece's widest open space, in pixels
        if (room < (i ? 36 : 10)) return;                              // a sliver: its figure shows from the next zoom in
        items.push({ name, at, sp, p: map.latLngToContainerPoint(at), room, extra: i > 0, txt: M.list(value(f)) + (flagged(f) ? '*' : ''), fl: flagged(f) });
      });
    });
    // Every area with a figure shows it (18 Dec 2026). Two passes (18 Dec 2026, evening): first every figure, roomiest
    // areas first, in small type when the normal one would touch a placed figure (only a figure that would sit on
    // another one waits for the next zoom in); then the names, so a name never costs an area its figure. Each area's
    // main piece carries its name like the Map page's area names (white capitals, soft shadow, no tag), under its
    // figure, else above it, else slid to a free spot still inside the area; a long name goes on two lines.
    items.sort((x, y) => (x.extra - y.extra) || (y.room - x.room));
    const placed = [], hit = (b) => placed.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    const figBox = (x, small) => { const w = x.txt.length * (small ? 6.4 : 8) + 6, h = small ? 13 : 17; return [x.p.x - w / 2, x.p.y - h / 2, x.p.x + w / 2, x.p.y + h / 2]; };
    const shown = [];
    items.forEach((x) => {
      let sm = x.room < 46, box = figBox(x, sm);
      if (hit(box) && !sm) { sm = true; box = figBox(x, true); }
      if (hit(box)) return;
      placed.push(box); x.sm = sm; x.box = box; shown.push(x);
      // a zero-size icon at the spot, the text box moved back by half its size (Leaflet's own transform would undo a
      // CSS one on the icon itself)
      L.marker(x.at, { pane: 'mmLabels', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'mm-lbl' + (sm ? ' mm-lbl--sm' : '') + (x.fl ? ' mm-lbl--fb' : ''), html: `<div class="mm-lbl__in"><b>${esc(x.txt)}</b></div>`, iconSize: [0, 0], iconAnchor: [0, 0] }) }).addTo(labelLayer);
    });
    if (z < 10) return;
    // name pass: areas by their main piece's room; when no spot by the main piece is free, the area's other pieces
    const byArea = new Map();
    shown.forEach((x) => { if (!byArea.has(x.name)) byArea.set(x.name, []); byArea.get(x.name).push(x); });
    [...byArea.values()].filter((g) => g.some((x) => x.room >= (z >= 12 ? 30 : 20)))   // any piece whose figure is shown
      .sort((a, b) => Math.max(...b.map((x) => x.room)) - Math.max(...a.map((x) => x.room))).forEach((g) => {
        const cw = z >= 12 ? 8.2 : 7.2, lh = z >= 12 ? 13 : 12;   // names a size smaller in the city view, so more of them fit
        const nl = nameLines(g[0].name), w = Math.max(...nl.map((t) => t.length)) * cw + 4, h = nl.length * lh + 2;
        for (const x of [...g].sort((a, b) => b.room - a.room)) {
          const cx = (x.box[0] + x.box[2]) / 2, cy = (x.box[1] + x.box[3]) / 2, fw = (x.box[2] - x.box[0]) / 2;
          const under = x.box[3] + h / 2, over = x.box[1] - h / 2;
          const inArea = (pt) => { const ll = map.containerPointToLatLng(L.point(pt[0], pt[1])); return ringDist(ll.lng * x.sp.k, ll.lat, x.sp.rings) > 0; };
          const tries = [[cx, under], [cx, over], [cx - fw - w / 2 - 2, cy], [cx + fw + w / 2 + 2, cy], [cx - w / 2, under], [cx + w / 2, under],
            [cx - w / 2, over], [cx + w / 2, over], [cx, under + h], [cx, over - h], [cx - w / 2, under + h], [cx + w / 2, under + h], [cx - w / 2, over - h], [cx + w / 2, over - h],
            [cx - fw - w / 2 - 2, cy - h], [cx + fw + w / 2 + 2, cy - h], [cx - fw - w / 2 - 2, cy + h], [cx + fw + w / 2 + 2, cy + h]];
          for (let k = 0; k < tries.length; k++) {
            const [px, py] = tries[k], b = [px - w / 2, py - h / 2, px + w / 2, py + h / 2];
            if (hit([b[0] + 3, b[1] + 1, b[2] - 3, b[3] - 1]) || (k > 1 && !inArea([px, py]))) continue;   // glyphs' side space may touch
            placed.push(b);
            L.marker(map.containerPointToLatLng(L.point(px, py)), { pane: 'mmLabels', interactive: false, keyboard: false,
              icon: L.divIcon({ className: 'mm-lbl mm-lbl--name' + (z >= 12 ? '' : ' mm-lbl--city'), html: `<div class="mm-lbl__in"><span>${nl.map(esc).join('<br>')}</span></div>`, iconSize: [0, 0], iconAnchor: [0, 0] }) }).addTo(labelLayer);
            return;
          }
        }
      });
  }
  // Middle of an area: the centroid of its shape (as Leaflet places a polygon's tooltip), else the middle of its box
  function centre(l) { try { const c = l.getCenter(); if (c && isFinite(c.lat)) return c; } catch (e) { /* not on the map yet */ } return l.getBounds().getCenter(); }
  function restyle() { if (layer) layer.setStyle(style); labels(); if (gl) paint3d(); }

  function hover(name, e) {
    if (matchMedia('(hover: none)').matches) return;
    if (!tip) { tip = document.createElement('div'); tip.className = 'mm-tip'; document.body.appendChild(tip); }
    const f = figures(name), M = METRICS[st.metric];
    tip.innerHTML = `<strong>${esc(name)}</strong>` + (usable(f)
      ? `<b>${esc(M.fmt(value(f)))}</b><small>${esc(M.label)} · ${isSup() ? 'as of today' : `${esc(TYPES.find((t) => t[0] === st.type)[1].toLowerCase().replace('all', 'all homes'))} · ${esc(WIN_LONG[winOf()])}`}</small>`
      : `<small>${isSup() ? 'No projects we track here' : 'Not enough sales to show this figure'}</small>`)
      + (usable(f) && !isSup() && f.fb ? `<small class="mm-tip__few">No or too few sales in the ${esc(WIN_LONG[st.win])}: figure from the ${esc(WIN_LONG[f.win])}</small>` : '')
      + (usable(f) && !isSup() && f.n < FEW_SALES ? `<small class="mm-tip__few">Only ${f.n} ${f.n === 1 ? 'sale' : 'sales'}: the figure can swing</small>` : '')
      + more(name) + '<span>Click for details</span>';
    tip.hidden = false;
    const x = e.originalEvent.clientX, y = e.originalEvent.clientY;
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, x + 14) + 'px';
    tip.style.top = Math.max(8, y - tip.offsetHeight - 12) + 'px';
  }

  // The other figures of an area (18 Dec 2026): shown under the main one in the hover card
  function extras(name) {
    const out = [], f = sales(name), sp = supply.get(name);
    if (f && f.n) {
      if (st.metric !== 'psf' && f.psf) out.push(['psf', 'Price / sqft', 'AED ' + Math.round(f.psf).toLocaleString()]);
      if (st.metric !== 'chg' && f.chg != null && f.n >= FEW_SALES) out.push(['chg', 'Capital appreciation', METRICS.chg.fmt(f.chg), f.chg > 0 ? 'up' : f.chg < 0 ? 'down' : '']);
      if (st.metric !== 'n') out.push(['n', 'Sales', `${f.n.toLocaleString()}${f.vol ? ' · AED ' + aed(f.vol) : ''}`]);
      if (st.metric !== 'yld' && f.yld != null) out.push(['yld', 'Gross yield', METRICS.yld.fmt(f.yld)]);
      if (f.rent) out.push(['rent', 'Rent / sqft a year', 'AED ' + Math.round(f.rent).toLocaleString()]);
      if (f.off != null) out.push(['off', 'Off-plan share', `${Math.round(f.off)}% of sales`]);
    }
    if (sp) {
      if (st.metric !== 'mk') out.push(['mk', 'Completed projects', sp.mk.toLocaleString()]);
      if (st.metric !== 'up') out.push(['up', 'Off-plan projects', sp.up.toLocaleString()]);
      if (st.metric !== 'sale' && sp.sale) out.push(['sale', 'Projects on sale', sp.sale.toLocaleString()]);
      if (st.metric !== 'prog' && sp.prog != null) out.push(['prog', 'Construction progress', `${Math.round(sp.prog)}% avg · ${sp.nPr} ${sp.nPr === 1 ? 'project' : 'projects'}`]);
      if (st.metric !== 'sc' && sp.sc != null) out.push(['sc', 'Service charge', `AED ${sp.sc.toFixed(1)} /sqft`]);
    }
    return out;
  }
  function more(name) {
    const x = extras(name); if (!x.length) return '';
    return `<dl>${x.map(([, k, v, c]) => `<div${c ? ` class="is-${c}"` : ''}><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
  }
  // Two short figures under each name in the ranking (18 Dec 2026)
  function subline(name) {
    const f = sales(name), sp = supply.get(name), bits = [];
    if (isSup()) { if (sp) { if (st.metric === 'prog') bits.push(`${sp.nPr} with DLD progress`); if (st.metric === 'sc') bits.push(`${sp.nSc} ${sp.nSc === 1 ? 'building' : 'buildings'}`); bits.push(`${sp.mk} completed`, `${sp.up} off-plan`); } if (f && f.psf) bits.push('AED ' + Math.round(f.psf).toLocaleString() + '/sqft'); }
    else if (f) {
      if (st.metric !== 'n') bits.push(`${f.n.toLocaleString()} sales`);
      if (st.metric !== 'psf' && f.psf) bits.push('AED ' + Math.round(f.psf).toLocaleString() + '/sqft');
      if (st.metric !== 'chg' && f.chg != null) bits.push(METRICS.chg.fmt(f.chg));
      if (st.metric !== 'yld' && f.yld != null) bits.push(METRICS.yld.fmt(f.yld) + ' yield');
    }
    return bits.slice(0, 3).join(' · ');
  }

  /* --------------------------------------------------------------- controls */
  function controls() {
    document.querySelectorAll('[data-mm-metric]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mmMetric === st.metric)));
    document.querySelectorAll('[data-mm-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mmType === st.type)));
    document.querySelectorAll('[data-mm-win]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mmWin === st.win)));
    // Supply is a count as of today: property type and period don't apply to it
    document.querySelectorAll('[data-mm-segs]').forEach((g) => g.classList.toggle('is-off', isSup()));
    document.querySelectorAll('[data-mm-segs] button').forEach((b) => { b.disabled = isSup(); });
    if (st.metric === 'chg') document.querySelectorAll('[data-mm-win]').forEach((b) => { b.disabled = true; b.closest('[data-mm-segs]').classList.add('is-off'); });   // always 12 months
    const nm = $('[data-mm-metric-name]'); if (nm) nm.textContent = METRICS[st.metric].label;
    const info = $('[data-mm-info]'); if (info) info.innerHTML = `<div class="mm-pop__head"><strong>${esc(METRICS[st.metric].label)}</strong></div><p>${esc(INFO[st.metric])}</p><small>${isSup() ? (st.metric === 'prog' ? 'Source: Dubai Land Department project register, via Obelum project data.' : 'Source: Obelum project data.') : 'Source: Dubai Land Department open data (sales and Ejari rents).'} Figures are indicative and not a valuation.</small>`;
  }
  function refresh() { save(); controls(); buildScale(); restyle(); legend(); list(); if (st.open) renderPanel(); }

  /* ------------------------------------------------------------------ list */
  function list() {
    const box = $('[data-mm-list]'), M = METRICS[st.metric];
    const rows = [];
    layers.forEach((_, name) => { const f = figures(name); if (usable(f) && (!st.q || nk(name).includes(nk(st.q)))) rows.push([name, value(f), f]); });
    rows.sort((a, b) => b[1] - a[1]);
    $('[data-mm-list-title]').textContent = `${rows.length} areas by ${M.label.toLowerCase()}`;
    const max = rows.length ? Math.max(...rows.map((r) => Math.abs(r[1]))) : 1;
    box.innerHTML = rows.length ? rows.map(([name, v, f], i) => `<li><button type="button" data-mm-area="${esc(name)}" aria-current="${st.open === name}">
        <em>${i + 1}</em><span><b>${esc(name)}${flagged(f) ? '<sup title="From a longer period or very few sales">*</sup>' : ''}</b><small>${esc(subline(name))}</small><i style="width:${Math.max(4, Math.round((100 * Math.abs(v)) / max))}%;background:${colour(v)}"></i></span><strong>${esc(M.list(v))}</strong></button></li>`).join('')
      : `<li class="mm-list__empty">${st.q ? 'No area matches your search.' : isSup() ? 'The project list is loading…' : 'No figures for this choice yet.'}</li>`;
  }

  /* ---------------------------------------------------------------- legend */
  function legend() {
    const lg = $('[data-mm-legend]'), M = METRICS[st.metric], s = scale;
    if ((!s || !s.count) && !isSup() && !data) { lg.innerHTML = '<strong>Market figures</strong><small>The figures are being prepared. Please check back shortly.</small>'; return; }
    if (!s || !s.count) { lg.innerHTML = `<strong>${esc(M.label)}</strong><small>${isSup() ? 'Loading projects…' : 'No figures for this choice yet.'}</small>`; return; }
    const stops = s.ramp.map((c, i) => `${c} ${Math.round((100 * i) / (s.ramp.length - 1))}%`).join(',');
    const upd = data && data.updated ? new Date(data.updated) : null;
    if (isSup()) {
      lg.innerHTML = `<strong>${esc(M.label)} <em>${esc(M.unit || 'PROJECTS')}</em></strong><i style="background:linear-gradient(90deg,${stops})"></i>
        <span><b>${esc(M.legend(s.lo))}</b><b>${esc(M.legend(s.hi))}</b></span><small>${esc(M.short)} per area · as of today${M.supply === 'prog' ? ' · DLD register' : ''}</small>${M.supply === 'prog' ? '<small class="mm-legend__fb">* from one project only</small>' : ''}`;
      return;
    }
    lg.innerHTML = `<strong>${esc(M.label)}${M.unit ? ` <em>${M.unit}</em>` : ''}</strong>
      <i style="background:linear-gradient(90deg,${stops})"></i>
      <span><b>${esc(M.legend(s.lo))}</b><b>${esc(M.legend(s.hi))}</b></span>
      <small>${esc(TYPES.find((t) => t[0] === st.type)[1].replace('All', 'All homes'))} · ${esc(WIN_LONG[winOf()])}${upd ? ' · updated ' + upd.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</small>
      <small class="mm-legend__fb">* from a longer period or under ${MIN_SALES} sales</small>`;
  }

  /* ----------------------------------------------------------------- panel */
  function openPanel(name, fly) {
    st.open = name; save(); renderPanel(); restyle(); list();
    const l = layers.get(name);
    if (fly && l) { const box = map.getContainer(), wide = box.clientWidth > 700; map.flyToBounds(l.getBounds(), { paddingTopLeft: [wide ? 420 : 30, 30], paddingBottomRight: [30 + hiddenRight(), wide ? 30 : box.clientHeight * 0.6], maxZoom: 14, duration: 0.8 }); }
  }
  function closePanel() { if (!st.open) return; st.open = null; save(); $('[data-mm-panel]').classList.remove('is-open'); restyle(); list(); }
  function spark(hist) {
    const pts = (hist || []).filter((h) => h[1] && h[2] >= 3).slice(-18);
    if (pts.length < 3) return '';
    const W = 300, H = 90, xs = (i) => 6 + (i * (W - 12)) / (pts.length - 1);
    const vs = pts.map((p) => p[1]), lo = Math.min(...vs), hi = Math.max(...vs), ys = (v) => H - 14 - ((v - lo) / (hi - lo || 1)) * (H - 30);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(p[1]).toFixed(1)}`).join('');
    const lbl = (p) => new Date(p[0] + '-01').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
    return `<figure class="mm-chart"><figcaption>Median price per sqft, by month</figcaption>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Median price per sqft by month"><path d="${d}L${xs(pts.length - 1)},${H - 14}L6,${H - 14}Z" class="a"/><path d="${d}" class="l"/><circle cx="${xs(pts.length - 1)}" cy="${ys(vs[vs.length - 1])}" r="3.5"/></svg>
      <div class="mm-chart__axis"><span>${lbl(pts[0])}</span><span>AED ${Math.round(lo).toLocaleString()} – ${Math.round(hi).toLocaleString()}</span><span>${lbl(pts[pts.length - 1])}</span></div></figure>`;
  }
  function renderPanel() {
    const d = $('[data-mm-panel]'), name = st.open, f = sales(name), sp = supply.get(name);
    const pw = f && f.fb ? f.win : st.win;   // the period the panel's figures are from
    const kpi = (lbl, v, sub, cls) => `<div class="mm-kpi ${cls || ''}"><small>${lbl}</small><b>${v}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
    let body;
    if (!data) body = '<p class="mm-note">Sales figures are being prepared.</p>';
    else if (!f || !f.n) body = `<p class="mm-note">No ${st.type === 'all' ? '' : TYPES.find((t) => t[0] === st.type)[1].toLowerCase() + ' '}sales registered here in the ${WIN_LONG[st.win]}.</p>`;
    else {
      const recent = (f.recent || []).slice(0, 8);
      body = `${f.fb ? `<p class="mm-note">No or too few sales in the ${WIN_LONG[st.win]}: these figures are from the ${WIN_LONG[f.win]}.</p>` : ''}${f.n < FEW_SALES ? '<p class="mm-note">Few sales in this period, so these figures can swing.</p>' : ''}
        <div class="mm-kpis">
          ${kpi('Price / sqft', f.psf ? 'AED ' + Math.round(f.psf).toLocaleString() : '–', 'median')}
          ${kpi('Capital appreciation', f.chg != null ? METRICS.chg.fmt(f.chg) : '–', f.chg != null ? 'past 12 months' : 'not enough sales over 12 months', f.chg > 0 ? 'is-up' : f.chg < 0 ? 'is-down' : '')}
          ${kpi('Sales', f.n.toLocaleString(), 'AED ' + aed(f.vol))}
          ${kpi('Gross yield', f.yld != null ? METRICS.yld.fmt(f.yld) : '–', f.yld != null ? 'from Ejari rents' : 'not enough rents')}
        </div>
        ${f.off != null ? `<div class="mm-mix"><span style="width:${Math.round(f.off)}%"></span></div><p class="mm-mixl"><b>${Math.round(f.off)}%</b> off-plan · <b>${100 - Math.round(f.off)}%</b> ready</p>` : ''}
        ${spark(f.hist)}
        ${recent.length ? `<h4>Latest sales</h4><ul class="mm-sales">${recent.map((r) => `<li><div><b>${esc(r.p || r.t || 'Unit')}</b><small>${esc([r.b, r.sqft ? r.sqft.toLocaleString() + ' sqft' : '', r.o ? 'Off-plan' : 'Ready'].filter(Boolean).join(' · '))}</small></div><div><b>AED ${aed(r.v)}</b><small>${esc(new Date(r.d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</small></div></li>`).join('')}</ul>` : ''}`;
    }
    const supBlock = sp ? `<h4>Projects status · as of today</h4><div class="mm-kpis">${kpi('Market supply', sp.mk.toLocaleString(), 'completed projects')}${kpi('Upcoming supply', sp.up.toLocaleString(), 'off-plan projects')}${kpi('On sale', sp.sale.toLocaleString(), 'projects selling now')}${kpi('Construction', sp.prog != null ? Math.round(sp.prog) + '%' : sp.prog1 != null ? Math.round(sp.prog1) + '%' : '–', sp.prog != null ? (sp.nPr === 1 ? 'one project (DLD)' : `avg of ${sp.nPr} off-plan (DLD)`) : sp.prog1 != null ? 'one project only (DLD)' : 'no DLD progress yet')}</div>
      <h4>Service charges</h4><div class="mm-kpis">${kpi('Average', sp.sc != null ? 'AED ' + sp.sc.toFixed(1) : '–', sp.sc != null ? `per sqft a year · ${sp.nSc} ${sp.nSc === 1 ? 'building' : 'buildings'}` : 'no buildings with a charge')}</div>` : '';
    d.innerHTML = `<header><div><small>Dubai area</small><h3>${esc(name)}</h3></div><button type="button" class="mm-x" data-mm-close aria-label="Close">×</button></header>
      <p class="mm-win">${isSup() ? 'Projects as of today' : `${esc(TYPES.find((t) => t[0] === st.type)[1].replace('All', 'All homes'))} · ${esc(WIN_LONG[pw])}`}</p>
      ${isSup() ? supBlock + body : body + supBlock}
      <a class="mm-cta" href="${esc(projectsLink(name, sp))}" target="_blank" rel="noopener">See projects in ${esc(name)}</a>
      <a class="mm-cta mm-cta--ghost" href="contact?subject=${encodeURIComponent('Market advice: ' + name)}">Talk to an advisor</a>
      <p class="mm-src">Source: Dubai Land Department open data (sales and Ejari rents). Figures are indicative and not a valuation.</p>`;
    requestAnimationFrame(() => d.classList.add('is-open'));
  }

  /* ---------------------------------------------------------------- supply */
  // Each tracked Dubai project is placed on the area shape around its map position (point in polygon).
  // "See projects in <area>" (18 Dec 2026): the projects Map in a new window, filtered to the project areas of the
  // projects standing inside this shape (an area with at least a tenth of them, so a stray neighbour is left out);
  // before the projects have loaded, a text search for the area's name.
  function projectsLink(name, sp) {
    const a = sp && sp.areas ? Object.entries(sp.areas).sort((x, y) => y[1] - x[1]) : [];
    const tot = a.reduce((t, [, n]) => t + n, 0), keep = a.filter(([, n]) => n >= Math.max(1, tot / 10)).map(([k]) => k);
    return keep.length ? `map?area=${encodeURIComponent(keep.join('|'))}` : `map?q=${encodeURIComponent(name)}`;
  }
  const ON_SALE = new Set(['On Sale', 'Start of Sales', 'Presale (EOI)', 'Announced']);
  let mkt = null;   // project id -> data/market.json row (service charge, DLD construction progress, sale status)
  function countSupply(projects) {
    const polys = [];
    shapes.features.forEach((f) => {
      const g = f.geometry; (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach((pp) => {
        const r = pp[0], xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
        polys.push([f.properties.n, r, Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]);
      });
    });
    const where = (lo, la) => {
      for (const [n, r, x0, x1, y0, y1] of polys) {
        if (lo < x0 || lo > x1 || la < y0 || la > y1) continue;
        let c = false;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, yi] = r[i], [xj, yj] = r[j];
          if ((yi > la) !== (yj > la) && lo < ((xj - xi) * (la - yi)) / (yj - yi) + xi) c = !c;
        }
        if (c) return n;
      }
      return null;
    };
    supply.clear();
    projects.forEach((p) => {
      if (!p.la || !p.lo || (p.r && p.r !== 'Dubai')) return;
      const n = where(p.lo, p.la); if (!n) return;
      const x = supply.get(n) || { mk: 0, up: 0, sale: 0, areas: {}, pr: [], scs: [] }; if (p.st === 'ready') x.mk += 1; else x.up += 1; if (p.a) x.areas[p.a] = (x.areas[p.a] || 0) + 1;
      const m = mkt && mkt.get(p.id);
      if (ON_SALE.has((m && m.ss) || p.ss)) x.sale += 1;
      if (m && m.d && m.d.pct != null && (m.st || p.st) !== 'ready') x.pr.push(+m.d.pct);
      if (m && m.sc) x.scs.push(+m.sc);
      supply.set(n, x);
    });
    const avg = (a) => (a.length ? a.reduce((t, v) => t + v, 0) / a.length : null);
    supply.forEach((x) => { x.prog = avg(x.pr);   // every area with DLD progress is shown (18 Dec 2026, Nico); from one project it is marked *
      x.prog1 = x.pr.length === 1 ? x.pr[0] : null; x.sc = avg(x.scs); x.nPr = x.pr.length; x.nSc = x.scs.length; });
  }

  /* ---------------------------------------------------------------- places */
  // Show menu (17 Dec 2026): landmarks, medicals, metros (stations and lines) and schools from data/places.json
  // (OpenStreetMap, the same file as the 3D map), Dubai only. Loaded the first time one is switched on.
  const SHOW = {
    landmark: { kinds: ['landmark'], label: 'Landmark', icon: '<path d="M10 2.8l2.1 4.6 5 .5-3.8 3.4 1.1 4.9L10 13.7l-4.4 2.5 1.1-4.9L2.9 7.9l5-.5z" fill="currentColor"/>' },
    hospital: { kinds: ['hospital'], label: 'Medical', icon: '<path d="M8.2 3.5h3.6v4.7h4.7v3.6h-4.7v4.7H8.2v-4.7H3.5V8.2h4.7z" fill="currentColor"/>' },
    metro: { kinds: ['metro', 'tram'], label: 'Metro', icon: '<rect x="5.2" y="3" width="9.6" height="11" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5.2 9h9.6M7.3 16.8l-1.3 1.3M12.7 16.8l1.3 1.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="7.8" cy="11.6" r=".9" fill="currentColor"/><circle cx="12.2" cy="11.6" r=".9" fill="currentColor"/>' },
    school: { kinds: ['school'], label: 'School', icon: '<path d="M1.8 8L10 4l8.2 4L10 12z" fill="currentColor"/><path d="M5.2 9.8v3.6c0 1.3 2.2 2.4 4.8 2.4s4.8-1.1 4.8-2.4V9.8M17.4 8.4v4.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' },
  };
  // Dubai Metro lines by station order (names as in data/places.json). Blue Line is under construction.
  const LINES = [
    ['Red Line', 'red', ['Centrepoint', 'Emirates', 'Airport Terminal 3', 'Airport Terminal 1', 'Al Garhoud', 'Deira City Centre', 'Al Rigga', 'Union', 'BurJuman', 'ADCB', 'max', 'World Trade Centre', 'Emirates Towers', 'Financial Centre', 'Burj Khalifa / Dubai Mall', 'Business Bay', 'Garmin', 'Equiti', 'Mall of the Emirates', 'InsuranceMarket', 'Dubai Internet City', 'Al Fardan Exchange', 'Sobha Realty', 'DMCC', 'National Paints', 'Ibn Battuta', 'Energy', 'Danube', 'Life Pharmacy']],
    ['Red Line (Route 2020)', 'red', ['National Paints', 'The Gardens', 'Discovery Gardens', 'Al Furjan', 'Jumeirah Golf Estates', 'Dubai Investment Park', 'Expo City Dubai']],
    ['Green Line', 'green', ['e&', 'Al Qusais', 'Dubai Airport Free Zone', 'Al Nahda', 'Stadium', 'Al Qiyadah', 'Abu Hail', 'Abu Baker Al Siddique', 'Salah Al Din', 'Union', 'Baniyas Square', 'Gold Souq', 'Al Ras', 'Al Ghubaiba', 'Sharaf DG', 'BurJuman', 'Oud Metha', 'Dubai Healthcare City', 'Al Jadaf', 'Creek']],
    ['Blue Line (under construction)', 'blue', ['Creek', 'Dubai Festival City', 'Emaar Properties', 'Auto Market', 'International City 1', 'International City 2', 'Dubai Silicon Oasis', 'Academic City']],
    ['Blue Line (under construction)', 'blue', ['Centrepoint', 'City Centre Mirdif', "Al Warqa'a", 'Dragon Mart', 'International City 1']],
  ];
  // Gold Line (planned, opening 9 Sep 2032; approved 22 Apr 2026): fully underground, 42 km, 18 stations. Traced from
  // the RTA / Dubai Media Office route map (Rail Network Plan 2032): Al Ghubaiba south-west by Bur Dubai and Al Satwa to
  // Business Bay (Red Line), south by Al Merkadh to Meydan, across to Hadaeq Mohammed Bin Rashid and the Etihad Rail
  // station at Meydan (13), west by Al Barsha South, JVT and Dubai Production City to Jumeirah Golf Estates (Red Line,
  // Etihad Rail). Station sites are not published yet: the pins follow the route map, not exact addresses.
  const GOLD = [['Al Ghubaiba', 55.2889, 25.265, 1], ['Station 2 · Bur Dubai', 55.2905, 25.2575], ['Station 3 · Al Mankhool', 55.288, 25.247],
    ['Station 4 · Al Jafiliya', 55.28, 25.235], ['Station 5 · Al Satwa', 55.27, 25.223], ['Business Bay', 55.2604, 25.1913, 1],
    ['Station 7 · Al Merkadh', 55.282, 25.177], ['Station 8 · Al Merkadh', 55.29, 25.165], ['Station 9 · Meydan', 55.305, 25.153],
    ['Station 10 · Nad Al Sheba', 55.3, 25.133], ['Station 11 · Mohammed Bin Rashid City', 55.285, 25.12], ['Station 12 · Hadaeq Mohammed Bin Rashid', 55.28, 25.078],
    ['Station 13 · Meydan (Etihad Rail future passenger station)', 55.266, 25.068], ['Station 14 · Al Barsha South', 55.247, 25.074], ['Station 15 · Al Barsha South', 55.233, 25.085],
    ['Station 16 · Jumeirah Village Triangle', 55.198, 25.055], ['Station 17 · Dubai Production City', 55.182, 25.035], ['Jumeirah Golf Estates', 55.1633, 25.0178, 1]];
  // Line colours as on the RTA map (18 Dec 2026): Red, Green, Blue (under construction, dashed), tram stops orange
  const LINE_COL = { red: '#D7332B', green: '#4DAA48', blue: '#3D5BE0', gold: '#D4A72C', tram: '#EE8A1E' };
  const LINE_STYLE = { red: { color: LINE_COL.red }, green: { color: LINE_COL.green }, blue: { color: LINE_COL.blue, dashArray: '8 7' }, gold: { color: LINE_COL.gold, dashArray: '3 7' } };
  const PIN_COL = { hospital: '#D7332B', school: '#5B2A86', landmark: '#B39F74' };
  // A map pin in a colour with a white icon inside (Medical: red with a cross; Schools: purple; Metro: the line's colour)
  const pin = (col, icon) => L.divIcon({ className: 'mm-pin', iconSize: [26, 34], iconAnchor: [13, 33], tooltipAnchor: [0, -30],
    html: `<svg viewBox="0 0 26 34" width="26" height="34" aria-hidden="true"><path d="M13 33s-11-11.2-11-19.4C2 7.2 7 2 13 2s11 5.2 11 11.6C24 21.8 13 33 13 33z" fill="${col}" stroke="#fff" stroke-width="1.6"/><g transform="translate(5.5 5.6) scale(.75)" color="#fff">${icon}</g></svg>` });
  // Landmark photos (18 Dec 2026, evening): the main picture of each place's Wikipedia article, linked straight from
  // Wikimedia. The page's security rules don't allow asking Wikipedia from the visitor's browser, so the addresses are
  // written here (looked up once); a picture that fails to load leaves the star.
  const WM = 'https://upload.wikimedia.org/wikipedia/';
  const PHOTO = {
    'Burj Khalifa': 'commons/thumb/9/90/Burj_Khalifa_%28worlds_tallest_building%29_and_the_Dubai_skyline_%2825781049892%29.jpg/250px-Burj_Khalifa_%28worlds_tallest_building%29_and_the_Dubai_skyline_%2825781049892%29.jpg',
    'Dubai Fountain': 'commons/thumb/8/8a/Dubai_Fountain.jpg/250px-Dubai_Fountain.jpg',
    'Burj Al Arab': 'en/thumb/2/2a/Burj_Al_Arab%2C_Dubai%2C_by_Joi_Ito_Dec2007.jpg/250px-Burj_Al_Arab%2C_Dubai%2C_by_Joi_Ito_Dec2007.jpg',
    'Museum of the Future': 'en/thumb/8/8c/Museum_of_the_future%2C_Dubai.jpeg/250px-Museum_of_the_future%2C_Dubai.jpeg',
    'Dubai Frame': 'en/thumb/e/e6/The_Dubai_Frame.jpg/250px-The_Dubai_Frame.jpg',
    'Dubai Opera': 'en/thumb/6/63/DubaiOpera.jpg/250px-DubaiOpera.jpg',
    'Atlantis The Palm': 'en/thumb/f/f3/Hotel_Atlantis_at_Sunset%2C_The_Palm_-_Dubai_%2849510861268%29.jpg/250px-Hotel_Atlantis_at_Sunset%2C_The_Palm_-_Dubai_%2849510861268%29.jpg',
    'Global Village': 'commons/thumb/c/cf/Global_village_Dubai6.jpg/250px-Global_village_Dubai6.jpg',
    'Ain Dubai': 'commons/thumb/2/27/2022_Ain_Dubai_6_%2851824167326%29.jpg/250px-2022_Ain_Dubai_6_%2851824167326%29.jpg',
    'Ski Dubai': 'commons/thumb/0/07/Ski_Dubai_-_Outside_View.jpg/250px-Ski_Dubai_-_Outside_View.jpg',
    'Deira Clocktower': 'commons/thumb/5/59/Deira_clock_tower.jpg/250px-Deira_clock_tower.jpg',
    'Al Fahidi Historical Neighbourhood': 'commons/thumb/c/ca/Al_Bastakiya_of_Dubai.jpg/250px-Al_Bastakiya_of_Dubai.jpg',
    'Spice Souk': 'commons/thumb/2/2d/UAE_Dubai_Spice_Souq_img2_asv2018-01.jpg/250px-UAE_Dubai_Spice_Souq_img2_asv2018-01.jpg',
    'Deira Gold Souk': 'commons/thumb/4/43/Dubai_Gold_Souk_on_31_May_2007_Pict_1.jpg/250px-Dubai_Gold_Souk_on_31_May_2007_Pict_1.jpg',
    'Dubai Textile Souk': 'commons/thumb/8/82/Dubai_Textile_Souk_Sikka_%28Alleyway%29.jpg/250px-Dubai_Textile_Souk_Sikka_%28Alleyway%29.jpg',
    'Hindu Temple': 'commons/thumb/6/69/Hindu_Temple_Dubai.jpg/250px-Hindu_Temple_Dubai.jpg',
    'Zabeel Palace': 'commons/thumb/5/5d/2022_Dubai_13.jpg/250px-2022_Dubai_13.jpg',
    'Dubai Design District': 'commons/thumb/8/8c/Dubai_Design_District_View_of_Burj_Khalifa.jpg/250px-Dubai_Design_District_View_of_Burj_Khalifa.jpg',
    'Ras Al Khor Wildlife Sanctuary': 'commons/thumb/b/ba/Ras_Al_Khor_1.JPG/250px-Ras_Al_Khor_1.JPG',
    'Dubai Parks and Resorts': 'commons/thumb/d/da/Entrance_of_motiongate_Dubai_.jpg/250px-Entrance_of_motiongate_Dubai_.jpg',
  };
  // 18 Dec 2026: the pictures are kept on our own site (assets/img/landmarks, 112px squares cut from those Wikimedia
  // pictures), so no outside server can block or slow them; Wikimedia is only the fallback.
  const lmSlug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const loadImg = (u) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(u); im.onerror = () => ok(null); im.src = u; });
  function wikiPhoto(name) {
    if (!PHOTO[name]) return Promise.resolve(null);
    return loadImg(`assets/img/landmarks/${lmSlug(name)}.jpg`).then((u) => u || loadImg(WM + PHOTO[name]));
  }
  const shown = {};
  try { Object.assign(shown, JSON.parse(localStorage.getItem('obelum-market-map-show') || '{}')); } catch (e) { /* */ }
  let placeData = null, placeLoading = false;
  const placeLayers = {};
  function places() {
    try { localStorage.setItem('obelum-market-map-show', JSON.stringify(shown)); } catch (e) { /* */ }
    const on = Object.keys(SHOW).filter((k) => shown[k]);
    const badge = $('[data-mm-show-count]'); if (badge) { badge.textContent = on.length; badge.hidden = !on.length; }
    const inDubai0 = (p) => p[0] > 54.85 && p[0] < 55.65 && p[1] > 24.75 && p[1] < 25.45;
    if (placeData) Object.keys(SHOW).forEach((k) => { const el = $(`[data-mm-show-n="${k}"]`); if (el) el.textContent = SHOW[k].kinds.reduce((t, kind) => t + (placeData[kind] || []).filter(inDubai0).length, 0).toLocaleString(); });
    if (!map) return;
    if (on.length && !placeData) {
      if (!placeLoading) { placeLoading = true; fetch(PLACES_URL).then((r) => r.json()).then((d) => { placeData = d; places(); }).catch(() => { placeLoading = false; }); }
      return;
    }
    if (!map.getPane('mmPoi')) map.createPane('mmPoi').style.zIndex = 470;
    if (!map.getPane('mmLm')) map.createPane('mmLm').style.zIndex = 480;   // landmarks over every other pin and label (18 Dec 2026)
    if (!map.getPane('mmTip')) map.createPane('mmTip').style.zIndex = 900;  // name cards over every pin and label (same layer as them; the
    map.getPane('mmTip').style.pointerEvents = 'none';                      // rotating map keeps Leaflet's own tooltip layer apart)
    // Metro lines key, like the RTA map, while metros are shown
    let key = $('.mm-linekey');
    if (shown.metro && !key) {
      key = document.createElement('div'); key.className = 'mm-linekey';
      key.innerHTML = '<strong>Metro lines</strong>' + [['red', 'Red Line'], ['green', 'Green Line'], ['tram', 'Tram'], ['blue', 'Blue Line <em>under construction</em>'], ['gold', 'Gold Line <em>planned, 2032</em>']]
        .map(([c, t]) => `<span><i style="background:${LINE_COL[c]}"></i>${t}</span>`).join('');
      $('.mm-stage').appendChild(key);
    }
    if (key) key.hidden = !shown.metro;
    const inDubai = (p) => p[0] > 54.85 && p[0] < 55.65 && p[1] > 24.75 && p[1] < 25.45;
    Object.keys(SHOW).forEach((k) => {
      if (!shown[k]) { if (placeLayers[k]) { map.removeLayer(placeLayers[k]); } return; }
      if (!placeLayers[k]) {
        const g = L.layerGroup(), S = SHOW[k];
        if (k === 'metro') {
          const at = {}; (placeData.metro || []).forEach((p) => { at[p[2]] = [p[1], p[0]]; });
          LINES.forEach(([nm, c, stops]) => {
            const pts = stops.map((x) => at[x]).filter(Boolean); if (pts.length < 2) return;
            L.polyline(pts, { color: '#2D302F', weight: 7, opacity: 0.55, interactive: false }).addTo(g);
            L.polyline(pts, { weight: 4, opacity: 0.95, interactive: false, lineCap: 'round', lineJoin: 'round', ...LINE_STYLE[c] }).addTo(g);
          });
          const gpts = GOLD.map(([, lo, la]) => [la, lo]);
          L.polyline(gpts, { color: '#2D302F', weight: 7, opacity: 0.55, interactive: false }).addTo(g);
          L.polyline(gpts, { weight: 4, opacity: 0.95, interactive: false, lineCap: 'round', lineJoin: 'round', ...LINE_STYLE.gold }).addTo(g);
          GOLD.filter((x) => !x[3]).forEach(([nm, lo, la]) => L.marker([la, lo], { pane: 'mmPoi', keyboard: false, riseOnHover: true, icon: pin(LINE_COL.gold, SHOW.metro.icon) })
            .bindTooltip(`<b>${esc(nm)}</b><small>Gold Line · planned, 2032 · site as on the RTA route map</small>`, { className: 'mm-poitip', direction: 'top', opacity: 1, pane: 'mmTip' })
            .on('click', (e) => L.DomEvent.stopPropagation(e)).addTo(g));
        }
        const lineOf = {};   // station -> its line colour (the first line it is on)
        LINES.forEach(([, c, stops]) => stops.forEach((x) => { if (!lineOf[x]) lineOf[x] = c; }));
        const ICON = { metro: SHOW.metro.icon, tram: SHOW.metro.icon,
          hospital: '<path d="M8 3h4v5h5v4h-5v5H8v-5H3V8h5z" fill="currentColor"/>',
          school: SHOW.school.icon, landmark: SHOW.landmark.icon };
        if (k === 'landmark') {   // landmarks: a pin twice the size with a small photo of the place (18 Dec 2026)
          (placeData.landmark || []).filter(inDubai).forEach((p) => {
            const m = L.marker([p[1], p[0]], { pane: 'mmLm', keyboard: false, riseOnHover: true, icon: L.divIcon({ className: 'mm-lm', iconSize: [52, 68], iconAnchor: [26, 66], tooltipAnchor: [0, -64],
              html: `<svg viewBox="0 0 52 68" width="52" height="68" aria-hidden="true"><defs><linearGradient id="mmlg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E9D7A4"/><stop offset=".45" stop-color="#B39F74"/><stop offset=".8" stop-color="#7A5938"/><stop offset="1" stop-color="#7A5938" stop-opacity=".3"/></linearGradient></defs><path d="M26 67S3 40 3 25.5C3 12.5 13.3 2 26 2s23 10.5 23 23.5C49 40 26 67 26 67z" fill="url(#mmlg)" stroke="#fff" stroke-width="1.5"/></svg>${PHOTO[p[2]] ? `<i class="mm-lm__img has-photo" style="background-image:url('assets/img/landmarks/${lmSlug(p[2])}.jpg')"></i>` : `<i class="mm-lm__img"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">${SHOW.landmark.icon}</svg></i>`}` }) })
              .bindTooltip(`<b>${esc(p[2])}</b><small>Landmark</small>`, { className: 'mm-poitip', direction: 'top', opacity: 1, pane: 'mmTip' })
              .on('click', (e) => L.DomEvent.stopPropagation(e))
              .addTo(g);
            // the photo is part of the pin itself (18 Dec 2026): it was added after the pin was drawn, so turning
            // Landmarks off and on again, or the 3D view, redrew the pins with the star instead of the photo
          });
          placeLayers[k] = g; if (!map.hasLayer(g)) g.addTo(map); return;
        }
        S.kinds.forEach((kind) => (placeData[kind] || []).filter(inDubai).forEach((p) => {
          const col = kind === 'tram' ? LINE_COL.tram : kind === 'metro' ? LINE_COL[lineOf[p[2]]] || '#2D302F' : PIN_COL[kind] || '#2D302F';
          const what = (kind === 'tram' ? 'Tram stop' : kind === 'metro' ? ({ red: 'Red Line', green: 'Green Line', blue: 'Blue Line (under construction)' }[lineOf[p[2]]] || 'Metro') : S.label)
            + (kind === 'metro' && GOLD.some((x) => x[3] && x[0] === p[2]) ? ' · Gold Line interchange (2032)' : '');
          L.marker([p[1], p[0]], { pane: 'mmPoi', keyboard: false, riseOnHover: true, icon: pin(col, ICON[kind] || S.icon) })
            .bindTooltip(`<b>${esc(p[2])}</b><small>${esc(what)}</small>`, { className: 'mm-poitip', direction: 'top', opacity: 1, pane: 'mmTip' })
            .on('click', (e) => L.DomEvent.stopPropagation(e))
            .addTo(g);
        }));
        placeLayers[k] = g;
      }
      if (!map.hasLayer(placeLayers[k])) placeLayers[k].addTo(map);
      if (k === 'metro') placeLayers[k].eachLayer((l) => l.bringToFront && l.bringToFront());   // lines above the area colours
    });
    places3d();
  }

  /* ------------------------------------- Show menu in the 3D view (18 Dec 2026)
     The same pins (landmarks with photos, medicals, metros, schools, Gold Line) and metro lines as on the flat map,
     copied from the flat map's layers onto the 3D map; hovering a pin shows its name card. */
  let glPoi = [];
  function places3d() {
    glPoi.forEach((m) => m.remove()); glPoi = [];
    if (!gl || !glReady || !window.maplibregl) return;
    const feats = [];
    Object.keys(SHOW).forEach((k) => {
      if (!shown[k] || !placeLayers[k]) return;
      placeLayers[k].eachLayer((l) => {
        if (l instanceof L.Marker && l.options.icon && l.options.icon.options) {
          const ic = l.options.icon.options, ll = l.getLatLng(), el = document.createElement('div');
          el.className = (ic.className || '') + ' mm-glpin' + (k === 'landmark' ? ' mm-glpin--lm' : '');
          el.innerHTML = ic.html || ''; el.style.width = ic.iconSize[0] + 'px'; el.style.height = ic.iconSize[1] + 'px';
          const mk = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([ll.lng, ll.lat]).addTo(gl);
          const tt = l.getTooltip && l.getTooltip();
          if (tt) {
            const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: [0, -ic.iconSize[1] + 2], className: 'mm-glpop' }).setHTML(tt.getContent());
            el.addEventListener('mouseenter', () => pop.setLngLat([ll.lng, ll.lat]).addTo(gl));
            el.addEventListener('mouseleave', () => pop.remove());
          }
          glPoi.push(mk);
        } else if (l instanceof L.Polyline) {
          const o = l.options;
          feats.push({ type: 'Feature', properties: { c: o.color || '#2D302F', w: o.weight || 3, o: o.opacity == null ? 1 : o.opacity, d: o.dashArray ? 1 : 0 },
            geometry: { type: 'LineString', coordinates: l.getLatLngs().map((q) => [q.lng, q.lat]) } });
        }
      });
    });
    const fc = { type: 'FeatureCollection', features: feats };
    if (gl.getSource('mm-lines')) gl.getSource('mm-lines').setData(fc);
    else {
      gl.addSource('mm-lines', { type: 'geojson', data: fc });
      gl.addLayer({ id: 'mm-lines-solid', type: 'line', source: 'mm-lines', filter: ['==', ['get', 'd'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'c'], 'line-width': ['get', 'w'], 'line-opacity': ['get', 'o'] } });
      gl.addLayer({ id: 'mm-lines-dash', type: 'line', source: 'mm-lines', filter: ['==', ['get', 'd'], 1],
        paint: { 'line-color': ['get', 'c'], 'line-width': ['get', 'w'], 'line-opacity': ['get', 'o'], 'line-dasharray': [2, 1.6] } });
    }
  }

  /* ------------------------------------- (i) beside each figure: a small window on hover (18 Dec 2026) */
  let itipEl = null;
  function itip(btn, show) {
    if (!itipEl) { itipEl = document.createElement('div'); itipEl.className = 'mm-itip'; itipEl.setAttribute('role', 'tooltip'); document.body.appendChild(itipEl); }
    if (!show) { itipEl.hidden = true; return; }
    const k = btn.dataset.mmMinfo, M = METRICS[k];
    itipEl.dataset.k = k;
    itipEl.innerHTML = `<strong>${esc(M ? M.label : 'Supply as of today')}</strong><p>${esc(INFO[k] || '')}</p>`;
    itipEl.hidden = false;
    const r = btn.getBoundingClientRect(), w = itipEl.offsetWidth, h = itipEl.offsetHeight;
    let x = r.left - w - 10, y = r.top + r.height / 2 - h / 2;       // to the left of the menu, beside the row
    if (x < 8) x = Math.min(innerWidth - w - 8, r.right + 10);
    itipEl.style.left = x + 'px'; itipEl.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
  }
  document.addEventListener('mouseover', (e) => { const b = e.target.closest && e.target.closest('[data-mm-minfo]'); if (b) itip(b, true); });
  document.addEventListener('mouseout', (e) => { const b = e.target.closest && e.target.closest('[data-mm-minfo]'); if (b && !b.contains(e.relatedTarget)) itip(b, false); });
  document.addEventListener('focusin', (e) => { const b = e.target.closest && e.target.closest('[data-mm-minfo]'); if (b) itip(b, true); });
  document.addEventListener('focusout', (e) => { const b = e.target.closest && e.target.closest('[data-mm-minfo]'); if (b) itip(b, false); });

  /* ------------------------------------------------------------------ start */
  function wire() {
    // Menus (Metrics, i, Show): one open at a time; a click outside or Escape closes them
    const closeDd = (except) => document.querySelectorAll('[data-mm-dd]').forEach((dd) => { if (dd === except) return; $('[data-mm-pop]', dd).hidden = true; $('[data-mm-dd-btn]', dd).setAttribute('aria-expanded', 'false'); });
    document.addEventListener('click', (e) => {
      const ddb = e.target.closest('[data-mm-dd-btn]');
      if (ddb) { const dd = ddb.closest('[data-mm-dd]'), pop = $('[data-mm-pop]', dd), open = pop.hidden; closeDd(dd); pop.hidden = !open; ddb.setAttribute('aria-expanded', String(open)); return; }
      if (e.target.closest('[data-mm-pop-close]')) { closeDd(); return; }
      const mi = e.target.closest('[data-mm-minfo]');
      if (mi) { itip(mi, !(itipEl && !itipEl.hidden && itipEl.dataset.k === mi.dataset.mmMinfo)); return; }   // tap (touch screens)
      if (!e.target.closest('[data-mm-pop]')) closeDd();
      const b = e.target.closest('[data-mm-metric],[data-mm-type],[data-mm-win]');
      if (b) { if (b.disabled) return; if (b.dataset.mmMetric) { st.metric = b.dataset.mmMetric; closeDd(); } if (b.dataset.mmType) st.type = b.dataset.mmType; if (b.dataset.mmWin) st.win = b.dataset.mmWin; refresh(); return; }
      const a = e.target.closest('[data-mm-area]'); if (a) { openPanel(a.dataset.mmArea, true); if (innerWidth <= 900) $('[data-mm-root]').classList.remove('is-list'); return; }
      if (e.target.closest('[data-mm-close]')) closePanel();
      if (e.target.closest('[data-mm-list-toggle]')) $('[data-mm-root]').classList.toggle('is-list');
    });
    $('[data-mm-q]').addEventListener('input', (e) => { st.q = e.target.value.trim(); restyle(); list(); });
    $('[data-mm-q]').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const first = $('[data-mm-area]'); if (first) openPanel(first.dataset.mmArea, true);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDd(); closePanel(); } });
    const clr = $('[data-mm-show-clear]');
    if (clr) clr.addEventListener('click', () => { Object.keys(shown).forEach((k) => { shown[k] = false; }); document.querySelectorAll('[data-mm-show]').forEach((c) => { c.checked = false; }); places(); });
    // the counts beside Landmarks / Medicals / Metros / Schools come with the places file: load it when the menu first opens
    const showBtn = clr && clr.closest('[data-mm-dd]').querySelector('[data-mm-dd-btn]');
    if (showBtn) showBtn.addEventListener('click', () => { if (!placeData && !placeLoading) { placeLoading = true; fetch(PLACES_URL).then((r) => r.json()).then((d) => { placeData = d; places(); }).catch(() => { placeLoading = false; }); } });
    document.querySelectorAll('[data-mm-show]').forEach((c) => { c.checked = !!shown[c.dataset.mmShow]; c.addEventListener('change', () => { shown[c.dataset.mmShow] = c.checked; places(); }); });
    places();
  }
  function start() {
    initMap(); wire(); controls();
    Promise.all([fetch(SHAPES_URL).then((r) => r.json()), fetch(DATA_URL, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)]).then(([sh, d]) => {
      shapes = { type: 'FeatureCollection', features: sh.features.filter((f) => (f.properties.r || 'Dubai') === 'Dubai') };
      data = d;
      fill12(data);
      $('[data-mm-root]').classList.remove('is-loading');
      Promise.all([fetch(PROJECTS_URL).then((r) => r.json()), fetch(MARKET_URL).then((r) => r.json()).catch(() => null)]).then(([pj, mj]) => { if (mj) mkt = new Map((mj.projects || []).map((m) => [m.id, m])); countSupply(pj.projects || pj); buildScale(); restyle(); legend(); list(); if (st.open) renderPanel(); }).catch(() => {});
      if (!data) { draw(); buildScale(); legend(); list(); return; }
      const upd = data.updated ? new Date(data.updated) : null;
      const sub = $('[data-mm-updated]'); if (sub && upd) sub.textContent = `Dubai Land Department sales and Ejari rents · updated ${upd.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;
      draw(); buildScale(); restyle(); legend(); list();
      const a = urlP.get('a'); if (a && layers.has(a)) openPanel(a, true);
    });
  }
  // Starts at once: on the Market Data page the map fills the window behind the data menu (17 Dec 2026).
  // show() is kept for callers that reveal it later; after the first start it only tells Leaflet to re-measure.
  let started = false;
  window.ObelumMarketMap = {
    show() {
      if (!$('[data-mm-map]')) return;
      if (!started) { started = true; start(); return; }
      requestAnimationFrame(() => { map.invalidateSize(); labels(); });
    },
  };
  window.ObelumMarketMap.show();
})();
