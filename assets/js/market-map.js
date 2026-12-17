/* Obelum Market Map: the "Market map" tab of the Market Data page (market-data?tab=market-map, 17 Dec 2026).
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
    psf: { label: 'Avg price / sqft', short: 'Price / sqft', unit: 'AED', fmt: (v) => `AED ${Math.round(v).toLocaleString()}`, legend: (v) => Math.round(v).toLocaleString(), list: (v) => Math.round(v).toLocaleString() },
    n: { label: 'Sales volume', short: 'Sales', fmt: (v) => `${v.toLocaleString()} sales`, legend: (v) => Math.round(v).toLocaleString(), list: (v) => v.toLocaleString() },
    chg: { label: 'Price change', short: 'Price change', fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`, legend: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%`, list: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`, diverging: true },
    yld: { label: 'Rental yield', short: 'Gross yield', fmt: (v) => `${v.toFixed(1)}%`, legend: (v) => `${v.toFixed(1)}%`, list: (v) => `${v.toFixed(1)}%` },
  };
  const TYPES = [['all', 'All'], ['apt', 'Apartments'], ['villa', 'Villas']];
  const WINDOWS = [['1y', '1Y'], ['6m', '6M'], ['3m', '3M']];
  const WIN_LONG = { '1y': 'last 12 months', '6m': 'last 6 months', '3m': 'last 3 months' };
  const WIN_PREV = { '1y': 'previous 12 months', '6m': 'previous 6 months', '3m': 'previous 3 months' };
  // Brand tones: Chalk -> Timberwolf -> Gold -> Raw Umber -> Deep Umber. Price change diverges: falls slate, rises umber.
  const RAMP = ['#F1EBDD', '#E2D3B4', '#CDB585', '#B39F74', '#9C7A4E', '#7A5938', '#4A3522'];
  const DIVERGE = ['#4F6D8A', '#7F97AD', '#B9C6D1', '#EFE9DD', '#D9C08E', '#B3894F', '#7A5938'];
  const MIN_SALES = 8;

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
  const layers = new Map();      // area name -> leaflet layer

  /* ---------------------------------------------------------------- figures */
  function figures(name) {
    const a = data && data.areas[name]; if (!a || !a.t || !a.t[st.type]) return null;
    const t = a.t[st.type], m = t.m && t.m[st.win]; if (!m) return null;
    return { n: m.n || 0, psf: m.psf, chg: m.chg, yld: m.yld, off: m.off, vol: m.vol || 0, hist: t.hist, rent: t.rent_psf, recent: a.recent || [] };
  }
  const value = (f) => (f ? (st.metric === 'n' ? f.n : f[st.metric]) : null);
  const usable = (f) => f && f.n >= MIN_SALES && value(f) != null;
  window.addEventListener('unhandledrejection', (e) => console.error('market-map', e.reason));

  function buildScale() {
    const vals = [];
    layers.forEach((_, name) => { const f = figures(name); if (usable(f)) vals.push(value(f)); });
    vals.sort((a, b) => a - b);
    const q = (p) => (vals.length ? vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))] : 0);
    if (METRICS[st.metric].diverging) {
      const lim = Math.max(Math.abs(q(0.05)), Math.abs(q(0.95)), 1);
      scale = { lo: -lim, hi: lim, ramp: DIVERGE, at: (v) => Math.max(0, Math.min(1, (v + lim) / (2 * lim))), count: vals.length };
    } else {
      const lo = q(0.05), hi = q(0.95), logish = st.metric !== 'yld';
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
    if (!usable(f) || !scale) return { color: sel ? '#F7F5F1' : 'rgba(247,245,241,.45)', weight: sel ? 2.5 : 0.7, fillColor: '#2D302F', fillOpacity: 0.35, dashArray: '2 4' };
    return { color: sel ? '#2D302F' : hit ? '#F7F5F1' : 'rgba(247,245,241,.85)', weight: sel ? 3.2 : hit ? 2.6 : 0.9, fillColor: colour(value(f)), fillOpacity: st.q && !hit ? 0.35 : 0.82, dashArray: null };
  }

  /* -------------------------------------------------------------------- map */
  function initMap() {
    map = L.map($('[data-mm-map]'), { zoomControl: false, minZoom: 9, maxZoom: 17, zoomSnap: 0.5, maxBounds: [[24.6, 54.7], [25.6, 55.9]] }).setView([25.12, 55.25], 11);
    L.control.zoom({ position: 'topleft' }).addTo(map);
    if (map.attributionControl) map.attributionControl.setPrefix(false);
    L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics', keepBuffer: 4 }),
    ]).addTo(map);
    map.createPane('mmLabels'); map.getPane('mmLabels').style.zIndex = 450; map.getPane('mmLabels').style.pointerEvents = 'none';
    map.on('zoomend', labels);
    map.on('click', () => closePanel());
  }
  function draw() {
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
    labels();
  }
  let labelLayer;
  function labels() {
    if (labelLayer) map.removeLayer(labelLayer);
    labelLayer = L.layerGroup().addTo(map);
    const z = map.getZoom();
    layers.forEach((l, name) => {
      const f = figures(name); if (!usable(f)) return;
      const b = l.getBounds(), px = map.latLngToContainerPoint(b.getNorthEast()).x - map.latLngToContainerPoint(b.getSouthWest()).x;
      if (px < (z >= 13 ? 60 : 80)) return;                          // only where the label fits inside the shape
      L.marker(b.getCenter(), { pane: 'mmLabels', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'mm-lbl', html: `<b>${esc(METRICS[st.metric].list(value(f)))}</b>${z >= 12 ? `<span>${esc(name)}</span>` : ''}`, iconSize: null }) }).addTo(labelLayer);
    });
  }
  function restyle() { if (layer) layer.setStyle(style); labels(); }

  function hover(name, e) {
    if (matchMedia('(hover: none)').matches) return;
    if (!tip) { tip = document.createElement('div'); tip.className = 'mm-tip'; document.body.appendChild(tip); }
    const f = figures(name), M = METRICS[st.metric];
    tip.innerHTML = `<strong>${esc(name)}</strong>` + (usable(f)
      ? `<b>${esc(M.fmt(value(f)))}</b><small>${esc(M.short)} · ${esc(TYPES.find((t) => t[0] === st.type)[1].toLowerCase().replace('all', 'all homes'))} · ${esc(WIN_LONG[st.win])}</small><span>Click for details</span>`
      : '<small>Not enough sales to show this figure</small>');
    tip.hidden = false;
    const x = e.originalEvent.clientX, y = e.originalEvent.clientY;
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, x + 14) + 'px';
    tip.style.top = Math.max(8, y - tip.offsetHeight - 12) + 'px';
  }

  /* --------------------------------------------------------------- controls */
  function controls() {
    document.querySelectorAll('[data-mm-metric]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mmMetric === st.metric)));
    document.querySelectorAll('[data-mm-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mmType === st.type)));
    document.querySelectorAll('[data-mm-win]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mmWin === st.win)));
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
    box.innerHTML = rows.length ? rows.map(([name, v], i) => `<li><button type="button" data-mm-area="${esc(name)}" aria-current="${st.open === name}">
        <em>${i + 1}</em><span><b>${esc(name)}</b><i style="width:${Math.max(4, Math.round((100 * Math.abs(v)) / max))}%;background:${colour(v)}"></i></span><strong>${esc(M.list(v))}</strong></button></li>`).join('')
      : `<li class="mm-list__empty">${st.q ? 'No area matches your search.' : st.metric === 'chg' && st.win === '1y' ? '1-year price change needs a year of history before it can be shown. Try 6M or 3M.' : 'No figures for this choice yet.'}</li>`;
  }

  /* ---------------------------------------------------------------- legend */
  function legend() {
    const lg = $('[data-mm-legend]'), M = METRICS[st.metric], s = scale;
    if (!s || !s.count) { lg.innerHTML = `<strong>${esc(M.label)}</strong><small>${st.metric === 'chg' && st.win === '1y' ? 'Needs a full year of history: try 6M or 3M.' : 'No figures for this choice yet.'}</small>`; return; }
    const stops = s.ramp.map((c, i) => `${c} ${Math.round((100 * i) / (s.ramp.length - 1))}%`).join(',');
    const upd = data.updated ? new Date(data.updated) : null;
    lg.innerHTML = `<strong>${esc(M.label)}${M.unit ? ` <em>${M.unit}</em>` : ''}</strong>
      <i style="background:linear-gradient(90deg,${stops})"></i>
      <span><b>${esc(M.legend(s.lo))}</b><b>${esc(M.legend(s.hi))}</b></span>
      <small>${esc(TYPES.find((t) => t[0] === st.type)[1].replace('All', 'All homes'))} · ${esc(WIN_LONG[st.win])}${upd ? ' · updated ' + upd.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</small>`;
  }

  /* ----------------------------------------------------------------- panel */
  function openPanel(name, fly) {
    st.open = name; save(); renderPanel(); restyle(); list();
    const l = layers.get(name);
    if (fly && l) { const box = map.getContainer(), wide = box.clientWidth > 700; map.flyToBounds(l.getBounds(), { paddingTopLeft: [30, 30], paddingBottomRight: [wide ? 420 : 30, wide ? 30 : box.clientHeight * 0.6], maxZoom: 14, duration: 0.8 }); }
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
    const d = $('[data-mm-panel]'), name = st.open, f = figures(name);
    const kpi = (lbl, v, sub, cls) => `<div class="mm-kpi ${cls || ''}"><small>${lbl}</small><b>${v}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
    let body;
    if (!f || !f.n) body = `<p class="mm-note">No ${st.type === 'all' ? '' : TYPES.find((t) => t[0] === st.type)[1].toLowerCase() + ' '}sales registered here in the ${WIN_LONG[st.win]}.</p>`;
    else {
      const recent = (f.recent || []).slice(0, 8);
      body = `${f.n < MIN_SALES ? '<p class="mm-note">Few sales in this period, so these figures can swing.</p>' : ''}
        <div class="mm-kpis">
          ${kpi('Price / sqft', f.psf ? 'AED ' + Math.round(f.psf).toLocaleString() : '–', 'median')}
          ${kpi('Price change', f.chg != null ? METRICS.chg.fmt(f.chg) : '–', f.chg != null ? 'vs ' + WIN_PREV[st.win] : st.win === '1y' ? 'needs a year of history' : 'not enough sales', f.chg > 0 ? 'is-up' : f.chg < 0 ? 'is-down' : '')}
          ${kpi('Sales', f.n.toLocaleString(), 'AED ' + aed(f.vol))}
          ${kpi('Gross yield', f.yld != null ? METRICS.yld.fmt(f.yld) : '–', f.yld != null ? 'from Ejari rents' : 'not enough rents')}
        </div>
        ${f.off != null ? `<div class="mm-mix"><span style="width:${Math.round(f.off)}%"></span></div><p class="mm-mixl"><b>${Math.round(f.off)}%</b> off-plan · <b>${100 - Math.round(f.off)}%</b> ready</p>` : ''}
        ${spark(f.hist)}
        ${recent.length ? `<h4>Latest sales</h4><ul class="mm-sales">${recent.map((r) => `<li><div><b>${esc(r.p || r.t || 'Unit')}</b><small>${esc([r.b, r.sqft ? r.sqft.toLocaleString() + ' sqft' : '', r.o ? 'Off-plan' : 'Ready'].filter(Boolean).join(' · '))}</small></div><div><b>AED ${aed(r.v)}</b><small>${esc(new Date(r.d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</small></div></li>`).join('')}</ul>` : ''}`;
    }
    d.innerHTML = `<header><div><small>Dubai area</small><h3>${esc(name)}</h3></div><button type="button" class="mm-x" data-mm-close aria-label="Close">×</button></header>
      <p class="mm-win">${esc(TYPES.find((t) => t[0] === st.type)[1].replace('All', 'All homes'))} · ${esc(WIN_LONG[st.win])}</p>
      ${body}
      <a class="mm-cta" href="map?q=${encodeURIComponent(name)}">See projects in ${esc(name)}</a>
      <a class="mm-cta mm-cta--ghost" href="contact?subject=${encodeURIComponent('Market advice: ' + name)}">Talk to an advisor</a>
      <p class="mm-src">Source: Dubai Land Department open data (sales and Ejari rents). Figures are indicative and not a valuation.</p>`;
    requestAnimationFrame(() => d.classList.add('is-open'));
  }

  /* ------------------------------------------------------------------ start */
  function wire() {
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mm-metric],[data-mm-type],[data-mm-win]');
      if (b) { if (b.dataset.mmMetric) st.metric = b.dataset.mmMetric; if (b.dataset.mmType) st.type = b.dataset.mmType; if (b.dataset.mmWin) st.win = b.dataset.mmWin; refresh(); return; }
      const a = e.target.closest('[data-mm-area]'); if (a) { openPanel(a.dataset.mmArea, true); if (innerWidth <= 900) $('[data-mm-root]').classList.remove('is-list'); return; }
      if (e.target.closest('[data-mm-close]')) closePanel();
      if (e.target.closest('[data-mm-list-toggle]')) $('[data-mm-root]').classList.toggle('is-list');
    });
    $('[data-mm-q]').addEventListener('input', (e) => { st.q = e.target.value.trim(); restyle(); list(); });
    $('[data-mm-q]').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const first = $('[data-mm-area]'); if (first) openPanel(first.dataset.mmArea, true);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanel(); });
  }
  function start() {
    initMap(); wire(); controls();
    Promise.all([fetch(SHAPES_URL).then((r) => r.json()), fetch(DATA_URL, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)]).then(([sh, d]) => {
      shapes = { type: 'FeatureCollection', features: sh.features.filter((f) => (f.properties.r || 'Dubai') === 'Dubai') };
      data = d;
      $('[data-mm-root]').classList.remove('is-loading');
      if (!data) { $('[data-mm-legend]').innerHTML = '<strong>Market figures</strong><small>The figures are being prepared. Please check back shortly.</small>'; draw(); return; }
      const upd = data.updated ? new Date(data.updated) : null;
      const sub = $('[data-mm-updated]'); if (sub && upd) sub.textContent = `Dubai Land Department sales and Ejari rents · updated ${upd.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;
      draw(); buildScale(); restyle(); legend(); list();
      const a = urlP.get('a'); if (a && layers.has(a)) openPanel(a, true);
    });
  }
  // Loads on the first time its tab is shown (market.js calls show()); after that only tells Leaflet the box is visible again.
  let started = false;
  window.ObelumMarketMap = {
    show() {
      if (!$('[data-mm-map]')) return;
      if (!started) { started = true; start(); return; }
      requestAnimationFrame(() => { map.invalidateSize(); labels(); });
    },
  };
  // Opened straight on the tab (market-data?tab=market-map): market.js may have run first.
  const panel = document.querySelector('[data-panel="areamap"]');
  if (panel && !panel.hidden) window.ObelumMarketMap.show();
})();
