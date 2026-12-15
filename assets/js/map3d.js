/* DIMeX map: 3D view (15 Dec 2026).
 *
 * The cube button on the map (top left, after Layers) switches to a tilted 3D view with the buildings
 * standing up, like Reelly's map. Tap it again to go back to the flat map.
 *
 * The flat map is Leaflet (2D only). The 3D view is MapLibre GL (assets/vendor/maplibre, loaded only
 * when the cube is first tapped) drawn on top of it, at the same place, zoom and turn. The buildings
 * and their heights come from OpenFreeMap (free, no key: tiles.openfreemap.org, OpenStreetMap data).
 * "Satellite" in Layers shows the Esri photo under the buildings; "Map" shows a light street map.
 * The pins are the same project pins, grouped with their counts; the filters and the list keep working.
 *
 * Tilt: right-drag up / down (or Ctrl + drag) on a computer; right-drag left / right turns it, the map following the mouse, two fingers up / down on a phone. Turn: the compass
 * buttons bottom right, or Shift + drag / two fingers twisting.
 *
 * Sun slider (bottom middle): time of today, buildings lit and their shadows cast for that time (SunCalc).
 * Places (top right): nearby metro, tram, malls, schools, universities, hospitals, beaches, parks,
 * landmarks and ferries (data/places.json, from OpenStreetMap).
 *
 * Called by assets/js/map.js: window.ObelumMap3D.enter(ctx), .exit(), .update(list), .setBase(base).
 */
