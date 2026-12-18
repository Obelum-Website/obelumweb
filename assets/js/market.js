/* Market Data page (3 Dec 2026): data/market.json (built by tools/build_market.py).
   Projects: searchable list; a row opens DLD registration and construction progress, prices by unit size
   and the full project card. Service charges: by community, each building below it. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = $('#mkt'); if (!root) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (n) => Math.round(n).toLocaleString('en-US');
  const aed = (n) => (n ? `AED ${num(n)}` : '—');
  const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M` : `${Math.round(n / 1e3)}K`);
  const med = (a) => { const v = a.filter((x) => x != null).sort((x, y) => x - y); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const bed = (b) => (b === 0 ? 'Studio' : b == null ? 'Unit' : `${b % 1 ? b : b} bed`);
  const month = (d) => new Date(d).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  const SALE = new Set(['On Sale', 'Start of Sales', 'Presale (EOI)', 'Announced']);
  let rows = [], shown = 60;
  const F = { q: '', r: '', ss: 'sale', sort: 'mix' };   // projects with construction progress first, in a random mix (7 Dec 2026)

  // ---- tabs
  const tabs = $$('.mkt__tab[data-tab]', root);
  const go = (t) => {
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t))); $$('[data-panel]', root).forEach((p) => { p.hidden = p.dataset.panel !== t; });
  };
  tabs.forEach((b) => b.addEventListener('click', () => { go(b.dataset.tab); drawer(true); }));
  $$('[data-mkt-go]').forEach((a) => a.addEventListener('click', () => { go(a.dataset.mktGo); drawer(true); }));

  // ---- side menu over the market map (17 Dec 2026): open shows the data with a quarter of the map beside it;
  // hidden, the whole map is free to use. market-data?tab=market-map (old links to the map tab) opens it hidden.
  const app = root.closest('.mdapp');
  function drawer(open) {
    if (!app) return;
    const was = app.classList.contains('is-data');
    app.classList.toggle('is-data', open);
    if (was !== open) document.dispatchEvent(new CustomEvent('obelum:mdrawer', { detail: { open } }));   // the map moves to fit (market-map.js)
    const sc = $('.mdrawer__scroll', root); if (sc) sc.inert = !open;
    // Menu hidden (18 Dec 2026): the Show menu tab moves into the map, on the same layer as the area ranking, so the
    // map's own menus (Metrics, Show, Layers) open over it; menu open: back on the menu's edge.
    { const tab = document.querySelector('.mdrawer__tab'), body = document.querySelector('.mdapp .mm-body'), dr = document.querySelector('.mdrawer');
      if (tab && body && dr) { if (open) { if (tab.parentElement !== dr) dr.appendChild(tab); tab.classList.remove('is-docked'); } else { body.appendChild(tab); tab.classList.add('is-docked'); } } }
    $$('.mdrawer__tab').forEach((b) => { b.setAttribute('aria-expanded', String(open)); b.setAttribute('aria-label', open ? 'Hide the menu' : 'Show the menu'); });
    $$('[data-mdrawer-label]').forEach((l) => { l.textContent = open ? 'Hide menu' : 'Show menu'; });
    try { const u = new URL(location.href); if (open) u.searchParams.delete('tab'); else u.searchParams.set('tab', 'market-map'); history.replaceState(history.state, '', u); } catch (e) { /* */ }
  }
  $$('[data-mdrawer-toggle]', root).forEach((b) => b.addEventListener('click', () => drawer(!app.classList.contains('is-data'))));
  if (new URLSearchParams(location.search).get('tab') === 'market-map' || location.hash === '#market-map') drawer(false);
  // Sticky title row of the DLD table sits right under the sticky tabs
  { const t = $('.mkt__tabs', root); if (t && app) { const set = () => root.style.setProperty('--tabsh', `${t.offsetHeight}px`); set(); addEventListener('resize', set); } }

  // ---- projects list
  function list() {
    const q = F.q.toLowerCase();
    // A typed search looks through every project, sold out too (7 Dec 2026).
    // Projects Status lists projects being built (18 Dec 2026): DLD construction progress from 5% to 99% only, in every
    // sort, and a sort by price, price/sqft or service charge leaves out projects that do not publish that figure.
    const need = { p1: (p) => p.p1, psf: (p) => p.psf, sc: (p) => p.sc }[F.sort];
    let v = rows.filter((p) => p.d && p.d.pct >= 5 && p.d.pct <= 99 && (!need || need(p)) && (!F.r || p.r === F.r) && (!F.ss || q || SALE.has(p.ss)) && (!q || `${p.n} ${p.a || ''} ${p.dv || ''} ${p.r}`.toLowerCase().includes(q)));
    const key = { new: (p) => -p.id, p1: (p) => p.p1 || 9e15, psf: (p) => p.psf || 9e15, pct: (p) => -(p.d ? p.d.pct : -1), mix: (p) => (p.d ? p._r : 1e9), sc: (p) => p.sc || 999 }[F.sort];
    v.sort((a, b) => key(a) - key(b) || b.id - a.id);
    $('[data-count]', root).textContent = `${num(v.length)} ${v.length === 1 ? 'project' : 'projects'} under construction · 5% to 99% built (DLD)`;
    const head = `<div class="mrow mrow--head" role="row"><span>Project</span><span>Status</span><span>Handover</span><span>Construction</span><span>Price from</span><span>AED / sq ft</span><span>Service charge</span></div>`;
    $('[data-list]', root).innerHTML = head + v.slice(0, shown).map((p) => `
      <div class="mrow" role="row" data-id="${p.id}">
        <button type="button" class="mrow__main" aria-expanded="false"><b>${esc(p.n)}</b><small>${esc([p.a || p.r, p.dv].filter(Boolean).join(' · '))}</small></button>
        <span data-l="Status">${esc(p.ss || '')}${p.st === 'ready' ? ' · Ready' : ''}</span>
        <span data-l="Handover">${esc(p.ho || p.y || '—')}</span>
        <span data-l="Construction">${p.d ? `<i class="mbar"><i style="width:${Math.min(100, p.d.pct)}%"></i></i>${p.d.pct}%` : (p.st === 'ready' ? 'Completed' : '—')}</span>
        <span data-l="Price from">${aed(p.p1)}</span>
        <span data-l="AED / sq ft">${p.psf ? num(p.psf) : '—'}</span>
        <span data-l="Service charge">${p.sc ? `${p.sc} AED/sq ft` : '—'}</span>
      </div>`).join('');
    const more = $('[data-more]', root); more.hidden = v.length <= shown;
  }
  function detail(row, p) {
    const open = row.nextElementSibling && row.nextElementSibling.classList.contains('mdet');
    $$('.mdet', root).forEach((d) => d.remove()); $$('.mrow__main[aria-expanded="true"]', root).forEach((b) => b.setAttribute('aria-expanded', 'false'));
    if (open) return;
    const g = p.d, u = (p.u || []).slice().sort((a, b) => (a[0] ?? 99) - (b[0] ?? 99));
    const lo = Math.min(...u.map((x) => x[3])), hi = Math.max(...u.map((x) => x[4] || x[3]));
    const span = (x) => { const a = (x - lo) / ((hi - lo) || 1) * 100; return Math.max(0, Math.min(100, a)); };
    const det = document.createElement('div'); det.className = 'mdet';
    det.innerHTML = `
      <div class="mdet__grid">
        <section class="mdet__card">
          <h3>Construction progress</h3>
          ${g ? `<div class="mdet__pct"><b>${g.pct}%</b><span>${g.asof ? `as of ${month(g.asof)}` : `${esc(g.by || 'DLD')} registry`}</span></div><i class="mbar mbar--big"><i style="width:${Math.min(100, g.pct)}%"></i></i>
          <dl class="mdet__dl">
            <div><dt>${esc(g.by || 'DLD')} project no.</dt><dd>${esc(g.no)}</dd></div><div><dt>Total units</dt><dd>${g.units ? num(g.units) : '—'}</dd></div>
            <div><dt>Registered</dt><dd>${g.reg ? month(g.reg) : '—'}</dd></div><div><dt>Expected completion</dt><dd>${g.exp ? month(g.exp) : '—'}</dd></div>
            <div><dt>Escrow bank</dt><dd>${esc(g.escrow || '—')}</dd></div><div><dt>Developer (legal)</dt><dd>${esc(g.dev || p.dv || '—')}</dd></div>
          </dl>` : `<p class="mdet__empty">${p.st === 'ready' ? 'Completed project.' : 'Registry construction progress for this project is being added.'}</p>
          <dl class="mdet__dl"><div><dt>Developer</dt><dd>${esc(p.dv || '—')}</dd></div><div><dt>Handover</dt><dd>${esc(p.ho || p.y || '—')}</dd></div></dl>`}
          ${p.plan ? `<p class="mdet__plan"><span>Payment plan</span>${esc(p.plan)}</p>` : ''}
        </section>
        <section class="mdet__card">
          <h3>Price ranges by unit size</h3>
          ${u.length ? `<ul class="mrange">${u.map((x) => `
            <li><span class="mrange__t">${bed(x[0])}<small>${x[1] ? `${num(x[1])}${x[2] && x[2] !== x[1] ? `–${num(x[2])}` : ''} sq ft` : ''}</small></span>
              <span class="mrange__bar"><i style="left:${span(x[3])}%;width:${Math.max(2, span(x[4] || x[3]) - span(x[3]))}%"></i></span>
              <span class="mrange__v">${short(x[3])}${x[4] && x[4] !== x[3] ? `–${short(x[4])}` : ''}${x[1] ? `<small>${num(x[3] / x[1])} / sq ft</small>` : ''}</span></li>`).join('')}</ul>
            <p class="mdet__src">Available units from the developer's current price list${u.some((x) => x[5]) ? ` · ${num(u.reduce((s, x) => s + (x[5] || 0), 0))} units listed` : ''}.</p>` : '<p class="mdet__empty">No unit prices published right now.</p>'}
          <button type="button" class="pbtn pbtn--solid mdet__open" data-open="${p.id}">Full project details</button>
        </section>
      </div>`;
    row.after(det); $('.mrow__main', row).setAttribute('aria-expanded', 'true');
  }
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('.mrow__main'); if (b) { const row = b.closest('.mrow'); detail(row, rows.find((p) => p.id === +row.dataset.id)); return; }
    const o = e.target.closest('[data-open]');
    if (o && window.ObelumSearch) { const all = await window.ObelumSearch.loadData(); const p = (all.projects || all).find((x) => x.id === +o.dataset.open); if (p) window.ObelumSearch.openModal(p); }
  });
  $('[data-q]', root).addEventListener('input', (e) => { F.q = e.target.value.trim(); shown = 60; list(); });
  $$('[data-f]', root).forEach((s) => s.addEventListener('change', () => { F[s.dataset.f] = s.value; shown = 60; list(); }));
  $('[data-more]', root).addEventListener('click', () => { shown += 60; list(); });

  // ---- service charges by community
  function charges() {
    const q = ($('[data-cq]', root).value || '').trim().toLowerCase(), r = $('[data-cf="r"]', root).value;
    const groups = new Map();
    rows.filter((p) => p.sc && (!r || p.r === r)).forEach((p) => { const k = `${p.a || `${p.r} — district not given`}|${p.r}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); });
    let g = [...groups.entries()].map(([k, ps]) => ({ k, a: k.split('|')[0], r: k.split('|')[1], ps: ps.sort((x, y) => x.sc - y.sc), m: ps.reduce((t, p) => t + p.sc, 0) / ps.length }));   // average (7 Dec 2026)
    if (q) g = g.map((x) => (x.a.toLowerCase().includes(q) ? x : { ...x, ps: x.ps.filter((p) => p.n.toLowerCase().includes(q)) })).filter((x) => x.ps.length);
    g.sort((a, b) => b.ps.length - a.ps.length || a.a.localeCompare(b.a));
    // Cards (18 Dec 2026): the district, its average charge right beside the name, and a bar from the cheapest to the
    // dearest building (0-40 AED/sq ft scale) with the average marked; a card opens into its buildings.
    const fx = (v) => v.toFixed(1).replace(/\.0$/, ''), at = (v) => Math.max(0, Math.min(100, (v / 40) * 100));
    $('[data-comms]', root).innerHTML = g.length ? g.map((x) => { const lo = x.ps[0].sc, hi = x.ps[x.ps.length - 1].sc; return `
      <details class="mcomm"${q ? ' open' : ''}>
        <summary>
          <span class="mcomm__h"><b>${esc(x.a)}</b><small>${esc(x.r.replace('Ras al-Khaimah', 'Ras Al Khaimah'))} · ${x.ps.length} ${x.ps.length === 1 ? 'building' : 'buildings'}</small></span>
          <span class="mcomm__m"><b>${fx(x.m)}</b><small>AED/sq ft · avg</small></span>
          <span class="mcomm__r" aria-label="From ${fx(lo)} to ${fx(hi)} AED per sq ft"><i style="left:${at(lo)}%;width:${Math.max(1.5, at(hi) - at(lo))}%"></i><em style="left:${at(x.m)}%"></em></span>
          <span class="mcomm__lh"><small>${fx(lo)}</small><small>${fx(hi)} AED</small></span>
          <i class="mcomm__plus" aria-hidden="true"></i>
        </summary>
        <ul>${x.ps.map((p) => `<li><span>${esc(p.n)}<small>${esc(p.dv || '')}${p.ss === 'Out of Stock' ? ' · sold out' : ''}</small></span><b>${fx(p.sc)}<small> AED/sq ft</small></b></li>`).join('')}</ul>
      </details>`; }).join('') : '<p class="mdet__empty">No building matches.</p>';
  }
  $('[data-cq]', root).addEventListener('input', charges); $('[data-cf="r"]', root).addEventListener('change', charges);

  // ---- menus like the Map page (18 Dec 2026): each select becomes a button that opens a frosted list with a gold
  // tick bar on the chosen row; the select stays underneath and still drives the filters
  function dropdowns() {
    $$('.mkt__bar select', root).forEach((sel) => {
      if (sel.dataset.dd) return; sel.dataset.dd = '1';
      const wrap = document.createElement('div'); wrap.className = 'mdd';
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'mdd__btn'; btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
      const pop = document.createElement('div'); pop.className = 'mdd__pop'; pop.hidden = true; pop.setAttribute('role', 'listbox');
      sel.before(wrap); wrap.append(btn, pop, sel); sel.classList.add('mdd__native'); sel.tabIndex = -1;
      const label = () => { const o = sel.options[sel.selectedIndex]; btn.innerHTML = `<small>${esc(sel.getAttribute('aria-label') || '')}</small><span>${esc(o ? o.text : '')}</span><svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true"><path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`; };
      const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
      btn.addEventListener('click', (e) => {
        e.stopPropagation(); const open = pop.hidden;
        $$('.mdd__pop', root).forEach((p) => { p.hidden = true; }); $$('.mdd__btn', root).forEach((b) => b.setAttribute('aria-expanded', 'false'));
        if (!open) return;
        pop.innerHTML = `<p class="mdd__title">${esc(sel.getAttribute('aria-label') || '')}</p>` + [...sel.options].map((o, i) => `<button type="button" role="option" data-i="${i}" aria-selected="${i === sel.selectedIndex}">${esc(o.text)}</button>`).join('');
        pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
      });
      pop.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; e.stopPropagation(); sel.selectedIndex = +b.dataset.i; sel.dispatchEvent(new Event('change', { bubbles: true })); label(); close(); });
      sel.addEventListener('change', label);
      new MutationObserver(label).observe(sel, { childList: true }); label();
    });
  }
  document.addEventListener('click', () => { $$('.mdd__pop', root).forEach((p) => { p.hidden = true; }); $$('.mdd__btn', root).forEach((b) => b.setAttribute('aria-expanded', 'false')); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $$('.mdd__pop', root).forEach((p) => { p.hidden = true; }); });
  dropdowns();

  // ---- data
  fetch('data/market.json', { cache: 'no-cache' }).then((r) => r.json()).then((d) => {
    rows = d.projects;
    // Random mix across the emirates (7 Dec 2026): each emirate's projects with progress are shuffled, then
    // dealt in turn (Dubai, Abu Dhabi, Dubai, ...), so every emirate shows near the top, new order each visit.
    { const by = {}; rows.filter((p) => p.d).forEach((p) => (by[p.r] = by[p.r] || []).push(p));
      Object.values(by).forEach((list) => { list.sort(() => Math.random() - 0.5); list.forEach((p, i) => { p._r = i * 2 + Math.random(); }); }); }
    const ems = ['Dubai', 'Abu Dhabi', 'Ras al-Khaimah'];   // the emirate menus list only these three (7 Dec 2026)
    $$('[data-f="r"], [data-cf="r"]', root).forEach((s) => ems.forEach((e) => s.add(new Option(e.replace('Ras al-Khaimah', 'Ras Al Khaimah').replace('Umm al-Quwain', 'Umm Al Quwain'), e))));
    const dub = rows.filter((p) => p.r === 'Dubai');
    const set = (k, v) => { const e = $(`[data-stat="${k}"]`); if (e) e.textContent = v; };
    set('projects', num(rows.length)); set('onsale', num(rows.filter((p) => SALE.has(p.ss)).length));
    const psf = med(dub.filter((p) => p.st === 'offplan' && SALE.has(p.ss)).map((p) => p.psf)); set('psf', psf ? num(psf) : '—');
    const sc = med(dub.map((p) => p.sc)); set('sc', sc != null ? String(sc) : '—');
    list(); charges();
  });
})();
