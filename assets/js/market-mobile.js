/* Market Data on phones (market-data.html, 18 Dec 2026). Phones only (900px and narrower); wide screens are unchanged.
   - One window at a time: opening Metrics, Show, Layers, the figure's meaning, Ranking, Market data or an area's
     details closes whichever was open, and the colour key strips step aside.
   - Every window: an X, a grab line to swipe it down, and the phone's Back button closes it.
   - Toolbar gets Ranking and Market data buttons; the colour key strip opens its footnote on a tap.
   Styles: assets/css/market-mobile.css. Runs after market-map.js and market.js. */
(() => {
  'use strict';
  const app = document.querySelector('.mdapp');
  const mm = app && app.querySelector('[data-mm-root]');
  if (!app || !mm) return;
  const mq = matchMedia('(max-width: 900px)');
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const bar = $('.mm-bar', mm), list = $('.mm-list', mm), panel = $('[data-mm-panel]', mm), drawer = $('.mdrawer', app), legend = $('[data-mm-legend]', mm);
  const drawerTab = () => $('.mdrawer__tab');   // market.js's own hide / show button (hidden on phones, still clickable)

  /* ------------------------------------------------------------ toolbar: Ranking and Market data */
  const btn = (label, svg, attrs) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'mm-mob-btn'; b.setAttribute('aria-label', label); b.title = label; b.setAttribute('aria-pressed', 'false');
    Object.entries(attrs || {}).forEach(([k, v]) => b.setAttribute(k, v));
    b.innerHTML = `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${svg}</svg>`;
    return b;
  };
  const rankBtn = btn('Ranking', '<path d="M7 5.5h9M7 10h9M7 14.5h6"/><path d="M3.6 5.5h.01M3.6 10h.01M3.6 14.5h.01" stroke-width="2.2"/>', { 'data-mm-list-toggle': '' });   // market-map.js opens the list
  const dataBtn = btn('Market data', '<path d="M3.5 16.5h13M5.5 16.5V10M9 16.5V5.5M12.5 16.5v-8M16 16.5V3.5"/>');
  if (bar) bar.append(rankBtn, dataBtn);
  dataBtn.addEventListener('click', () => { const t = drawerTab(); if (t) t.click(); });

  // On phones the Market data sheet slides up over the map instead of beside it, so the map stays where the visitor
  // left it (market-map.js otherwise flies back to the city view whenever the data menu opens or closes).
  addEventListener('obelum:mdrawer', (e) => { if (mq.matches) e.stopPropagation(); }, true);

  /* ------------------------------------------------------------ an X on every window */
  const X = (attr) => `<button type="button" class="mm-mob-x" ${attr} aria-label="Close">×</button>`;
  function addXs() {
    $$('[data-mm-pop]', mm).forEach((p) => { if (!p.querySelector('.mm-pop__x, .mm-mob-x')) p.insertAdjacentHTML('afterbegin', X('data-mm-pop-close')); });   // market-map.js closes it
    if (list && !list.querySelector('.mm-mob-x')) list.insertAdjacentHTML('afterbegin', X('data-mob-close="list"'));
  }
  addXs();
  const info = $('[data-mm-info]', mm);
  if (info) new MutationObserver(addXs).observe(info, { childList: true });   // the figure's meaning is rewritten on each change

  /* ------------------------------------------------------------ the windows */
  const openPop = () => $$('[data-mm-pop]', mm).find((p) => !p.hidden);
  const W = {
    pop: { is: () => !!openPop(), el: openPop,
      close: () => $$('[data-mm-dd]', mm).forEach((dd) => { const p = $('[data-mm-pop]', dd), b = $('[data-mm-dd-btn]', dd); if (p) p.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); }) },
    list: { is: () => mm.classList.contains('is-list'), el: () => list, close: () => { if (mm.classList.contains('is-list')) mm.classList.remove('is-list'); } },
    panel: { is: () => !!panel && panel.classList.contains('is-open'), el: () => panel,
      close: () => { const x = panel.querySelector('[data-mm-close]'); if (x) x.click(); else panel.classList.remove('is-open'); } },
    data: { is: () => app.classList.contains('is-data'), el: () => drawer,
      close: () => { const t = drawerTab(); if (t && app.classList.contains('is-data')) t.click(); } },
  };
  const KEYS = Object.keys(W);
  const openNow = () => KEYS.filter((k) => W[k].is());
  const closeAll = () => openNow().forEach((k) => W[k].close());

  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-mob-close]'); if (c && W[c.dataset.mobClose]) W[c.dataset.mobClose].close();
  });

  /* ------------------------------------------------------------ one at a time, and the Back button */
  let prev = openNow(), pushed = false, skipPop = false;
  function sync() {
    if (!mq.matches) { ['mm-mob-open', 'mm-mob-full'].forEach((c) => { if (app.classList.contains(c)) app.classList.remove(c); }); prev = openNow(); return; }
    let now = openNow();
    const fresh = now.filter((k) => !prev.includes(k));
    if (fresh.length && now.length > 1) {
      const keep = fresh[fresh.length - 1];
      const pop = keep === 'pop' && openPop(), pb = pop && $('[data-mm-dd-btn]', pop.closest('[data-mm-dd]'));
      now.filter((k) => k !== keep).forEach((k) => W[k].close());
      // closing the others goes through the page's own buttons, whose click also shuts any open menu: reopen it
      if (pop && pop.hidden) { pop.hidden = false; if (pb) pb.setAttribute('aria-expanded', 'true'); }
      now = openNow();
    }
    prev = now;
    const any = now.length > 0;
    if (panel && !W.panel.is() && panel.classList.contains('is-full')) panel.classList.remove('is-full');   // (only when set: a remove always counts as a change and would wake this observer again)
    app.classList.toggle('mm-mob-open', any);
    app.classList.toggle('mm-mob-full', !!panel && panel.classList.contains('is-full'));
    rankBtn.setAttribute('aria-pressed', String(W.list.is()));
    dataBtn.setAttribute('aria-pressed', String(W.data.is()));
    if (legend && any && legend.classList.contains('is-more')) legend.classList.remove('is-more');
    if (any && !pushed) { try { history.pushState({ mmSheet: 1 }, '', location.href); pushed = true; } catch (err) { /* */ } }
    else if (!any && pushed) { pushed = false; skipPop = true; history.back(); }
  }
  addEventListener('popstate', () => {
    if (skipPop) { skipPop = false; return; }
    if (pushed) { pushed = false; closeAll(); }
  });
  const mo = new MutationObserver(sync);
  mo.observe(mm, { attributes: true, attributeFilter: ['class'] });
  mo.observe(app, { attributes: true, attributeFilter: ['class'] });
  if (panel) mo.observe(panel, { attributes: true, attributeFilter: ['class'] });
  $$('.mm-top, .mm-tools', mm).forEach((el) => mo.observe(el, { attributes: true, attributeFilter: ['hidden'], subtree: true }));
  mq.addEventListener ? mq.addEventListener('change', sync) : mq.addListener(sync);

  // Phones open on the map: the market data waits behind its toolbar button
  if (mq.matches && W.data.is()) {
    W.data.close();
    try { const u = new URL(location.href); u.searchParams.delete('tab'); history.replaceState(history.state, '', u); } catch (err) { /* */ }
  }
  prev = openNow();
  sync();

  /* ------------------------------------------------------------ colour key strip: tap for the footnote */
  if (legend) {
    const about = () => { if (!legend.querySelector('.mm-mob-about') && legend.querySelector('i')) legend.insertAdjacentHTML('beforeend', '<button type="button" class="mm-mob-about">What this figure means</button>'); };
    about();
    new MutationObserver(about).observe(legend, { childList: true });   // market-map.js rewrites the key on each change
    legend.addEventListener('click', (e) => {
      if (!mq.matches) return;
      if (e.target.closest('.mm-mob-about')) {
        e.stopPropagation();   // so the page's click-outside rule doesn't shut the menu straight away
        const ib = $('.mm-bar > .mm-dd:nth-child(2) [data-mm-dd-btn]', mm); if (ib) ib.click();
        return;
      }
      legend.classList.toggle('is-more');
    });
  }

  /* ------------------------------------------------------------ swipe a window down by its grab line */
  let drag = null;
  const sheets = () => KEYS.filter((k) => W[k].is()).map((k) => [k, W[k].el()]).filter(([, el]) => el);
  document.addEventListener('touchstart', (e) => {
    if (!mq.matches || e.touches.length !== 1) return;
    const t = e.touches[0];
    for (const [k, el] of sheets()) {
      if (!el.contains(e.target)) continue;
      if (t.clientY - el.getBoundingClientRect().top > 48) return;                       // only from the top strip
      if (e.target.closest('button, a, input, select, label, textarea')) return;          // the X and other controls still tap
      drag = { k, el, y0: t.clientY, dy: 0 };
      el.style.transition = 'none';
      return;
    }
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!drag) return;
    drag.dy = e.touches[0].clientY - drag.y0;
    if (e.cancelable) e.preventDefault();
    drag.el.style.transform = drag.dy > 0 ? `translateY(${drag.dy}px)` : '';
  }, { passive: false });
  function endDrag() {
    if (!drag) return;
    const { k, el, dy } = drag; drag = null;
    el.style.transition = '';
    const full = k === 'panel' && panel.classList.contains('is-full');
    if (k === 'panel' && Math.abs(dy) < 6) { panel.classList.toggle('is-full'); el.style.transform = ''; sync(); return; }   // a tap on the line: bigger / smaller
    if (k === 'panel' && dy < -40) { panel.classList.add('is-full'); el.style.transform = ''; sync(); return; }
    if (dy > 70) {
      if (full) { panel.classList.remove('is-full'); el.style.transform = ''; sync(); return; }   // full: back to small first
      if (k === 'pop') {   // menus slide away, then close
        el.style.transition = 'transform .22s ease-in'; el.style.transform = 'translateY(100%)';
        setTimeout(() => { W.pop.close(); el.style.transform = ''; el.style.transition = ''; }, 220);
        return;
      }
      W[k].close(); el.style.transform = '';   // slides on down from where the finger let go
      return;
    }
    el.style.transform = '';   // not far enough: springs back
  }
  document.addEventListener('touchend', endDrag);
  document.addEventListener('touchcancel', endDrag);

  /* ------------------------------------------------------------ phones: "For the full experience, use Tablet or Desktop"
     Same note as the projects Map page (buy-view.js): shown each time the map page opens on a phone,
     closes with a tap anywhere (or the X), same frosted card and fade. Styles: market-mobile.css (.bt-tip). */
  const phone = matchMedia('(max-width: 47.99rem)');
  function phoneTip() {
    if (!phone.matches || document.querySelector('.bt-tip')) return;
    const tip = document.createElement('div'); tip.className = 'bt-tip'; tip.setAttribute('role', 'dialog'); tip.setAttribute('aria-label', 'Tip');
    tip.innerHTML = `<div class="bt-tip__card"><button type="button" class="bt-tip__x" aria-label="Close">×</button>
      <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 20h8M12 16v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
      <p>For the full experience, use<br><b>Tablet</b> or <b>Desktop</b>.</p></div>`;
    const close = (e) => { if (e) e.stopPropagation(); tip.classList.add('is-out'); setTimeout(() => tip.remove(), 250); };
    tip.addEventListener('click', close);
    document.body.appendChild(tip);
    requestAnimationFrame(() => tip.classList.add('is-in'));
  }
  phoneTip();
})();
