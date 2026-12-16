/* Obelum map: Areas mode (16 Dec 2026).
 *
 * Projects | Areas switch at the start of the filter bar. In Areas mode the Dubai communities are coloured by a
 * market figure computed from Dubai Land Department open data (sales and Ejari rents) by the obelum-data job on
 * our VPS (tools/area-data/collect.py): average (median) price per sqft, sales volume, capital appreciation or
 * rental yield, for all homes, apartments or villas, over the last 12, 6 or 3 months.
 * Hovering an area shows its figures; clicking it opens a panel with its trend and latest sales.
 *
 * Hooks in assets/js/map.js: style(), click(), hover() and `on` (pins hidden, every community drawn).
 */
(() => {
  const DATA_URLS = ['https://data.obelum.ae/area-metrics.json']; // served by the obelum-data job on the VPS
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nk = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const aed = (v) => (v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)}M` : `${Math.round(v / 1e3)}K`);

  const METRICS = {
    psf: { label: 'Avg price / sqft', short: 'Price / sqft', fmt: (v) => `AED ${Math.round(v).toLocaleString()}`, legend: (v) => Math.round(v).toLocaleString() },
    n: { label: 'Sales volume', short: 'Sales', fmt: (v) => `${v.toLocaleString()} sales`, legend: (v) => Math.round(v).toLocaleString() },
    chg: { label: 'Capital appreciation', short: 'Price change', fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`, legend: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%`, diverging: true },
    yld: { label: 'Rental yield', short: 'Gross yield', fmt: (v) => `${v.toFixed(1)}%`, legend: (v) => `${v.toFixed(1)}%` },
  };
  const TYPES = [['all', 'All'], ['apt', 'Apartment'], ['villa', 'Villa']];
  const WINDOWS = [['1y', '1 Y'], ['6m', '6 M'], ['3m', '3 M']];
  const WIN_LONG = { '1y': 'last 12 months', '6m': 'last 6 months', '3m': 'last 3 months' };
  // Sequential ramp in the brand's warm tones (Chalk -> Timberwolf -> Gold -> Raw Umber -> Deep Umber);
  // appreciation uses a diverging ramp (falls in slate blue, rises in gold/umber).
  const RAMP = ['#F1EBDD', '#E2D3B4', '#CDB585', '#B39F74', '#9C7A4E', '#7A5938', '#4A3522'];
  const DIVERGE = ['#4F6D8A', '#7F97AD', '#B9C6D1', '#EFE9DD', '#D9C08E', '#B3894F', '#7A5938'];
  const MIN_SALES = 8;            // fewer sales than this in the window: shown grey, "not enough sales"

  // The job already places every sale on one of our community shapes (by its project's map position, see
  // tools/area-data/collect.py), so the file is keyed by the shape's name in data/communities.json.

  const st = { on: false, metric: 'psf', type: 'all', win: '1y', data: null, load: null, byOutline: new Map(), scale: null, open: null };
  try { Object.assign(st, JSON.parse(localStorage.getItem('obelum-areas') || '{}'), { on: false, data: null, load: null, byOutline: new Map(), scale: null, open: null }); } catch (e) { /* private mode */ }
  const save = () => { try { localStorage.setItem('obelum-areas', JSON.stringify({ metric: st.metric, type: st.type, win: st.win })); } catch (e) { /* */ } };

  function load() {
    if (st.load) return st.load;
    const tryAt = (i) => (i >= DATA_URLS.length ? Promise.resolve(null)
      : fetch(DATA_URLS[i], { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : Promise.reject())).catch(() => tryAt(i + 1)));
    st.load = tryAt(0).then((d) => { st.data = d; index(); return d; });
    return st.load;
  }

  // Outline id -> list of DLD area records
  function index() {
    st.byOutline.clear();
    if (!st.data) return;
    const dld = st.data.areas || {};
    const comms = (window.ObelumMap && window.ObelumMap.comms()) || null;
    if (!comms) return;
    comms.features.forEach((f) => {
      if ((f.properties.r || 'Dubai') !== 'Dubai') return;
      const rec = dld[f.properties.n];
      if (rec) st.byOutline.set(f.properties.id, [{ k: f.properties.n, ...rec }]);
    });
  }

  // Combine one or more DLD areas into one set of figures for an outline (weighted by sales).
  function figures(id) {
    const recs = st.byOutline.get(id); if (!recs) return null;
    const parts = recs.map((r) => r.t && r.t[st.type] && r.t[st.type].m && r.t[st.type].m[st.win] ? { m: r.t[st.type].m[st.win], t: r.t[st.type], r } : null).filter(Boolean);
    if (!parts.length) return null;
    const n = parts.reduce((s, p) => s + (p.m.n || 0), 0);
    const w = (k) => { let s = 0, ww = 0; parts.forEach((p) => { if (p.m[k] != null) { s += p.m[k] * p.m.n; ww += p.m.n; } }); return ww ? s / ww : null; };
    return { n, psf: w('psf'), chg: w('chg'), yld: w('yld'), off: w('off'), vol: parts.reduce((s, p) => s + (p.m.vol || 0), 0), parts };
  }
  const value = (f) => (f ? (st.metric === 'n' ? f.n : f[st.metric]) : null);

  function buildScale() {
    const vals = [];
    st.byOutline.forEach((_, id) => { const f = figures(id); const v = value(f); if (v != null && f.n >= MIN_SALES) vals.push(v); });
    vals.sort((a, b) => a - b);
    const q = (p) => vals.length ? vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))] : 0;
    const M = METRICS[st.metric];
    if (M.diverging) {
      const lim = Math.max(Math.abs(q(0.05)), Math.abs(q(0.95)), 1);
      st.scale = { lo: -lim, hi: lim, ramp: DIVERGE, at: (v) => Math.max(0, Math.min(1, (v + lim) / (2 * lim))) };
    } else {
      const lo = q(0.05), hi = q(0.95);
      const logish = st.metric === 'n' || st.metric === 'psf';
      const tr = (v) => (logish ? Math.log(Math.max(v, 1)) : v);
      st.scale = { lo, hi, ramp: RAMP, at: (v) => (hi > lo ? Math.max(0, Math.min(1, (tr(v) - tr(lo)) / (tr(hi) - tr(lo)))) : 0.5) };
    }
  }
  function colour(v) {
    const r = st.scale.ramp, t = st.scale.at(v) * (r.length - 1), i = Math.floor(t), f = t - i;
    if (i >= r.length - 1) return r[r.length - 1];
    const a = r[i].match(/\w\w/g).map((h) => parseInt(h, 16)), b = r[i + 1].match(/\w\w/g).map((h) => parseInt(h, 16));
    return '#' + a.map((x, k) => Math.round(x + (b[k] - x) * f).toString(16).padStart(2, '0')).join('');
  }

  /* -------------------------------------------------------------- map.js hooks */
  function style(feature) {
    if (!st.on || (feature.properties.r || 'Dubai') !== 'Dubai') return null;
    const f = figures(feature.properties.id), v = value(f);
    const sel = st.open === feature.properties.id;
    if (v == null || !f || f.n < MIN_SALES) return { color: '#F7F5F1', weight: sel ? 2.5 : 0.8, opacity: 0.55, fillColor: '#8E8B85', fillOpacity: 0.18, dashArray: '2 4' };
    return { color: sel ? '#2D302F' : '#F7F5F1', weight: sel ? 3 : 1, opacity: sel ? 1 : 0.9, fillColor: colour(v), fillOpacity: 0.78, dashArray: null };
  }
  function click(feature, layer) {
    if (!st.on) return false;
    openPanel(feature.properties.id, feature.properties.n, layer);
    return true;
  }
  let tip;
  function hover(feature, e, leave) {
    if (!st.on) return;
    if (!tip) { tip = document.createElement('div'); tip.className = 'marea-tip'; document.body.appendChild(tip); }
    if (leave) { tip.hidden = true; return; }
    const f = figures(feature.properties.id), v = value(f);
    const M = METRICS[st.metric];
    tip.innerHTML = `<strong>${esc(feature.properties.n)}</strong>` + (v != null && f.n >= MIN_SALES
      ? `<b>${esc(M.fmt(v))}</b><small>${esc(M.short)} · ${esc(TYPES.find((t) => t[0] === st.type)[1].toLowerCase().replace('all', 'all homes'))} · ${esc(WIN_LONG[st.win])}</small><span>Click for details</span>`
      : `<small>Not enough sales to show this figure</small>`);
    tip.hidden = false;
    const x = e.originalEvent.clientX, y = e.originalEvent.clientY;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(innerWidth - w - 8, x + 14) + 'px';
    tip.style.top = Math.max(8, y - h - 12) + 'px';
  }

  /* ---------------------------------------------------------------- the bar */
  function setMode(on) {
    st.on = on;
    const app = $('.mapapp'); app.classList.toggle('is-areas', on);
    document.querySelectorAll('[data-area-mode]').forEach((b) => b.setAttribute('aria-selected', String((b.dataset.areaMode === 'areas') === on)));
    try { const u = new URL(location.href); if (on) u.searchParams.set('mode', 'areas'); else u.searchParams.delete('mode'); history.replaceState(history.state, '', u); } catch (e) { /* */ }
    if (!on) { closePanel(); legend(); if (window.ObelumMap) window.ObelumMap.redraw(); return; }
    app.classList.add('is-areas-loading');
    Promise.all([load(), window.ObelumMap ? window.ObelumMap.ready() : null]).then(() => {
      app.classList.remove('is-areas-loading');
      if (!st.data) { note('Area figures are being prepared. Please check back shortly.'); return; }
      index(); buildScale(); legend(); chip();
      if (window.ObelumMap) window.ObelumMap.redraw();
    });
  }
  function refresh() { buildScale(); legend(); chip(); if (st.open) renderPanel(); if (window.ObelumMap) window.ObelumMap.restyle(); }

  function chip() {
    const b = $('[data-area-metric]'); if (!b) return;
    b.querySelector('span').textContent = `${METRICS[st.metric].short} · ${WINDOWS.find((w) => w[0] === st.win)[1].replace(' ', '')}${st.type !== 'all' ? ' · ' + TYPES.find((t) => t[0] === st.type)[1] + 's' : ''}`;
  }

  function metricPanel() {
    const pn = $('[data-area-panel]');
    const seg = (name, items, cur) => `<div class="mseg" role="radiogroup" aria-label="${name}">${items.map(([v, l]) => `<button type="button" role="radio" aria-checked="${v === cur}" data-${name}="${v}">${l}</button>`).join('')}</div>`;
    pn.innerHTML = `<div class="mpanel__head"><strong>Area metrics</strong></div>
      <div class="mpanel__body marea-menu">
        ${seg('type', TYPES, st.type)}
        ${seg('win', WINDOWS, st.win)}
        <ul class="mmetric" role="radiogroup" aria-label="Metric">${Object.entries(METRICS).map(([k, m]) => `<li><button type="button" role="radio" aria-checked="${k === st.metric}" data-metric="${k}"><span>${m.label}</span><i aria-hidden="true"></i></button></li>`).join('')}</ul>
        <p class="mpanel__note">Dubai Land Department sales and Ejari rents. Prices are medians per built sqft; yield is a year's median rent over the median sale price.</p>
        <div class="mpanel__foot"><span></span><button type="button" class="is-main" data-area-close-menu>Done</button></div>
      </div>`;
    return pn;
  }
  function toggleMenu(btn) {
    const pn = $('[data-area-panel]');
    if (!pn.hidden) { pn.hidden = true; btn.setAttribute('aria-expanded', 'false'); return; }
    metricPanel(); pn.hidden = false; btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect(), host = $('.mapapp').getBoundingClientRect();
    pn.style.left = Math.max(8, Math.min(r.left - host.left, host.width - pn.offsetWidth - 8)) + 'px';
  }

  /* ------------------------------------------------------------------ legend */
  function legend() {
    let lg = $('.marea-legend');
    if (!st.on || !st.data || !st.scale) { if (lg) lg.hidden = true; return; }
    if (!lg) { lg = document.createElement('div'); lg.className = 'marea-legend'; $('.mstage').appendChild(lg); }
    const M = METRICS[st.metric], s = st.scale;
    const stops = s.ramp.map((c, i) => `${c} ${Math.round((100 * i) / (s.ramp.length - 1))}%`).join(',');
    const upd = st.data.updated ? new Date(st.data.updated) : null;
    lg.hidden = false;
    lg.innerHTML = `<strong>${esc(M.label)}${st.metric === 'psf' ? ' <em>AED</em>' : ''}</strong>
      <i style="background:linear-gradient(90deg,${stops})"></i>
      <span><b>${esc(M.legend(s.lo))}</b><b>${esc(M.legend(s.hi))}</b></span>
      <small>${esc(TYPES.find((t) => t[0] === st.type)[1].replace('All', 'All homes'))} · ${esc(WIN_LONG[st.win])}<br>Source: Dubai Land Department${upd ? ' · updated ' + upd.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</small>`;
  }
  function note(t) { let lg = $('.marea-legend'); if (!lg) { lg = document.createElement('div'); lg.className = 'marea-legend'; $('.mstage').appendChild(lg); } lg.hidden = false; lg.innerHTML = `<small>${esc(t)}</small>`; }

  /* --------------------------------------------------------------- area panel */
  function openPanel(id, name) { st.open = id; st.openName = name; renderPanel(); if (window.ObelumMap) window.ObelumMap.restyle(); }
  function closePanel() { st.open = null; const d = $('.marea'); if (d) d.classList.remove('is-open'); if (window.ObelumMap && st.on) window.ObelumMap.restyle(); }
  function spark(hist) {
    const pts = (hist || []).filter((h) => h[1] && h[2] >= 3).slice(-18);
    if (pts.length < 3) return '';
    const W = 300, H = 90, xs = (i) => 6 + (i * (W - 12)) / (pts.length - 1);
    const vs = pts.map((p) => p[1]), lo = Math.min(...vs), hi = Math.max(...vs), ys = (v) => H - 14 - ((v - lo) / (hi - lo || 1)) * (H - 30);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(p[1]).toFixed(1)}`).join('');
    const lbl = (p) => new Date(p[0] + '-01').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
    return `<figure class="marea__chart"><figcaption>Median price per sqft, by month</figcaption>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Median price per sqft by month"><path d="${d}L${xs(pts.length - 1)},${H - 14}L6,${H - 14}Z" class="a"/><path d="${d}" class="l"/>
      <circle cx="${xs(pts.length - 1)}" cy="${ys(vs[vs.length - 1])}" r="3.5"/></svg>
      <div class="marea__axis"><span>${lbl(pts[0])}</span><span>AED ${Math.round(lo).toLocaleString()} – ${Math.round(hi).toLocaleString()}</span><span>${lbl(pts[pts.length - 1])}</span></div></figure>`;
  }
  function renderPanel() {
    let d = $('.marea');
    if (!d) {
      d = document.createElement('aside'); d.className = 'marea'; d.setAttribute('aria-label', 'Area details');
      $('.mstage').appendChild(d);
      d.addEventListener('click', (e) => {
        if (e.target.closest('[data-area-x]')) return closePanel();
        const t = e.target.closest('[data-ptype]'); if (t) { st.type = t.dataset.ptype; save(); refresh(); }
        if (e.target.closest('[data-area-projects]')) { const n = st.openName; setMode(false); if (window.ObelumMap) window.ObelumMap.showDistrict(n); }
      });
    }
    const f = figures(st.open);
    const M = METRICS;
    const kpi = (lbl, v, sub, cls) => `<div class="marea__kpi ${cls || ''}"><small>${lbl}</small><b>${v}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
    let body;
    if (!f || !f.n) {
      body = `<p class="marea__empty">No ${st.type === 'all' ? '' : TYPES.find((t) => t[0] === st.type)[1].toLowerCase() + ' '}sales registered here in the ${WIN_LONG[st.win]}.</p>`;
    } else {
      const thin = f.n < MIN_SALES;
      const main = f.parts.sort((a, b) => b.m.n - a.m.n)[0];
      const recent = f.parts.flatMap((p) => p.r.recent || []).sort((a, b) => (b.d || '').localeCompare(a.d || '')).slice(0, 8);
      body = `${thin ? '<p class="marea__thin">Few sales in this period, so these figures can swing.</p>' : ''}
        <div class="marea__kpis">
          ${kpi('Price / sqft', f.psf ? 'AED ' + Math.round(f.psf).toLocaleString() : '–', 'median')}
          ${kpi('Price change', f.chg != null ? M.chg.fmt(f.chg) : '–', 'vs previous ' + WIN_LONG[st.win].replace('last ', ''), f.chg > 0 ? 'is-up' : f.chg < 0 ? 'is-down' : '')}
          ${kpi('Sales', f.n.toLocaleString(), 'AED ' + aed(f.vol))}
          ${kpi('Gross yield', f.yld != null ? M.yld.fmt(f.yld) : '–', f.yld != null ? 'from Ejari rents' : 'not enough rents')}
        </div>
        ${f.off != null ? `<div class="marea__mix"><span style="width:${Math.round(f.off)}%"></span></div><p class="marea__mixl"><b>${Math.round(f.off)}%</b> off-plan · <b>${100 - Math.round(f.off)}%</b> ready</p>` : ''}
        ${spark(main.t.hist)}
        ${recent.length ? `<h4>Latest sales</h4><ul class="marea__sales">${recent.map((r) => `<li><div><b>${esc(r.p || r.t || 'Unit')}</b><small>${esc([r.b, r.sqft ? r.sqft.toLocaleString() + ' sqft' : '', r.o ? 'Off-plan' : 'Ready'].filter(Boolean).join(' · '))}</small></div><div><b>AED ${aed(r.v)}</b><small>${esc(new Date(r.d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</small></div></li>`).join('')}</ul>` : ''}`;
    }
    d.innerHTML = `<header><div><small>Dubai area</small><h3>${esc(st.openName)}</h3></div><button type="button" class="marea__x" data-area-x aria-label="Close">×</button></header>
      <div class="mseg mseg--sm">${TYPES.map(([v, l]) => `<button type="button" data-ptype="${v}" aria-pressed="${v === st.type}">${l}</button>`).join('')}</div>
      <p class="marea__win">${esc(WIN_LONG[st.win].replace(/^l/, 'L'))}</p>
      ${body}
      <button type="button" class="marea__cta" data-area-projects>See projects in ${esc(st.openName)}</button>
      <p class="marea__src">Source: Dubai Land Department open data. Figures are indicative and not a valuation.</p>`;
    requestAnimationFrame(() => d.classList.add('is-open'));
  }

  /* -------------------------------------------------------------------- start */
  function init() {
    const chips = $('.mbar__chips'); if (!chips) return;
    const sw = document.createElement('div');
    sw.className = 'mmode'; sw.setAttribute('role', 'tablist'); sw.setAttribute('aria-label', 'Show on the map');
    sw.innerHTML = `<button type="button" role="tab" data-area-mode="projects" aria-selected="true"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M10 17.6s-5.4-5.4-5.4-9.4a5.4 5.4 0 0 1 10.8 0c0 4-5.4 9.4-5.4 9.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="10" cy="8.2" r="1.9" fill="none" stroke="currentColor" stroke-width="1.5"/></svg><span>Projects</span></button>
      <button type="button" role="tab" data-area-mode="areas" aria-selected="false"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M3 5.5l4.5-2 5 2 4.5-2v11l-4.5 2-5-2-4.5 2z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7.5 3.5v11M12.5 5.5v11" fill="none" stroke="currentColor" stroke-width="1.5"/></svg><span>Areas</span></button>`;
    chips.parentNode.insertBefore(sw, chips);
    const mb = document.createElement('button');
    mb.type = 'button'; mb.className = 'mchip mchip--metric'; mb.dataset.areaMetric = ''; mb.setAttribute('aria-haspopup', 'true'); mb.setAttribute('aria-expanded', 'false');
    mb.innerHTML = '<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M3 5h14M5.5 10h9M8 15h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg><span>Metrics</span>';
    chips.insertBefore(mb, chips.firstChild);
    const pn = document.createElement('div'); pn.className = 'mpanel mpanel--areas'; pn.dataset.areaPanel = ''; pn.setAttribute('role', 'dialog'); pn.setAttribute('aria-label', 'Area metrics'); pn.hidden = true;
    $('.mapapp').appendChild(pn);
    chip();

    sw.addEventListener('click', (e) => { const b = e.target.closest('[data-area-mode]'); if (b) setMode(b.dataset.areaMode === 'areas'); });
    mb.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(mb); });
    pn.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('[data-type],[data-win],[data-metric]');
      if (b) { Object.assign(st, b.dataset.type ? { type: b.dataset.type } : b.dataset.win ? { win: b.dataset.win } : { metric: b.dataset.metric }); save(); metricPanel(); refresh(); return; }
      if (e.target.closest('[data-area-close-menu]')) { pn.hidden = true; mb.setAttribute('aria-expanded', 'false'); }
    });
    document.addEventListener('click', (e) => { if (!pn.hidden && !e.target.closest('[data-area-panel],[data-area-metric]')) { pn.hidden = true; mb.setAttribute('aria-expanded', 'false'); } });
    document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (!pn.hidden) { pn.hidden = true; mb.setAttribute('aria-expanded', 'false'); } else if (st.open) closePanel(); });
    if (window.ObelumMenus) ObelumMenus.add({ isOpen: () => !pn.hidden, close: () => { pn.hidden = true; mb.setAttribute('aria-expanded', 'false'); }, parts: () => [pn, mb] });
    if (new URLSearchParams(location.search).get('mode') === 'areas') setMode(true);
  }

  window.ObelumAreas = { get on() { return st.on; }, style, click, hover, setMode };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
