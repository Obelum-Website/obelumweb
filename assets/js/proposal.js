/* Obelum — client property selections (12 Dec 2026; no code since 14 Dec 2026).
   proposal/<name>         the client's page, e.g. obelum.ae/proposal/jorgeperez (.htaccess shows proposal.html)
   proposal?n=<name>       the same where addresses can't be rewritten (the GitHub Pages preview)
   proposal?p=<link>       older links, still working
   login?proposal=<link>   very old links: forwarded to the page (clients no longer sign in)
   proposal?i=<property>   one property shared publicly (no personal details; never pocket listings).
   Data comes from the Brkeroo CRM (auth/proposal-public.php). Bulk deals show their units (never unit numbers). */
(() => {
  'use strict';
  const H = location.hostname;
  const API = (H === 'obelum.ae' || H === 'www.obelum.ae') ? 'https://crm.obelum.ae' : (H === 'localhost' || H === '127.0.0.1') ? (window.PP_API || 'http://127.0.0.1:8797') : 'https://preview-crm.obelum.ae';
  const OFFICE_WA = '971586033881';
  const qs = new URLSearchParams(location.search);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const call = async (body) => { const r = await fetch(API + '/auth/proposal-public.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || 'Something went wrong. Please try again.'); e.status = r.status; throw e; } return j; };
  const aed = (n) => n ? 'AED ' + Number(n).toLocaleString('en-US') : '';

  /* ---------------- login page: an old client link → straight to the page ---------------- */
  if (document.querySelector('[data-login]') && qs.get('proposal')) { location.replace('proposal?p=' + encodeURIComponent(qs.get('proposal'))); return; }

  /* ---------------- the proposal page ---------------- */
  const root = document.querySelector('[data-proposal]');
  if (!root) return;
  const stateEl = root.querySelector('[data-pp-state]'), body = root.querySelector('[data-pp-body]');
  const pathName = (location.pathname.match(/\/proposal\/([a-z0-9]{2,40})\/?$/i) || [])[1] || '';
  const name = (qs.get('n') || pathName).toLowerCase(), one = qs.get('i') || '';
  let p = qs.get('p') || '';
  const ROOT = location.pathname.replace(/proposal(\.html)?(\/[^/]*)?\/?$/, '');   // the site root, also from /proposal/<name>
  const state = (html) => { stateEl.hidden = false; stateEl.innerHTML = html; body.hidden = true; };
  const track = (ev, item, msg) => { if (!p) return; call({ a: 'track', p, ev, item, msg }).catch(() => { }); };
  const img = (u) => /^https?:/.test(u) ? u : API + '/' + u;
  const waNum = (agent) => (agent && agent.phone ? agent.phone : OFFICE_WA).replace(/\D/g, '');

  const facts = (it) => (it.kind === 'project'
    ? [it.price || (it.from ? 'From ' + aed(it.from) : ''), it.handover && 'Handover ' + it.handover, it.plan && 'Payment plan ' + it.plan, it.status === 'ready' ? 'Ready' : it.status ? 'Off-plan' : '', it.sale]
    : [it.price ? ((it.units || []).length ? 'From ' : '') + (String(it.price).match(/^\d+$/) ? aed(it.price) : it.price) + (it.purpose === 'Rent' ? ' / year' : '') : 'Price on request',
       (it.units || []).length ? it.units.length + ' units' : '', it.beds && (/^\d+$/.test(it.beds) ? it.beds + ' bed' : it.beds === 'Studio' ? 'Studio' : it.beds + ' bed'), it.baths && (it.baths + ' bath'),
       it.size && ((it.units || []).length ? 'From ' : '') + Number(it.size).toLocaleString('en-US') + ' sq ft', it.floor && 'Floor ' + it.floor, it.levels, it.view, it.furnish,
       it.handover && (it.handover === 'Ready' ? 'Ready' : 'Handover ' + it.handover), it.cheques && it.cheques + ' cheques', it.tenanted && 'Tenanted', it.purpose === 'Rent' ? 'For rent' : 'For sale'])
    .filter(Boolean);
  // a bulk deal: its units (floor, bedrooms, type, size, price)
  const unitsTable = (it) => !(it.units || []).length ? '' : `<details class="pp-units" ${it.units.length <= 8 ? 'open' : ''}><summary>${it.units.length} units available</summary>
      <div class="pp-ut"><table><thead><tr><th>Floor</th><th>Bedrooms</th>${it.units.some(u => u.type) ? '<th>Type</th>' : ''}<th>Size (sq ft)</th>${it.units.some(u => u.view) ? '<th>View</th>' : ''}${it.units.some(u => u.handover) ? '<th>Handover</th>' : ''}<th>Price</th></tr></thead>
      <tbody>${it.units.map(u => `<tr><td>${esc(u.floor)}</td><td>${esc(/^\d+$/.test(u.beds) ? u.beds + ' BR' : u.beds)}</td>${it.units.some(x => x.type) ? `<td>${esc(u.type)}</td>` : ''}<td>${u.size ? Number(u.size).toLocaleString('en-US') : ''}</td>${it.units.some(x => x.view) ? `<td>${esc(u.view)}</td>` : ''}${it.units.some(x => x.handover) ? `<td>${esc(u.handover)}</td>` : ''}<td>${u.price ? aed(u.price) : ''}</td></tr>`).join('')}</tbody></table></div></details>`;
  const card = (it, pub) => `<article class="pp-card" data-item="${esc(it.share)}">
      <div class="pp-ph">${(it.photos || []).length ? it.photos.map((u, i) => `<img src="${esc(img(u))}" alt="${esc(it.title)} photo ${i + 1}" loading="lazy" referrerpolicy="no-referrer">`).join('') : '<div class="pp-noph">Photos on request</div>'}</div>
      <div class="pp-in">
        <p class="pp-kicker">${esc(it.kind === 'project' ? [it.developer, it.area].filter(Boolean).join(' · ') : [it.type, it.building, it.area].filter(Boolean).join(' · '))}</p>
        <h2 class="pp-t">${esc(it.title)}${it.unit ? ` <span class="pp-unit">${esc(it.unit)}</span>` : ''}</h2>
        <ul class="pp-facts">${facts(it).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
        ${!pub && it.note ? `<p class="pp-why"><b>Why it fits:</b> ${esc(it.note)}</p>` : ''}
        ${unitsTable(it)}
        ${it.desc ? `<details class="pp-desc"><summary>About this ${it.kind === 'project' ? 'project' : 'property'}</summary><p>${esc(it.desc).replace(/\n+/g, '</p><p>')}</p></details>` : ''}
        ${it.permit ? `<p class="pp-permit">Permit ${esc(it.permit)}</p>` : ''}
        <div class="pp-act">
          ${pub ? '' : `<button class="btn btn--gold" data-do="interested">I'm interested</button><button class="btn btn--ghost" data-do="viewing">Book a viewing</button><button class="btn btn--ghost" data-do="question">Ask a question</button>`}
          <a class="btn btn--ghost" data-do="whatsapp" target="_blank" rel="noopener" href="https://wa.me/${waNum(window.__ppAgent)}?text=${encodeURIComponent('Hi, about ' + it.title + (it.unit ? ' (' + it.unit + ')' : '') + ': ')}">WhatsApp</a>
          ${it.lat ? `<a class="btn btn--ghost" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${it.lat},${it.lng}">Map</a>` : ''}
          ${!it.pocket ? '<button class="btn btn--ghost" data-do="share_item">Share</button>' : ''}
        </div>
      </div></article>`;
  const share = async (url, title, text) => {
    if (navigator.share) { try { await navigator.share({ title, text, url }); return true; } catch (e) { return false; } }
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { prompt('Copy this link', url); } return true;
  };
  const toast = (t) => { const d = document.createElement('div'); d.className = 'pp-toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); };
  const ask = (title, ph) => new Promise((done) => {
    const d = document.createElement('div'); d.className = 'pp-dlg';
    d.innerHTML = `<form><h3>${esc(title)}</h3><textarea rows="4" placeholder="${esc(ph)}"></textarea><div class="pp-dlg-b"><button type="button" class="btn btn--ghost" data-x>Cancel</button><button class="btn btn--gold">Send</button></div></form>`;
    document.body.appendChild(d); d.querySelector('textarea').focus();
    d.querySelector('[data-x]').onclick = () => { d.remove(); done(null); };
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); const v = d.querySelector('textarea').value.trim(); d.remove(); done(v); };
  });
  const wire = (items, pub) => {
    body.querySelectorAll('.pp-card').forEach(c => {
      const it = items.find(x => x.share === c.dataset.item);
      c.querySelectorAll('[data-do]').forEach(b => b.addEventListener('click', async (e) => {
        const d = b.dataset.do;
        if (d === 'whatsapp') return track('whatsapp', it.share);
        e.preventDefault();
        if (d === 'share_item') { const url = location.origin + ROOT + 'proposal?i=' + it.share; if (await share(url, it.title, it.title + ' · Obelum Properties')) track('share_item', it.share); return; }
        let msg = '';
        if (d === 'viewing') { msg = await ask('Book a viewing', 'Which days and times suit you?'); if (msg === null) return; }
        if (d === 'question') { msg = await ask('Ask a question', 'Your question for your advisor'); if (!msg) return; }
        track(d, it.share, msg); b.disabled = true; b.textContent = d === 'interested' ? 'Sent ✓ Your advisor will call you' : 'Sent ✓';
      }));
    });
    if (!pub && 'IntersectionObserver' in window) { const seen = new Set(); const io = new IntersectionObserver((es) => es.forEach(en => { const k = en.target.dataset.item;
      if (en.isIntersecting && !seen.has(k)) { seen.add(k); setTimeout(() => { if (en.target.getBoundingClientRect().top < innerHeight) track('open_item', k); }, 2500); } }), { threshold: .6 });
      body.querySelectorAll('.pp-card').forEach(c => io.observe(c)); }
  };
  const agentBox = (a) => `<div class="pp-agent"><div class="pp-av">${esc((a.name || 'O')[0])}</div><div><b>${esc(a.name)}</b><span>Your Obelum advisor</span></div>
      <a class="btn btn--gold" target="_blank" rel="noopener" href="https://wa.me/${waNum(a)}" data-wa>WhatsApp</a>${a.email ? `<a class="btn btn--ghost" href="mailto:${esc(a.email)}">Email</a>` : ''}</div>`;

  (async () => {
    if (one) {   // a single property shared publicly
      try { const j = await call({ a: 'item', share: one }); window.__ppAgent = j.agent;
        stateEl.hidden = true; body.hidden = false;
        body.innerHTML = `<header class="pp-head"><p class="eyebrow">Shared by Obelum Properties</p><h1 class="pp-h1">${esc(j.item.title)}</h1></header>${card(j.item, true)}${agentBox(j.agent)}`;
        wire([j.item], true);
      } catch (e) { state(`<h1 class="pp-h1">Not available</h1><p>${esc(e.message)}</p><a class="btn btn--gold" href="${ROOT}projects">See our projects</a>`); }
      return;
    }
    if (!p && !name) return state(`<h1 class="pp-h1">Your property selection</h1><p>Open the link your advisor sent you.</p><a class="btn btn--gold" href="${ROOT}projects">See our projects</a>`);
    let j;
    try { j = await call(name ? { a: 'open', n: name } : { a: 'open', p }); }
    catch (e) { return state(`<h1 class="pp-h1">Not available</h1><p>${esc(e.message)}</p><a class="btn btn--gold" href="${ROOT}projects">See our projects</a>`); }
    p = j.p; window.__ppAgent = j.agent;
    stateEl.hidden = true; body.hidden = false;
    body.innerHTML = `<header class="pp-head"><p class="eyebrow">Selected for you</p><h1 class="pp-h1">Hi ${esc(j.first)}, here are ${j.items.length} propert${j.items.length === 1 ? 'y' : 'ies'} for you</h1>
        ${j.note ? `<p class="pp-note">${esc(j.note).replace(/\n/g, '<br>')}</p>` : ''}
        <div class="pp-tools"><button class="btn btn--ghost" data-share-all>Share this selection</button><button class="btn btn--ghost" data-pdf>Save as PDF</button></div></header>
      ${agentBox(j.agent)}
      <div class="pp-list">${j.items.map(it => card(it, false)).join('')}</div>
      <p class="pp-foot">Prices and availability can change; your advisor confirms them before any booking. This page was prepared for you · valid until ${esc(j.expires)}.</p>`;
    wire(j.items, false);
    body.querySelector('[data-wa]').addEventListener('click', () => track('whatsapp', ''));
    body.querySelector('[data-pdf]').onclick = () => { track('pdf', ''); window.print(); };
    body.querySelector('[data-share-all]').onclick = async () => { const url = location.href.split('#')[0];
      if (await share(url, 'Property selection', 'My property selection from Obelum Properties')) track('share', ''); };
  })();
})();
