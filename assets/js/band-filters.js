/* Projects and Home pages, desktop: the map's filter menus in the pinned band (28 Nov 2026).
 * [Districts] [Developers] [Price] [Payments] [Handover] [Unit type] [Bedrooms] [Status], left of
 * [Share | Saved] [Currency | Unit]. Choosing filters narrows the catalogue to the matching projects
 * (same rules as the map's menus); switching to the map carries them over (buy-view.js reads
 * window.ObelumBandFilters.mapParams()). If the band gets too tight, the Map/Catalogue switch hides.
 * Panels reuse the map's menu look (assets/css/map.css). Built after band.js (assets/js/band.js).
 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const S = () => window.ObelumSearch || {};
  const bar = $('.btbar'); if (!bar || !$('#property-search[data-psearch-inline]')) return; // Projects and Home (their results show the filtered projects)
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const money = (v) => (v >= 1e6 ? `${parseFloat((v / 1e6).toFixed(2))}M` : `${Math.round(v / 1e3)}K`);

  const TYPE_LABEL = { Apartments: 'Apartment' };
  const STATUS_ORDER = ['On Sale', 'Presale (EOI)', 'Start of Sales', 'Announced', 'Out of Stock'];
  const STATUS_LABEL = { 'Out of Stock': 'Sold out' };
  const DEFAULT_ST = ['On Sale', 'Presale (EOI)', 'Start of Sales', 'Announced'];
  const PRICE_STEPS = [500000, 750000, 1000000, 1500000, 2000000, 3000000, 4000000, 6000000, 8000000, 10000000, 15000000, 20000000, 30000000, 50000000, 100000000];
  const PAY_OPTS = [['post', 'Post-handover payment plan'], ['b10', 'Down payment 10% or less'], ['b20', 'Down payment 20% or less'], ['h50', '50% or less paid by handover']];
  const UAE_R = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras al-Khaimah', 'Umm al-Quwain', 'Fujairah'];
  const TWO = !!$('[data-view-switch]'); // Projects page: two bands (search + buttons on top, menus below) and an Emirate menu (30 Nov 2026)
  const LIST_KEYS = ['reg', 'area', 'dev', 'pay', 'ho', 'type', 'beds', 'st'];
  const EMIRATE_MENU = ['Dubai', 'Abu Dhabi', 'Ras al-Khaimah'];   // the Emirate menu (7 Dec 2026)

  const F = { sort: '', pmin: 0, pmax: 0, reg: new Set(), area: new Set(), dev: new Set(), pay: new Set(), ho: new Set(), type: new Set(), beds: new Set(), st: new Set(DEFAULT_ST), all: false };
  let data = [], pay = {};
  const uae = (p) => (p.r ? UAE_R.includes(p.r) : p.la >= 22.5 && p.la <= 26.3 && p.lo >= 51.5 && p.lo <= 56.5);
  const hoKey = (p) => (p.st === 'ready' ? 'ready' : p.y ? (p.y >= 2031 ? '2031+' : String(p.y)) : 'tba');
  const sameSet = (a, arr) => a.size === arr.length && arr.every((x) => a.has(x));
  function test(p, skip) {
    if (!F.all && !uae(p)) return false;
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
    return true;
  }
  const active = () => !!(F.sort || F.pmin || F.pmax || LIST_KEYS.some((k) => (k === 'st' ? !sameSet(F.st, DEFAULT_ST) : F[k].size)));

  /* ------------------------------------------------------------ options */
  function options(get, key, full) {
    const c = new Map();
    if (full) data.forEach((p) => [].concat(get(p) || []).forEach((v) => { if (v && !c.has(v)) c.set(v, 0); }));
    data.forEach((p) => { if (test(p, key)) [].concat(get(p) || []).forEach((v) => { if (v) c.set(v, (c.get(v) || 0) + 1); }); });
    F[key].forEach((v) => { if (!c.has(v)) c.set(v, 0); });
    if (key === 'area' || key === 'dev') [...c].forEach(([v, n]) => { if (!n && !F[key].has(v)) c.delete(v); }); // none with 0 projects, unless ticked
    return [...c].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(b[0])).map(([v, n]) => ({ v, l: v, n }));
  }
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
  function countWith(key, val) { const keep = F[key]; F[key] = new Set([val]); const n = data.reduce((s, p) => s + (test(p) ? 1 : 0), 0); F[key] = keep; return n; }
  function handoverOptions() {
    const c = new Map();
    data.forEach((p) => { if (test(p, 'ho')) { const k = hoKey(p); c.set(k, (c.get(k) || 0) + 1); } });
    const keys = ['ready', ...[...c.keys()].filter((k) => /^\d/.test(k)).sort(), 'tba'];
    return keys.filter((k) => c.has(k) || F.ho.has(k)).map((k) => ({ v: k, n: c.get(k) || 0, l: k === 'ready' ? 'Ready / completed' : k === 'tba' ? 'Date to be announced' : k === '2031+' ? '2031 and later' : `Handover ${k}` }));
  }

  /* ------------------------------------------------------------- panels */
  const foot = (key) => `<div class="mpanel__foot"><button type="button" data-clear="${key}">Clear</button><button type="button" class="is-main" data-close-panel>Done</button></div>`;
  function checklist(key, opts, searchable) {
    const box = document.createElement('div'); box.className = 'mpanel__body';
    box.innerHTML = `${searchable ? `<input class="mpanel__find" type="search" placeholder="Search ${esc(MENUS[key].label.toLowerCase())}…" aria-label="Search">` : ''}
      <ul class="mcheck" role="listbox" aria-multiselectable="true">${opts.map((o) => `<li${o.first ? ' class="mcheck__split"' : ''}><label class="${o.n ? '' : 'is-zero'}">
        <input type="checkbox" value="${esc(o.v)}"${F[key].has(o.v) ? ' checked' : ''}><span>${esc(o.l)}</span><em>${o.n.toLocaleString()}</em></label></li>`).join('')}</ul>${foot(key)}`;
    box.addEventListener('change', (e) => {
      const cb = e.target.closest('input[type=checkbox]'); if (!cb) return;
      if (cb.checked) F[key].add(cb.value); else F[key].delete(cb.value); // several districts can be chosen together
      // A district or developer with nothing under the current filters (abroad, or only sold out): widen so it shows.
      if (cb.checked && (key === 'area' || key === 'dev') && cb.closest('label').classList.contains('is-zero')) { F.all = true; F.st = new Set(STATUS_ORDER); }
      if (!F.area.size && !F.dev.size) F.all = false;
      apply(); refreshPanel();
    });
    const find = box.querySelector('.mpanel__find');
    if (find) find.addEventListener('input', () => { const t = norm(find.value); box.querySelectorAll('.mcheck li').forEach((li) => { li.hidden = !!t && !norm(li.textContent).includes(t); }); });
    return box;
  }
  function pricePanel() {
    const box = document.createElement('div'); box.className = 'mpanel__body mpanel__body--price';
    const opt = (v, sel) => `<option value="${v}"${+sel === v ? ' selected' : ''}>${v ? 'AED ' + money(v) : 'Any'}</option>`;
    box.innerHTML = `<p class="mprice__label">Order the list</p>
      <div class="mquick mquick--sort">${[['asc', 'Min &lt; Max'], ['desc', 'Max &gt; Min']].map(([v, l]) => `<button type="button" data-sort="${v}" class="${F.sort === v ? 'is-on' : ''}" aria-pressed="${F.sort === v}">${l}</button>`).join('')}</div>
      <div class="mprice">
        <label><span>Min price</span><select data-p="pmin">${[0, ...PRICE_STEPS].map((v) => opt(v, F.pmin)).join('')}</select></label>
        <label><span>Max price</span><select data-p="pmax">${[0, ...PRICE_STEPS].map((v) => opt(v, F.pmax)).join('')}</select></label></div>
      <div class="mquick">${[[0, 1e6, 'Under 1M'], [1e6, 2e6, '1M – 2M'], [2e6, 4e6, '2M – 4M'], [4e6, 8e6, '4M – 8M'], [1e7, 0, '10M+'], [3e7, 0, '30M+'], [5e7, 0, '50M+'], [1e8, 0, '100M+']]
        .map(([a, b, l]) => `<button type="button" data-range="${a},${b}" class="${F.pmin === a && F.pmax === b ? 'is-on' : ''}">${l}</button>`).join('')}</div>
      <p class="mpanel__note">Developer starting prices. A project shows if any of its units fits the range.</p>${foot('price')}`;
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-sort]'); if (!b) return; F.sort = F.sort === b.dataset.sort ? '' : b.dataset.sort; apply(); refreshPanel(); });
    box.addEventListener('change', (e) => { const s = e.target.closest('[data-p]'); if (!s) return; F[s.dataset.p] = +s.value; apply(); refreshPanel(); });
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-range]'); if (!b) return; const [a, z] = b.dataset.range.split(',').map(Number); F.pmin = a; F.pmax = z; apply(); refreshPanel(); });
    return box;
  }
  function bedsPanel() {
    const box = document.createElement('div'); box.className = 'mpanel__body';
    const opts = [['0', 'Studio'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5+']];
    box.innerHTML = `<div class="mbeds">${opts.map(([v, l]) => `<button type="button" data-bed="${v}" class="${F.beds.has(v) ? 'is-on' : ''}" aria-pressed="${F.beds.has(v)}">${l}</button>`).join('')}</div>
      <p class="mpanel__note">Choose one or more. Offices and shops have no bedrooms and are hidden while this is set.</p>${foot('beds')}`;
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-bed]'); if (!b) return; F.beds.has(b.dataset.bed) ? F.beds.delete(b.dataset.bed) : F.beds.add(b.dataset.bed); apply(); refreshPanel(); });
    return box;
  }
  const MENUS = {
    ...(TWO ? { reg: { label: 'Emirate', panel: () => checklist('reg', EMIRATE_MENU.map((v) => ({ v, l: v.replace('Ras al-Khaimah', 'Ras Al Khaimah').replace('Umm al-Quwain', 'Umm Al Quwain'), n: countWith('reg', v) }))) } /* only Dubai, Abu Dhabi and Ras Al Khaimah listed (7 Dec 2026) */ } : {}),
    area: { label: 'Districts', panel: () => checklist('area', topThenAlpha(options((p) => p.a || p.r, 'area', true).filter((o) => !UAE_R.includes(o.v) || F.area.has(o.v)), 8), true) },
    dev: { label: 'Developers', panel: () => checklist('dev', topDevsThenAlpha(options((p) => p.dv, 'dev', true)), true) },
    price: { label: 'Price', panel: pricePanel },
    pay: { label: 'Payments', panel: () => checklist('pay', PAY_OPTS.map(([v, l]) => ({ v, l, n: countWith('pay', v) }))) },
    ho: { label: 'Handover', panel: () => checklist('ho', handoverOptions()) },
    type: { label: 'Unit type', panel: () => checklist('type', options((p) => p.t, 'type').map((o) => ({ ...o, l: TYPE_LABEL[o.v] || o.v }))) },
    beds: { label: 'Bedrooms', panel: bedsPanel },
    st: { label: 'Status', panel: () => checklist('st', STATUS_ORDER.map((v) => ({ v, l: STATUS_LABEL[v] || v, n: countWith('st', v) }))) },
  };

  function summary(key) {
    if (key === 'price') { const ord = F.sort === 'asc' ? 'Min < Max' : F.sort === 'desc' ? 'Max > Min' : ''; if (!F.pmin && !F.pmax) return ord; return F.pmin && F.pmax ? `${money(F.pmin)} – ${money(F.pmax)}` : F.pmin ? `${money(F.pmin)}+` : `Up to ${money(F.pmax)}`; }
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
  const label = () => Object.keys(MENUS).map((k) => { const s = summary(k); return s ? (/^\d+$/.test(s) ? `${MENUS[k].label} (${s})` : k === 'price' && !F.pmin && !F.pmax ? `Price ${s}` : s) : ''; }).filter(Boolean).join(' · ');

  /* ---------------------------------------------------------- band chips */
  const wrap = document.createElement('div'); wrap.className = 'btf'; wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', 'Filter the projects');
  wrap.innerHTML = Object.keys(MENUS).map((k) => `<button type="button" class="mchip btf__chip" data-bmenu="${k}" aria-haspopup="true" aria-expanded="false"><span>${MENUS[k].label}</span></button>`).join('')
    + '<button type="button" class="btf__reset" data-bf-reset hidden>Clear all</button>';
  const ai = $('.btbar__ai', bar); if (ai) ai.after(wrap); else $('.btbar__in', bar).prepend(wrap);
  // Share before Saved
  const grp = $('[data-bt-saved]', bar) && $('[data-bt-saved]', bar).parentElement, sh = grp && $('[data-share]', grp);
  // Saved | Share on both pages (Projects reordered 30 Nov 2026)
  bar.classList.add('btbar--filters');
  if (TWO) { const row = document.createElement('div'); row.className = 'btbar__row2'; row.appendChild(wrap); bar.appendChild(row); bar.classList.add('btbar--two'); }
  // A mouse wheel scrolls the menus sideways when they do not all fit.
  wrap.addEventListener('wheel', (e) => { if (wrap.scrollWidth <= wrap.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); wrap.scrollLeft += e.deltaY; }, { passive: false });
  // The AI search: compact on the left; a click opens it to full width over the filters (a spacer keeps the
  // filters in place), leaving it empty closes it again. Shown pinned or not.
  if (ai) {
    const room = document.createElement('span'); room.className = 'btbar__ai-room'; room.hidden = true; ai.after(room);
    ai.querySelectorAll('input, button').forEach((x) => { x.tabIndex = 0; });
    const q = ai.elements.q, full = q ? q.placeholder : '';
    const short = () => { if (q) q.placeholder = ai.offsetWidth > 400 ? full : 'Ask Obie: 2-bed in Business Bay'; }; // the full example when there is room
    short(); addEventListener('resize', short); if (window.ResizeObserver) new ResizeObserver(short).observe(ai);
    const close = () => { ai.classList.remove('is-open'); room.hidden = true; short(); };
    ai.addEventListener('focusin', () => { ai.classList.add('is-open'); });
    ai.addEventListener('click', () => { ai.classList.add('is-open'); if (ai.elements.q) ai.elements.q.focus(); });
    ai.addEventListener('focusout', () => setTimeout(() => { if (!ai.contains(document.activeElement) && !(ai.elements.q && ai.elements.q.value.trim())) close(); }, 0));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ai.classList.contains('is-open')) { if (ai.elements.q) ai.elements.q.blur(); close(); } });
    // band.js turns its fields off (tabIndex -1) while not pinned; keep them on here.
    new MutationObserver(() => ai.querySelectorAll('input, button').forEach((x) => { if (x.tabIndex !== 0) x.tabIndex = 0; })).observe(bar, { attributes: true, attributeFilter: ['class'] });
  }

  function renderChips() {
    wrap.querySelectorAll('[data-bmenu]').forEach((b) => {
      const k = b.dataset.bmenu, s = summary(k);
      b.classList.toggle('is-active', !!s);
      b.querySelector('span').textContent = s ? `${MENUS[k].label}: ${s}` : MENUS[k].label;
      if (k === 'area' || k === 'dev') {
        let n = b.querySelector('.mchip__n'); if (!n) { n = document.createElement('b'); n.className = 'mchip__n'; b.appendChild(n); }
        const get = k === 'area' ? (p) => p.a || p.r : (p) => p.dv;
        const seen = new Set(); data.forEach((p) => { const v = get(p); if (v && !(k === 'area' && UAE_R.includes(v))) seen.add(v); });
        n.textContent = seen.size.toLocaleString(); n.hidden = !!s || !seen.size;
      }
    });
    $('[data-bf-reset]', wrap).hidden = !active();
    fit();
  }

  /* -------------------------------------------- the catalogue follows the filters */
  let mine = false;
  function apply() {
    renderChips();
    const R = S().results && S().results(); if (!R) return;
    if (active()) {
      mine = true; quietUntil = Date.now() + 1800; // the list changing height scrolls the page: keep the open menu
      Promise.resolve(R.show({ ids: new Set(data.filter((p) => test(p)).map((p) => String(p.id))), idsLabel: label(), idsVia: 'filters' }, false)).then(sortResults).then(toResults);
    }
    else if (mine) { mine = false; quietUntil = Date.now() + 1800; R.show({}, false); }
  }
  // The filtered projects start right under the pinned band (Home's results sit above the rows you may be reading).
  function toResults() {
    const body = $('#property-search [data-psearch-body]'); if (!body || body.hidden) return;
    const hd = $('.site-header'), off = (hd ? hd.offsetHeight : 64) + bar.offsetHeight + 8;
    const r = (($('#property-search .psection__head') || body).getBoundingClientRect());
    if (r.top >= off - 4 && r.top < innerHeight * .6) return;
    quietUntil = Date.now() + 1600;
    scrollTo({ top: Math.max(0, r.top + scrollY - off), behavior: 'smooth' });
  }
  // The Price menu's order (Min – max / Max – min) sorts the results list, through its own Sort box.
  function sortResults() {
    const sel = $('#property-search [data-psearch-sort]'); if (!sel) return;
    const want = F.sort === 'asc' ? 'price-asc' : F.sort === 'desc' ? 'price-desc' : (/^price-/.test(sel.value) && sel.dataset.bf ? '' : sel.value);
    sel.dataset.bf = F.sort ? '1' : '';
    if (sel.value !== want) { sel.value = want; sel.dispatchEvent(new Event('change')); }
  }
  function clearAll(silent) {
    F.sort = ''; F.pmin = 0; F.pmax = 0; F.all = false; ['reg', 'area', 'dev', 'pay', 'ho', 'type', 'beds'].forEach((k) => F[k].clear()); F.st = new Set(DEFAULT_ST);
    if (silent) { mine = false; renderChips(); } else apply();
  }
  // The results' "Filters: …" chip removed, or another search run: the band's menus start over.
  document.addEventListener('obelum:results', (e) => { const f = e.detail || {}; if (mine && f.idsVia !== 'filters') clearAll(true); });

  /* ------------------------------------------------------------- popover */
  let openKey = null, pn = null;
  // The band not pinned yet (photo header still on screen): bring it up under the site menu first, so the menu has room below.
  let quietUntil = 0;
  function pinFirst() {
    if (bar.classList.contains('is-pinned')) return false;
    const hd = $('.site-header'), top = hd ? hd.offsetHeight : 64, r = bar.getBoundingClientRect();
    if (r.top <= top + 1) return false;
    quietUntil = Date.now() + 700;
    scrollTo({ top: scrollY + r.top - top + 4, behavior: "instant" });
    return true;
  }
  function showPanel(key, btn) {
    openKey = key;
    if (!pn) {
      pn = document.createElement('div'); pn.className = 'mpanel btf__panel'; pn.hidden = true; document.body.appendChild(pn);
      pn.addEventListener('click', (e) => {
        if (e.target.closest('[data-close-panel]')) return hidePanel();
        const c = e.target.closest('[data-clear]'); if (!c) return;
        const k = c.dataset.clear;
        if (k === 'price') { F.pmin = 0; F.pmax = 0; F.sort = ''; } else if (k === 'st') F.st = new Set(DEFAULT_ST); else F[k].clear();
        if (!F.area.size && !F.dev.size) F.all = false;
        apply(); refreshPanel();
      });
    }
    pn.innerHTML = `<div class="mpanel__head"><strong>${esc(MENUS[key].label)}</strong></div>`;
    pn.appendChild(MENUS[key].panel());
    { const fc = pn.querySelector('.mpanel__foot [data-clear]'); if (fc) { const hc = fc.cloneNode(true); hc.className = 'mpanel__hclear'; pn.querySelector('.mpanel__head').appendChild(hc); } } // Clear: top right corner (30 Nov 2026)
    pn.hidden = false;
    wrap.querySelectorAll('[data-bmenu]').forEach((b) => b.setAttribute('aria-expanded', String(b === btn)));
    const r = btn.getBoundingClientRect();
    pn.style.top = `${r.bottom + 8}px`;
    pn.style.maxHeight = `${Math.max(260, Math.min(560, innerHeight - r.bottom - 24))}px`;
    pn.style.left = `${Math.max(8, Math.min(r.left, innerWidth - pn.offsetWidth - 8))}px`;
    const f = pn.querySelector('.mpanel__find'); if (f) f.focus({ preventScroll: true });
  }
  function refreshPanel() {
    if (!openKey || !pn) return;
    const old = pn.querySelector('.mpanel__body'), scroll = old && (old.querySelector('.mcheck') || old).scrollTop;
    const find = old && old.querySelector('.mpanel__find'), term = find && find.value;
    const fresh = MENUS[openKey].panel(); old.replaceWith(fresh);
    const f2 = fresh.querySelector('.mpanel__find'); if (f2 && term) { f2.value = term; f2.dispatchEvent(new Event('input')); }
    (fresh.querySelector('.mcheck') || fresh).scrollTop = scroll || 0;
  }
  function hidePanel() {
    openKey = null; if (pn) pn.hidden = true;
    wrap.querySelectorAll('[data-bmenu]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-bf-reset]')) { hidePanel(); return clearAll(false); }
    const b = e.target.closest('[data-bmenu]'); if (!b) return;
    e.stopPropagation();
    const go = () => { if (openKey === b.dataset.bmenu) return hidePanel(); const moved = pinFirst(); setTimeout(() => showPanel(b.dataset.bmenu, b), moved ? 380 : 0); };
    if (!data.length) return ready.then(go);
    go();
  });
  document.addEventListener('click', (e) => { const path = e.composedPath(); if (openKey && pn && !path.includes(pn) && !path.includes(wrap)) hidePanel(); }); // the path, not closest(): a click redraws the panel
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openKey) hidePanel(); });
  if (window.ObelumMenus) ObelumMenus.add({ isOpen: () => !!openKey, close: hidePanel, parts: () => [pn, wrap] });
  addEventListener('scroll', () => { if (openKey && Date.now() > quietUntil) hidePanel(); }, { passive: true });
  new MutationObserver(() => { if (!bar.classList.contains('is-pinned')) { hidePanel(); if (ai && ai.classList.contains('is-open') && ai.contains(document.activeElement)) document.activeElement.blur(); } }).observe(bar, { attributes: true, attributeFilter: ['class'] });

  // The menus sit close together (as on the map); the AI search takes the room left over.
  const fit = () => { // Projects: the AI search as long as the Emirate, Districts and Developers menus below it
    if (!TWO || !ai) return;
    const d = $('[data-bmenu="dev"]', wrap); if (!d) return;
    const w = d.getBoundingClientRect().right - wrap.getBoundingClientRect().left;
    if (w > 100) bar.style.setProperty('--aiw', Math.round(w) + 'px');
    // Saved | Share and currency | unit sit above Unit type and Bedrooms
    const t = $('[data-bmenu="type"]', wrap), bd = $('[data-bmenu="beds"]', wrap), inn = $('.btbar__in', bar);
    if (t && bd && inn) {
      const L = t.getBoundingClientRect().left - inn.getBoundingClientRect().left, W = bd.getBoundingClientRect().right - t.getBoundingClientRect().left;
      if (W > 100) { bar.style.setProperty('--btl', Math.round(L) + 'px'); bar.style.setProperty('--btw', Math.round(W) + 'px'); }
    }
  };
  addEventListener('resize', fit);
  if (window.ResizeObserver) new ResizeObserver(() => fit()).observe(bar);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

  /* ----------------------------------------------- handed to the map (buy-view.js) */
  window.ObelumBandFilters = {
    active,
    mapParams: () => {
      const p = new URLSearchParams();
      if (F.pmin) p.set('pmin', F.pmin); if (F.pmax) p.set('pmax', F.pmax);
      if (F.all) p.set('c', 'All');
      LIST_KEYS.forEach((k) => { if (k === 'st' ? !sameSet(F.st, DEFAULT_ST) : F[k].size) p.set(k, [...F[k]].join('|')); });
      return p;
    },
  };

  const loadJSON = (u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const ready = Promise.all([S().loadData ? S().loadData() : loadJSON('data/projects.json').then((d) => (window.ObelumUnpack ? window.ObelumUnpack(d) : d)), loadJSON('data/payments.json')]).then(([d, py]) => {
    data = (d && d.projects) || []; pay = py || {}; renderChips();
  });
  renderChips();
})();
