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
 * Called by assets/js/map.js: window.ObelumMap3D.enter(ctx), .exit(), .update(list), .setBase(base).
 */
(() => {
  const BASE = ((document.currentScript && document.currentScript.src) || location.href).replace(/assets\/js\/map3d\.js.*$/, '');
  const ML_JS = BASE + 'assets/vendor/maplibre/maplibre-gl.js?v=5.24.2';
  const ML_CSS = BASE + 'assets/vendor/maplibre/maplibre-gl.css?v=5.24.2';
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
      const s = document.createElement('script'); s.src = ML_JS; s.onload = res;
      s.onerror = () => { loading = null; rej(new Error('3D map could not load')); };
      document.head.appendChild(s);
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

  /* ------------------------------------------------------------ place & size */
  function place() {
    if (!box) return;
    const mm = ctx.lmap.getContainer();
    box.style.left = mm.offsetLeft + 'px'; box.style.top = mm.offsetTop + 'px';
    box.style.width = mm.offsetWidth + 'px'; box.style.height = mm.offsetHeight + 'px';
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
    gl.on('style.load', () => { tuneStyle(); addPins(); });
    gl.on('error', (e) => { if (window.console) console.warn('3D map:', e && e.error ? e.error.message : e); });
    gl.on('sourcedata', (e) => { if (e.sourceId === 'p3' && e.isSourceLoaded) drawPins(); });
    gl.on('moveend', () => { if (turning) return; drawPins(); syncBack(); });
    // Right-drag (or Ctrl + drag) turns and tilts. Turned the other way from MapLibre's default, as Nico
    // asked (15 Dec 2026): the map follows the mouse, like pushing it round. Up / down tilts as before.
    const cc = gl.getCanvasContainer();
    cc.addEventListener('contextmenu', (e) => e.preventDefault());
    cc.addEventListener('mousedown', (e) => {
      if (!(e.button === 2 || (e.button === 0 && e.ctrlKey))) return;
      e.preventDefault(); e.stopPropagation();
      let lx = e.clientX, ly = e.clientY; turning = true; cc.style.cursor = 'grabbing';
      const move = (ev) => {
        const dx = ev.clientX - lx, dy = ev.clientY - ly; lx = ev.clientX; ly = ev.clientY;
        gl.jumpTo({ bearing: gl.getBearing() - dx * 0.8, pitch: Math.max(0, Math.min(gl.getMaxPitch(), gl.getPitch() + dy * 0.5)) });
      };
      const up = () => {
        removeEventListener('mousemove', move); removeEventListener('mouseup', up);
        turning = false; cc.style.cursor = ''; drawPins(); syncBack();
      };
      addEventListener('mousemove', move); addEventListener('mouseup', up);
    }, true);
    gl.on('zoomend', drawPins);
    if (window.ResizeObserver) { ro = new ResizeObserver(place); ro.observe(ctx.lmap.getContainer()); }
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

  window.ObelumMap3D = { enter, exit, update, setBase, isOn: () => active, refresh: () => drawPins(), gl: () => gl };
})();