(() => {
  const BASE = ((document.currentScript && document.currentScript.src) || location.href).replace(/assets\/js\/map3d\.js.*$/, '');
  const ML_JS = BASE + 'assets/vendor/maplibre/maplibre-gl.js?v=5.24.2';
  const ML_CSS = BASE + 'assets/vendor/maplibre/maplibre-gl.css?v=5.24.2';
  const SUN_JS = BASE + 'assets/vendor/suncalc/suncalc.js?v=1.9.0';
  const PLACES_URL = BASE + 'data/places.json?v=1';
  const OFM = 'https://tiles.openfreemap.org';
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
  const PITCH = 60;
  const DOWNTOWN = [55.2744, 25.1972]; // Burj Khalifa: where the 3D view opens from the whole-city view

  let ctx = null, gl = null, box = null, base = '', active = false, list = [], loading = null;
  let pinEls = new Map(), tip = null, tipId = 0, ro = null, syncing = false, turning = false;

  function load() {
    if (window.maplibregl) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((res, rej) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = ML_CSS; document.head.appendChild(l);
      let left = 2; const done = () => { if (--left === 0) res(); };
      [ML_JS, SUN_JS].forEach((u) => {
        const s = document.createElement('script'); s.src = u; s.onload = done;
        s.onerror = () => { loading = null; rej(new Error('3D map could not load')); };
        document.head.appendChild(s);
      });
    });
    return loading;
  }

  // Buildings: light stone, the same on both bases; taller ones a touch lighter so the skyline reads.
  const BUILD_PAINT = {
    'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 0], 0, '#D7D0C7', 60, '#E6E1DA', 200, '#F7F5F1'],
    'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, ['coalesce', ['get', 'render_height'], 6]],
    'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
    'fill-extrusion-opacity': 0.92,
  };
  function satStyle() {
    return {
      version: 8,
      glyphs: OFM + '/fonts/{fontstack}/{range}.pbf',
      sources: {
        sat: { type: 'raster', tiles: [ESRI + '/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' },
        ref: { type: 'raster', tiles: [ESRI + '/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19 },
        omt: { type: 'vector', url: OFM + '/planet', attribution: '&copy; OpenFreeMap, OpenStreetMap contributors' },
      },
      layers: [
        { id: 'sat', type: 'raster', source: 'sat' },
        { id: 'ref', type: 'raster', source: 'ref' },
        { id: 'b3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13, paint: BUILD_PAINT },
      ],
    };
  }
  const styleFor = (b) => (b === 'map' ? OFM + '/styles/liberty' : satStyle());

  // The street style (OpenFreeMap Liberty) already has 3D buildings: give them the same stone colour.
  function tuneStyle() {
    if (base !== 'map') return;
    ['building-3d', 'building_3d'].forEach((id) => {
      if (!gl.getLayer(id)) return;
      Object.keys(BUILD_PAINT).forEach((k) => { try { gl.setPaintProperty(id, k, BUILD_PAINT[k]); } catch (e) { /* older style */ } });
    });
  }

  /* -------------------------------------------------------------------- pins */
  const geo = () => ({
    type: 'FeatureCollection',
    features: list.filter((p) => p.la != null && p.lo != null).map((p) => ({ type: 'Feature', properties: { id: p.id }, geometry: { type: 'Point', coordinates: [p.lo, p.la] } })),
  });
  function addPins() {
    if (!gl || gl.getSource('p3')) return;
    gl.addSource('p3', { type: 'geojson', data: geo(), cluster: true, clusterRadius: 46, clusterMaxZoom: 16 });
    gl.addLayer({ id: 'p3-c', type: 'circle', source: 'p3', filter: ['has', 'point_count'], paint: {
      'circle-color': ['step', ['get', 'point_count'], 'rgba(45,48,47,.92)', 20, 'rgba(74,53,34,.94)', 100, 'rgba(122,89,56,.95)'],
      'circle-radius': ['step', ['get', 'point_count'], 21, 20, 24, 100, 27],
      'circle-stroke-color': '#B39F74', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'viewport', 'circle-pitch-scale': 'viewport',
    } });
    gl.addLayer({ id: 'p3-n', type: 'symbol', source: 'p3', filter: ['has', 'point_count'],
      layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true, 'text-pitch-alignment': 'viewport' },
      paint: { 'text-color': '#F7F5F1' } });
    gl.on('click', 'p3-c', (e) => {
      const f = e.features && e.features[0]; if (!f) return;
      const src = gl.getSource('p3');
      Promise.resolve(src.getClusterExpansionZoom(f.properties.cluster_id))
        .then((z) => gl.easeTo({ center: f.geometry.coordinates, zoom: Math.min(z + 0.3, 18), duration: 600 }))
        .catch(() => {});
    });
    gl.on('mouseenter', 'p3-c', () => { gl.getCanvas().style.cursor = 'pointer'; });
    gl.on('mouseleave', 'p3-c', () => { gl.getCanvas().style.cursor = ''; });
  }

  // Single projects are the same round photo pins as the flat map (HTML), standing upright in 3D.
  const hover = matchMedia('(hover: hover)').matches;
  function showTip(p) {
    if (!tip) tip = new maplibregl.Popup({ closeButton: false, closeOnClick: true, offset: 26, className: 'm3tip', maxWidth: '260px' });
    tip.setLngLat([p.lo, p.la]).setHTML(ctx.tipHTML(p)).addTo(gl); tipId = p.id;
    tip.once('close', () => { tipId = 0; });
  }
  function pinFor(p) {
    let m = pinEls.get(p.id); if (m) return m;
    const el = document.createElement('div'); el.className = 'm3pin'; el.innerHTML = ctx.pinHTML(p);
    m = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([p.lo, p.la]);
    if (hover) { el.addEventListener('mouseenter', () => showTip(p)); el.addEventListener('mouseleave', () => { if (tip && tipId === p.id) tip.remove(); }); }
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      // With a mouse one click opens; on a phone the first tap shows the banner, the second opens.
      if (hover || tipId === p.id) { if (tip) tip.remove(); ctx.open(p); } else showTip(p);
    });
    pinEls.set(p.id, m); return m;
  }
  let shown = new Set();
  function drawPins() {
    if (!gl || !gl.getSource('p3') || !gl.isSourceLoaded('p3')) return;
    const want = new Set();
    if (ctx.pinsOn()) {
      const byId = new Map(list.map((p) => [p.id, p]));
      gl.querySourceFeatures('p3').forEach((f) => {
        if (f.properties.cluster) return;
        const p = byId.get(f.properties.id); if (!p || want.has(p.id)) return;
        want.add(p.id); if (!shown.has(p.id)) pinFor(p).addTo(gl);
      });
    }
    shown.forEach((id) => { if (!want.has(id)) { const m = pinEls.get(id); if (m) m.remove(); } });
    shown = want;
    ['p3-c', 'p3-n'].forEach((id) => { if (gl.getLayer(id)) gl.setLayoutProperty(id, 'visibility', ctx.pinsOn() ? 'visible' : 'none'); });
  }
  function clearPins() { shown.forEach((id) => { const m = pinEls.get(id); if (m) m.remove(); }); shown = new Set(); }


  /* ------------------------------------------------- sun & shadows (15 Dec 2026) */
  // The sun slider (bottom middle) picks a time of today, sunrise to sunset in Dubai. SunCalc
  // (assets/vendor/suncalc) gives the sun's height and direction for that time at the middle of the map;
  // the buildings are lit from there, and each building's shadow is cast on the ground:
  // length = height / tan(sun height), pointing away from the sun.
  const DXB = 4 * 60; // Dubai is UTC+4, no summer time
  let sunMin = 0, shadowDirty = false, sunUI = null;
  const dubaiToday = () => { const d = new Date(Date.now() + DXB * 60000); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
  const dateAt = (min) => { const [y, m, d] = dubaiToday(); return new Date(Date.UTC(y, m, d, 0, min) - DXB * 60000); };
  const minOf = (dt) => { const t = new Date(dt.getTime() + DXB * 60000); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
  const clock = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${(h + 11) % 12 + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  function sunAt() {
    const c = gl.getCenter(), p = SunCalc.getPosition(dateAt(sunMin), c.lat, c.lng);
    return { alt: p.altitude, toward: (p.azimuth * 180 / Math.PI + 180) % 360 }; // toward: compass direction of the sun
  }
  function buildSunUI() {
    const c = gl.getCenter(), t = SunCalc.getTimes(dateAt(12 * 60), c.lat, c.lng);
    const lo = Math.ceil((minOf(t.sunrise) + 10) / 5) * 5, hi = Math.floor((minOf(t.sunset) - 10) / 5) * 5;
    const now = minOf(new Date());
    sunMin = now >= lo && now <= hi ? Math.round(now / 5) * 5 : Math.min(hi, 15 * 60 + 30);
    sunUI = document.createElement('div'); sunUI.className = 'm3sun';
    sunUI.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><g stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g></svg>'
      + `<input type="range" min="${lo}" max="${hi}" step="5" value="${sunMin}" aria-label="Time of day for sun and shadows"><output></output>`;
    const inp = sunUI.querySelector('input'), out = sunUI.querySelector('output');
    const paint = () => { out.textContent = clock(sunMin); inp.style.setProperty('--p', ((sunMin - lo) / Math.max(1, hi - lo) * 100).toFixed(1) + '%'); };
    let raf = 0;
    inp.addEventListener('input', () => { sunMin = +inp.value; paint(); cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { applySun(); drawShadows(); }); });
    ['mousedown', 'touchstart', 'pointerdown', 'wheel', 'dblclick'].forEach((ev) => sunUI.addEventListener(ev, (e) => e.stopPropagation(), { passive: true }));
    paint(); box.appendChild(sunUI);
  }
  const bLayer = () => (gl.getLayer('b3d') ? 'b3d' : gl.getLayer('building-3d') ? 'building-3d' : gl.getLayer('building_3d') ? 'building_3d' : null);
  const bSrc = () => { const l = gl && bLayer(); return l ? gl.getLayer(l).source : null; };
  function addSun() {
    applySun(); shadowDirty = true;
  }
  function applySun() {
    if (!gl || !window.SunCalc) return;
    const s = sunAt(), altDeg = s.alt * 180 / Math.PI;
    // Light from the sun's side: faces towards it bright, the others in shade. A warm tint near sunrise / sunset.
    const low = Math.max(0, Math.min(1, (25 - altDeg) / 25));
    try { gl.setLight({ anchor: 'map', position: [1.4, s.toward, Math.max(10, Math.min(85, 90 - altDeg))], intensity: 0.55, color: low > 0.5 ? '#FFE2BF' : '#FFFFFF' }); } catch (e) { /* old style */ }
  }
  // The shadow picture is put in as a new layer each time: MapLibre 5 does not redraw an image source
  // after updateImage when its size changes (tested 15 Dec 2026).
  // A canvas source (no picture file to encode, so the sun slider stays quick).
  function setShadow(cv, coords) {
    if (gl.getLayer('shadow3')) gl.removeLayer('shadow3');
    if (gl.getSource('s3')) gl.removeSource('s3');
    if (!cv) return;
    gl.addSource('s3', { type: 'canvas', canvas: cv, coordinates: coords, animate: false });
    gl.addLayer({ id: 'shadow3', type: 'raster', source: 's3', paint: { 'raster-opacity': 0.36, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, bLayer() || undefined);
  }
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  function hull(pts) { // convex hull (monotone chain)
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  let shCanvas = null, hullCache = null;
  function drawShadows() {
    const bs = gl && bSrc(); if (!bs || !window.SunCalc) return;
    const s = sunAt(), vis = s.alt > 0.035 && gl.getZoom() >= 13; // no shadows at night or from far away
    if (!vis) return setShadow(null);
    // The area drawn: the map window, up to ~3 km around the middle (far-off shadows are too small to matter).
    const c = gl.getCenter(), b = gl.getBounds(), R = Math.min(6000, 1600 * Math.pow(2, 16 - gl.getZoom()));
    const kx = 111320 * Math.cos(c.lat * Math.PI / 180), ky = 110540;
    // A margin past the window's edges, so no straight shadow edge shows on screen.
    const px = (b.getEast() - b.getWest()) * 0.35, py = (b.getNorth() - b.getSouth()) * 0.35;
    const w = Math.max(b.getWest() - px, c.lng - R / kx), e = Math.min(b.getEast() + px, c.lng + R / kx);
    const so = Math.max(b.getSouth() - py, c.lat - R / ky), n = Math.min(b.getNorth() + py, c.lat + R / ky);
    if (!(e > w && n > so)) return;
    // About 1.5 m a pixel, at most 2048 pixels a side (quicker while the sun slider moves).
    const W = Math.max(256, Math.min(2048, Math.round((e - w) * kx / 1.5))), H = Math.max(256, Math.min(2048, Math.round((n - so) * ky / 1.5)));
    const yN = mercY(n), yS = mercY(so);
    shCanvas = document.createElement('canvas'); shCanvas.width = W; shCanvas.height = H; // a new one each time (the old one stays with the layer being replaced)
    const g = shCanvas.getContext('2d'); g.clearRect(0, 0, W, H); g.fillStyle = '#141311';
    const X = (lng) => (lng - w) / (e - w) * W, Y = (lat) => (yN - mercY(lat)) / (yN - yS) * H;
    const tanA = Math.tan(s.alt), dir = s.toward * Math.PI / 180 + Math.PI; // shadows point away from the sun
    const ux = Math.sin(dir) / kx, uy = Math.cos(dir) / ky;
    // Each building's outline (its convex hull) is worked out once per map view and kept; moving the
    // sun slider then only re-casts the kept outlines (the hull of outline + outline moved = the shadow).
    const key = bs + '|' + [w, e, so, n].map((v) => v.toFixed(4)).join(',');
    if (!hullCache || hullCache.key !== key) {
      const list = [];
      for (const f of gl.querySourceFeatures(bs, { sourceLayer: 'building' })) {
        const pr = f.properties || {}; if (pr.hide_3d) continue;
        const h = +(pr.render_height || pr.height || 0); if (!(h > 2)) continue;
        const gm = f.geometry; // read once: MapLibre rebuilds the geometry on every read
        const polys = gm.type === 'Polygon' ? [gm.coordinates] : gm.type === 'MultiPolygon' ? gm.coordinates : [];
        for (const poly of polys) {
          const ring = poly[0]; if (!ring || ring.length < 3) continue;
          const r0 = ring[0]; if (r0[0] < w - 0.02 || r0[0] > e + 0.02 || r0[1] < so - 0.02 || r0[1] > n + 0.02) continue;
          const hl = hull(ring.map((p) => [p[0], p[1]])); if (hl.length >= 3) list.push([h, hl]);
        }
      }
      hullCache = { key, list };
    }
    // Each shadow filled on its own (one big path is ~35x slower in Chrome); the colour is solid, so where
    // shadows overlap they stay one even shade, and the layer's opacity makes them see-through.
    for (const [h, hl] of hullCache.list) {
      const L = Math.min(h / tanA, 1500), ox = ux * L, oy = uy * L;
      const pts = []; for (const p of hl) { pts.push([p[0], p[1]]); pts.push([p[0] + ox, p[1] + oy]); }
      const sh = hull(pts); if (sh.length < 3) continue;
      g.beginPath(); g.moveTo(X(sh[0][0]), Y(sh[0][1])); for (let i = 1; i < sh.length; i++) g.lineTo(X(sh[i][0]), Y(sh[i][1])); g.closePath(); g.fill();
    }
    setShadow(shCanvas, [[w, n], [e, n], [e, so], [w, so]]);
  }

  /* ---------------------------------------------------- nearby places (15 Dec 2026) */
  // "Places" (top right of the 3D view): metro and tram stations, malls, schools, universities, hospitals,
  // beaches, parks, landmarks and ferry stops across the UAE, from OpenStreetMap, saved in data/places.json
  // (tools/places_overpass.txt has the query). Each kind can be shown or hidden; the choice is remembered.
  const CATS = [
    ['metro', 'Metro stations', '#5B4B9A', '<rect x="7" y="5" width="10" height="10" rx="2.2"/><path d="M7 10.2h10M9.4 17.2 8 19M14.6 17.2 16 19"/><circle cx="9.6" cy="12.7" r=".6" fill="#fff"/><circle cx="14.4" cy="12.7" r=".6" fill="#fff"/>'],
    ['tram', 'Tram stations', '#3E8E7E', '<rect x="7" y="7" width="10" height="9" rx="2.2"/><path d="M9 4h6M12 4v3M7 11.5h10M9.4 18 8 19.6M14.6 18 16 19.6"/>'],
    ['mall', 'Malls', '#B0407A', '<path d="M7 9h10l-1 9H8z"/><path d="M10 9V7.5a2 2 0 0 1 4 0V9"/>'],
    ['school', 'Schools', '#3D6FC4', '<path d="M3.8 10 12 6.2l8.2 3.8-8.2 3.8z"/><path d="M7.2 11.8v3.6c2.6 2 7 2 9.6 0v-3.6"/>'],
    ['uni', 'Universities', '#7A5938', '<path d="M4.5 9.2 12 5.5l7.5 3.7z"/><path d="M6.5 10.5v5.5M10 10.5v5.5M14 10.5v5.5M17.5 10.5v5.5M4.5 18h15"/>'],
    ['hospital', 'Hospitals', '#C0473A', '<path d="M10.2 6.5h3.6v3.7h3.7v3.6h-3.7v3.7h-3.6v-3.7H6.5v-3.6h3.7z" fill="#fff" stroke="none"/>'],
    ['beach', 'Beaches', '#3A98B0', '<path d="M5.5 11.5a6.5 6.5 0 0 1 13 0z"/><path d="M12 11.5v7M9 18.5h6"/>'],
    ['park', 'Parks', '#4F8A3C', '<circle cx="12" cy="9.5" r="4.2"/><path d="M12 13.7v5.3"/>'],
    ['landmark', 'Landmarks', '#8A6A2F', '<path d="M12 5.5l2 4.1 4.5.6-3.3 3.1.8 4.5L12 15.7l-4 2.1.8-4.5-3.3-3.1 4.5-.6z" fill="#fff" stroke="none"/>'],
    ['ferry', 'Water transport', '#2F5C8A', '<path d="M5.5 14h13l-2 4h-9z"/><path d="M12 6v8M12 6.5l4.5 5.5H12"/>'],
  ];
  const icons = {};
  CATS.forEach(([k, , col, body]) => {
    const im = new Image(56, 56);
    im.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.6" fill="${col}" stroke="#fff" stroke-width="1.4"/><g fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`);
    icons[k] = im;
  });
  let places = null, placesP = null, plOn = new Set(CATS.map((c) => c[0])), plUI = null;
  try { const v = JSON.parse(localStorage.getItem('obelum-places3d') || 'null'); if (Array.isArray(v)) plOn = new Set(v); } catch (e) { /* private mode */ }
  const loadPlaces = () => placesP || (placesP = fetch(PLACES_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => { places = j; return j; }));
  const plGeo = () => ({
    type: 'FeatureCollection',
    features: places ? CATS.flatMap(([k]) => (places[k] || []).map((p) => ({ type: 'Feature', properties: { c: k, n: p[2] || '' }, geometry: { type: 'Point', coordinates: [p[0], p[1]] } }))) : [],
  });
  const plFilter = () => ['in', ['get', 'c'], ['literal', [...plOn]]];
  function addPlaces() {
    CATS.forEach(([k]) => { const im = icons[k]; if (im.complete && !gl.hasImage('pl-' + k)) gl.addImage('pl-' + k, im, { pixelRatio: 2 }); });
    if (!gl.getSource('pl3')) gl.addSource('pl3', { type: 'geojson', data: plGeo() });
    if (!gl.getLayer('pl3')) {
      gl.addLayer({ id: 'pl3', type: 'symbol', source: 'pl3', minzoom: 11, filter: plFilter(),
        layout: { 'icon-image': ['concat', 'pl-', ['get', 'c']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.7, 15, 1],
          'icon-allow-overlap': false, 'icon-padding': 1,
          'text-field': ['step', ['zoom'], '', 14.5, ['get', 'n']], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5,
          'text-offset': [0, 1.35], 'text-anchor': 'top', 'text-max-width': 9, 'text-optional': true },
        paint: { 'text-color': '#2D302F', 'text-halo-color': 'rgba(247,245,241,.92)', 'text-halo-width': 1.4 } });
      gl.on('click', 'pl3', (e) => {
        const f = e.features && e.features[0]; if (!f) return;
        const cat = CATS.find((c) => c[0] === f.properties.c);
        new maplibregl.Popup({ closeButton: false, offset: 14, className: 'm3tip' }).setLngLat(f.geometry.coordinates)
          .setHTML(`<strong>${esc(f.properties.n || cat[1])}</strong><br>${esc(cat[1].replace(/s$/, ''))}`).addTo(gl);
      });
      gl.on('mouseenter', 'pl3', () => { gl.getCanvas().style.cursor = 'pointer'; });
      gl.on('mouseleave', 'pl3', () => { gl.getCanvas().style.cursor = ''; });
    }
    loadPlaces().then(() => { const s = gl.getSource('pl3'); if (s) s.setData(plGeo()); paintPlacesUI(); });
  }
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function setPlaces() {
    try { localStorage.setItem('obelum-places3d', JSON.stringify([...plOn])); } catch (e) { /* private mode */ }
    if (gl.getLayer('pl3')) gl.setFilter('pl3', plFilter());
    paintPlacesUI();
  }
  function buildPlacesUI() {
    plUI = document.createElement('div'); plUI.className = 'm3places';
    plUI.innerHTML = '<button type="button" class="m3places__btn" aria-expanded="false">Places <svg viewBox="0 0 20 20" width="11" height="11" aria-hidden="true"><path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><b class="m3places__n"></b></button>'
      + '<div class="m3places__panel" hidden><p class="m3places__title">Nearby places</p><p class="m3places__all"><button type="button" data-pl-all="1">Show all</button><button type="button" data-pl-all="0">Hide all</button></p>'
      + CATS.map(([k, label, col, body]) => `<label class="m3places__row"><input type="checkbox" value="${k}"><span class="m3places__ic" style="background:${col}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg></span><span class="m3places__lb">${label}</span><span class="m3places__ct" data-ct="${k}"></span></label>`).join('')
      + '</div>';
    const btn = plUI.querySelector('.m3places__btn'), pan = plUI.querySelector('.m3places__panel');
    btn.addEventListener('click', () => { const open = pan.hidden; pan.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) loadPlaces().then(paintPlacesUI); });
    plUI.addEventListener('change', (e) => { const cb = e.target.closest('input[type=checkbox]'); if (!cb) return; if (cb.checked) plOn.add(cb.value); else plOn.delete(cb.value); setPlaces(); });
    plUI.addEventListener('click', (e) => { const a = e.target.closest('[data-pl-all]'); if (!a) return; plOn = a.dataset.plAll === '1' ? new Set(CATS.map((c) => c[0])) : new Set(); setPlaces(); });
    ['mousedown', 'touchstart', 'pointerdown', 'wheel', 'dblclick', 'contextmenu'].forEach((ev) => plUI.addEventListener(ev, (e) => e.stopPropagation(), { passive: true }));
    document.addEventListener('click', (e) => { if (!pan.hidden && !plUI.contains(e.target)) { pan.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
    box.appendChild(plUI); paintPlacesUI();
  }
  function paintPlacesUI() {
    if (!plUI) return;
    plUI.querySelector('.m3places__n').textContent = plOn.size || '';
    plUI.querySelectorAll('input[type=checkbox]').forEach((cb) => { cb.checked = plOn.has(cb.value); });
    plUI.querySelectorAll('[data-ct]').forEach((el) => { const a = places && places[el.dataset.ct]; el.textContent = a ? a.length.toLocaleString() : ''; });
  }

  /* ------------------------------------------------------------ place & size */
  function place() {
    if (!box) return;
    const mm = ctx.lmap.getContainer();
    box.style.left = mm.offsetLeft + 'px'; box.style.top = mm.offsetTop + 'px';
    box.style.width = mm.offsetWidth + 'px'; box.style.height = mm.offsetHeight + 'px';
    // On a computer the project list lies over the right of the map: keep Places, the zoom buttons and the
    // sun slider clear of it. (On phones the list is a sheet from the bottom, handled in map.css.)
    const li = document.querySelector('.mapapp .mlist'), br = box.getBoundingClientRect();
    let cover = 0;
    if (li && matchMedia('(min-width: 52.01rem)').matches) { const r = li.getBoundingClientRect(); if (r.width > 40 && r.left < br.right && r.right >= br.right - 2) cover = Math.max(0, br.right - r.left); }
    box.style.setProperty('--m3r', Math.round(cover) + 'px');
    if (gl) gl.resize();
  }
  // The flat map follows the 3D view (without showing), so the project list and the address keep up.
  function syncBack() {
    if (!gl || syncing) return;
    const c = gl.getCenter();
    syncing = true;
    try {
      ctx.lmap.setView([c.lat, c.lng], gl.getZoom() + 1, { animate: false });
      if (ctx.lmap.setBearing) ctx.lmap.setBearing(-gl.getBearing());
    } finally { syncing = false; }
  }

  function build() {
    box = document.createElement('div'); box.className = 'mmap3d';
    ctx.lmap.getContainer().insertAdjacentElement('afterend', box);
    const c = ctx.lmap.getCenter();
    gl = new maplibregl.Map({
      container: box, style: styleFor(base), center: [c.lng, c.lat], zoom: ctx.lmap.getZoom() - 1,
      bearing: ctx.lmap.getBearing ? -ctx.lmap.getBearing() : 0, pitch: 0, maxPitch: 75,
      attributionControl: { compact: true }, dragRotate: false, // our own right-drag below
    });
    gl.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showZoom: true }), 'bottom-right');
    gl.on('style.load', () => { tuneStyle(); addSun(); addPlaces(); addPins(); });
    gl.on('styleimagemissing', (e) => { const im = icons[String(e.id).replace(/^pl-/, '')]; if (im && im.complete && !gl.hasImage(e.id)) gl.addImage(e.id, im, { pixelRatio: 2 }); });
    gl.on('sourcedata', (e) => { if (e.tile && e.sourceId === bSrc()) { shadowDirty = true; hullCache = null; } });
    gl.on('idle', () => { if (shadowDirty) { shadowDirty = false; drawShadows(); } });
    buildSunUI(); buildPlacesUI();
    gl.on('error', (e) => { const m = e && e.error ? e.error.message : String(e); if (window.console && !/Failed to fetch|AJAXError/.test(m)) console.warn('3D map:', m); }); // a missing tile is not worth a warning
    gl.on('sourcedata', (e) => { if (e.sourceId === 'p3' && e.isSourceLoaded) drawPins(); });
    gl.on('moveend', () => { shadowDirty = true; if (turning) return; drawPins(); syncBack(); });
    // Right-drag (or Ctrl + drag) turns and tilts. The map follows the mouse, like pushing a turntable
    // round (Nico, 15 Dec 2026): grabbed above the middle, dragging right turns it clockwise; grabbed below
    // the middle, dragging right turns it anticlockwise, so the ground under the pointer always goes the way
    // the mouse goes. (A single direction for the whole screen felt reversed in the lower half.) Up / down tilts.
    const cc = gl.getCanvasContainer();
    cc.addEventListener('contextmenu', (e) => e.preventDefault());
    cc.addEventListener('mousedown', (e) => {
      if (!(e.button === 2 || (e.button === 0 && e.ctrlKey))) return;
      e.preventDefault(); e.stopPropagation();
      let lx = e.clientX, ly = e.clientY; turning = true; cc.style.cursor = 'grabbing';
      const r = cc.getBoundingClientRect(), dir = (e.clientY - r.top) < r.height / 2 ? -1 : 1;
      const move = (ev) => {
        const dx = ev.clientX - lx, dy = ev.clientY - ly; lx = ev.clientX; ly = ev.clientY;
        gl.jumpTo({ bearing: gl.getBearing() + dir * dx * 0.8, pitch: Math.max(0, Math.min(gl.getMaxPitch(), gl.getPitch() + dy * 0.5)) });
      };
      const up = () => {
        removeEventListener('mousemove', move); removeEventListener('mouseup', up);
        turning = false; cc.style.cursor = ''; shadowDirty = true; drawPins(); syncBack();
      };
      addEventListener('mousemove', move); addEventListener('mouseup', up);
    }, true);
    gl.on('zoomend', drawPins);
    if (window.ResizeObserver) { ro = new ResizeObserver(place); ro.observe(ctx.lmap.getContainer()); const li = document.querySelector('.mapapp .mlist'); if (li) ro.observe(li); }
    { const li = document.querySelector('.mapapp .mlist'); if (li) li.addEventListener('transitionend', place); }
    addEventListener('resize', place);
    // Locate while in 3D: fly there.
    ctx.lmap.on('locationfound', (e) => { if (active) gl.flyTo({ center: [e.latlng.lng, e.latlng.lat], zoom: 16, pitch: PITCH }); });
  }

  /* --------------------------------------------------------------------- api */
  function enter(c) {
    ctx = c; list = c.list(); const b = c.base();
    return load().then(() => {
      if (!gl) { base = b; build(); } else {
        if (b !== base) setBase(b);
        const lc = ctx.lmap.getCenter();
        gl.jumpTo({ center: [lc.lng, lc.lat], zoom: ctx.lmap.getZoom() - 1, bearing: ctx.lmap.getBearing ? -ctx.lmap.getBearing() : 0, pitch: 0 });
        update(list);
      }
      box.hidden = false; active = true; place();
      // From far away there are no buildings to see: come down to street level (Downtown from the whole-city view).
      const z = gl.getZoom(), ctr = gl.getCenter();
      const city = Math.abs(ctr.lat - 25.13) < 0.03 && Math.abs(ctr.lng - 55.25) < 0.03 && z < 12;
      gl.easeTo(z < 14
        ? { center: city ? DOWNTOWN : [ctr.lng, ctr.lat], zoom: 15.2, pitch: PITCH, bearing: gl.getBearing() || -20, duration: 1600 }
        : { pitch: PITCH, duration: 900 });
    });
  }
  function exit() {
    if (!gl) return;
    syncBack(); active = false;
    if (tip) tip.remove();
    box.hidden = true;
  }
  function update(l) {
    list = l || list;
    if (!gl || !gl.getSource('p3')) return;
    clearPins(); gl.getSource('p3').setData(geo());
  }
  function setBase(b) {
    if (!gl || b === base) return;
    base = b; clearPins();
    gl.setStyle(styleFor(b), { diff: false }); // a full reload, so style.load fires and adds the pins again
  }

  window.ObelumMap3D = { enter, exit, update, setBase, isOn: () => active, refresh: () => drawPins(), gl: () => gl, shadows: () => drawShadows() };
})();
