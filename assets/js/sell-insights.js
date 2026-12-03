/* Sell page (3 Dec 2026): "Tell me about my property".
   A small window: Project (any project we list), Property number, Agent or Investor.
   It shows what we hold for that project — developer, district, status, handover, price from, service charge,
   payment plan, DLD registration and construction progress — and "Send to Agent" opens WhatsApp to Obelum
   with the details written in. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const btn = $('[data-insights-open]'); if (!btn) return;
  const WA = '971586033881';
  const dlg = document.createElement('dialog');
  dlg.className = 'insights';
  dlg.setAttribute('aria-labelledby', 'insights-h');
  dlg.innerHTML = `
    <form method="dialog" class="insights__box" novalidate>
      <header class="insights__head">
        <h2 class="insights__title" id="insights-h">Your Property <span class="italic">Insights</span></h2>
        <button class="insights__x" type="submit" value="close" aria-label="Close">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>
      </header>
      <div class="insights__body">
        <div class="insights__row">
          <label class="insights__field insights__field--wide">
            <span>Project</span>
            <input type="text" name="project" list="insights-projects" placeholder="e.g. The Pad, Business Bay" autocomplete="off" required>
            <datalist id="insights-projects"></datalist>
          </label>
          <label class="insights__field">
            <span>Property number</span>
            <input type="text" name="unit" placeholder="e.g. 1506" inputmode="text" autocomplete="off">
          </label>
        </div>
        <div class="insights__who" role="radiogroup" aria-label="I am">
          <label><input type="radio" name="who" value="Agent"><span>Agent</span></label>
          <label><input type="radio" name="who" value="Investor" checked><span>Investor</span></label>
        </div>
        <div class="insights__card" data-insights-card hidden></div>
        <button class="btn btn--gold insights__send" type="button" data-insights-send>
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 17l1.2-3.4A7 7 0 1 1 7 16.3z"/><path d="M7.3 7.6c.5 2.4 2.7 4.6 5.1 5.1l1-1.3 1.6.8-.4 1.4c-2.9.6-6.9-3.4-6.3-6.3l1.4-.4.8 1.6z" fill="currentColor" stroke="none"/></svg>
          Send to Agent
        </button>
      </div>
    </form>`;
  document.body.appendChild(dlg);
  const form = $('form', dlg), inp = form.project, card = $('[data-insights-card]', dlg);
  let data = null, byName = new Map(), dld = {}, cards = {};
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const aed = (n) => n ? `AED ${Math.round(n).toLocaleString('en-US')}` : '';
  async function load() {
    if (data) return;
    const [p, c, d] = await Promise.all([
      fetch('data/projects.json', { cache: 'no-cache' }).then((r) => r.json()),
      fetch('data/cards.json').then((r) => r.json()).catch(() => ({})),
      fetch('data/dld.json').then((r) => r.json()).catch(() => ({})),
    ]);
    const all = (window.ObelumUnpack ? window.ObelumUnpack(p) : p).projects || [];
    data = all.filter((x) => (x.c || 'United Arab Emirates') === 'United Arab Emirates' || x.r);
    cards = c; dld = d;
    const dl = $('#insights-projects', dlg), seen = new Set();
    data.slice().sort((a, b) => a.n.localeCompare(b.n)).forEach((x) => {
      const label = `${x.n}, ${x.a || x.r || ''}`.replace(/, $/, '');
      if (seen.has(label)) return; seen.add(label);
      byName.set(label.toLowerCase(), x); if (!byName.has(x.n.toLowerCase())) byName.set(x.n.toLowerCase(), x);
      const o = document.createElement('option'); o.value = label; dl.appendChild(o);
    });
  }
  async function show() {
    const x = byName.get(inp.value.trim().toLowerCase());
    if (!x) { card.hidden = true; card.innerHTML = ''; return; }
    let det = {}; try { det = await fetch(`data/p/${x.id}.json`).then((r) => r.json()); } catch (e) { /* no details */ }
    const c = cards[x.id] || [], g = dld[x.id];
    const rows = [
      ['Developer', x.dv], ['District', [x.a, x.r].filter(Boolean).join(', ')],
      ['Status', [x.ss, x.st === 'ready' ? 'Ready' : 'Off-plan'].filter(Boolean).join(' · ')],
      ['Handover', c[0] || det.handover], ['Price from', aed(x.p1)],
      ['Service charge', det.service_charge && String(det.service_charge).replace(/\s+/g, ' ')],
      ['Payment plan', c[1]],
      ['DLD project no.', g && g.no], ['Construction', g && g.pct != null ? `${g.pct}% (as of ${new Date(g.asof).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })})` : ''],
      ['Escrow bank', g && g.escrow], ['Total units', g && g.units],
    ].filter((r) => r[1]);
    const units = (det.units || []).filter((u) => u.p1).map((u) => `<li><b>${u.beds === 0 ? 'Studio' : `${u.beds} bed`}</b><span>${u.s1 ? `${Math.round(u.s1).toLocaleString('en-US')}${u.s2 && u.s2 !== u.s1 ? `–${Math.round(u.s2).toLocaleString('en-US')}` : ''} sq ft` : ''}</span><em>${aed(u.p1)}</em></li>`).join('');
    card.innerHTML = `<h3>${esc(x.n)}</h3><dl>${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`
      + (units ? `<p class="insights__sub">Available now, from</p><ul class="insights__units">${units}</ul>` : '')
      + `<p class="insights__note">Send it to us for your unit's own report: recorded sales in your building, current rents, yield and a valuation.</p>`;
    card.hidden = false;
  }
  inp.addEventListener('change', show); inp.addEventListener('input', () => { if (byName.has(inp.value.trim().toLowerCase())) show(); });
  $('[data-insights-send]', dlg).addEventListener('click', () => {
    if (!inp.value.trim()) { inp.focus(); inp.setAttribute('aria-invalid', 'true'); return; }
    inp.removeAttribute('aria-invalid');
    const who = form.who.value, unit = form.unit.value.trim();
    const msg = `Hi Obelum, I'm ${who === 'Agent' ? 'an agent' : 'an investor'}. Please send me the insights for ${inp.value.trim()}${unit ? `, unit ${unit}` : ''}.`;
    window.open(`https://wa.me/${WA}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // a click on the dimmed backdrop closes it
  btn.addEventListener('click', async () => { dlg.showModal(); try { await load(); } catch (e) { /* offline */ } inp.focus(); });
})();
