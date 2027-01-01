// Mapa de un trayecto en marcha: el camino a pie por las calles, los metros y buses con sus transbordos, y dónde está la persona.
import { json } from './timetable.js';
import { metres } from './planner.js';
import { mapStyle } from './near.js';
import { walkPath, along, unpack } from './camino.js';
import { tr } from './i18n.js';

const OFF = 50; // metros fuera del camino a partir de los que se vuelve a calcular
const PIN = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 1C5.900 1 1 5.900 1 12c0 7.800 11 19 11 19s11-11.200 11-19C23 5.900 18.100 1 12 1z"/><circle cx="12" cy="12" r="4"/></svg>';
const ICON = {
  me: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
  all: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="19" r="2.500"/><circle cx="19" cy="5" r="2.500"/><path d="M7.500 19H15a3.500 3.500 0 0 0 0-7H9a3.500 3.500 0 0 1 0-7h7.500"/></svg>',
  big: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const at = ({ lon, lat }) => [lon, lat];
const placed = (n) => Number.isFinite(n?.lat) && Number.isFinite(n?.lon);

/** Tramos del viaje: [{ a, b, mode, line, dest }], del punto `a` al `b`. */
export function legsOf(nodes) {
  const legs = [];
  nodes.slice(0, -1).forEach((n, i) => {
    const e = n.edge;
    const last = legs.at(-1);
    if (last && !n.wait && e.mode !== 'walk' && last.mode === e.mode && last.line === e.line) last.b = i + 1;
    else legs.push({ a: i, b: i + 1, ...e });
  });
  return legs;
}
const lengths = (points) => { let d = 0; return points.map((p, i) => (i ? d += metres(points[i - 1], p) : 0)); };
/** El punto que está a `d` metros del principio de una línea. */
function pointAt(points, sums, d) {
  if (sums.at(-1) <= d) return points.at(-1);
  const i = Math.max(1, sums.findIndex((x) => x >= d));
  const f = (d - sums[i - 1]) / (sums[i] - sums[i - 1] || 1);
  return { lat: points[i - 1].lat + f * (points[i].lat - points[i - 1].lat), lon: points[i - 1].lon + f * (points[i].lon - points[i - 1].lon) };
}
/**
 * Por dónde va una línea entre unas paradas seguidas: { points, at }, con los metros a los que queda cada parada.
 * Una línea puede pasar dos veces por la misma calle: las paradas tienen que salir en orden. Sin trazado que encaje, en línea recta.
 */
export function ridePath(shapes, stops) {
  const whole = followShape(shapes, stops);
  if (whole) return whole;
  // Un recorrido al que le falta un trozo: de parada en parada.
  const points = [];
  const at = [0];
  stops.slice(1).forEach((s, i) => {
    const hop = followShape(shapes, [stops[i], s])?.points ?? [stops[i], s].map(({ lat, lon }) => ({ lat, lon }));
    points.push(...hop);
    at.push(lengths(points).at(-1));
  });
  return { points, at };
}
function followShape(shapes, stops) {
  let best = null;
  for (const points of shapes) {
    const sums = lengths(points);
    let row = [{ cost: 0, d: null, back: null }];
    for (const [k, s] of stops.entries()) {
      const near = [];
      for (let i = 0; i < points.length - 1; i++) {
        const x = along([points[i], points[i + 1]], s);
        if (x.off < 120) near.push({ off: x.off, d: sums[i + 1] - x.left });
      }
      const direct = k ? metres(stops[k - 1], s) : 0;
      const before = row;
      row = near.map(({ off, d }) => before.reduce((b, r) => {
        const long = r.d == null ? 0 : d - r.d;
        if (long < 0 || long > direct * 4 + 400) return b;
        const cost = r.cost + off + Math.max(0, long - direct) / 20;
        return !b || cost < b.cost ? { cost, d, back: r } : b;
      }, null)).filter(Boolean);
      if (!row.length) break;
    }
    const end = row.reduce((b, r) => (!b || r.cost < b.cost ? r : b), null);
    if (end && (!best || end.cost < best.end.cost)) best = { end, points, sums };
  }
  if (!best) return null;
  const at = [];
  for (let r = best.end; r.d != null; r = r.back) at.unshift(r.d);
  const { points, sums } = best;
  const [from, to] = [at[0], at.at(-1)];
  return { points: [pointAt(points, sums, from), ...points.filter((_, i) => sums[i] > from && sums[i] < to), pointAt(points, sums, to)], at: at.map((d) => d - from) };
}

/** `colorOf(tramo)` da el color de una línea; `open()` y `close()`, lo que se hace al ampliar y al cerrar. */
export function createTripMap({ el, btn, badge, colorOf, open, close }) {
  const host = el('div', 'tripMap');
  const canvas = el('div', 'tripCanvas');
  const tool = (icon, text, fn, cls) => { const b = btn('', fn, `mapTool ${cls}`, text); b.innerHTML = ICON[icon]; return b; };
  const tools = el('div', 'mapTools', tool('big', tr`Ampliar el mapa`, () => open(), 'big'), tool('all', tr`Ver todo el trayecto`, () => { view = 'all'; frame(true); }, 'whole'), tool('me', tr`Ir a donde estoy`, () => { view = 'me'; frame(true); }, 'mine'));
  const by = el('p', 'mapBy');
  by.innerHTML = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://openfreemap.org">OpenFreeMap</a>, <a href="https://www.openmaptiles.org/">OpenMapTiles</a>';
  host.append(canvas, tool('close', tr`Cerrar el mapa`, () => close(), 'shut'), tools, by);
  let lib = null;
  let map = null;
  let marks = [];
  let me = null;
  let route = ''; // recorrido ya dibujado
  let legs = [];
  let state = null; // lo último que se ha contado
  let view = 'me'; // 'me', 'all' o 'free' si la persona lo ha movido
  let full = false;
  let last = '';
  let traced = null;
  let drawn = -1; // punto del trayecto con el que se pusieron los letreros
  let pad = { top: 30, bottom: 30, left: 30, right: 30 };
  let ready = null;
  let quit = null;
  let size = ''; // última medida puesta

  async function start() {
    lib = await import('./vendor/maplibre/maplibre-gl.mjs');
    if (!state) throw new Error('Trayecto terminado');
    const light = () => document.documentElement.dataset.theme === 'light';
    const own = new lib.Map({
      container: canvas, style: mapStyle(light()), center: at(state.nodes.find(placed)), zoom: 15, minZoom: 10, maxZoom: 18.5,
      dragRotate: false, pitchWithRotate: false, attributionControl: false, cooperativeGestures: !full,
      locale: { 'CooperativeGesturesHandler.MobileHelpText': tr`Usa dos dedos para mover el mapa`, 'CooperativeGesturesHandler.WindowsHelpText': tr`Usa Ctrl y la rueda para acercar`, 'CooperativeGesturesHandler.MacHelpText': tr`Usa ⌘ y la rueda para acercar` },
    });
    own.touchZoomRotate.disableRotation();
    for (const e of ['dragstart', 'zoomstart']) own.on(e, (x) => { if (x.originalEvent) view = 'free'; });
    own.on('click', () => { if (!full) open(); });
    own.on('zoomend', () => { if (map && drawn >= 0) paint(); });
    await new Promise((ok) => { own.once('style.load', ok); }); // no espera a las calles de fondo: sin internet no llegan
    if (!state) { own.remove(); throw new Error('Trayecto terminado'); }
    own.on('style.load', () => { if (drawn >= 0) paint(); }); // al cambiar de tema hay que volver a dibujar el recorrido
    const theme = new MutationObserver(() => own.setStyle(mapStyle(light()), { diff: false }));
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    const sized = new ResizeObserver(() => { own.resize(); frame(false); });
    sized.observe(canvas);
    quit = () => { theme.disconnect(); sized.disconnect(); own.remove(); };
    map = own;
  }
  const feature = (points, props) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: points.map(at) } });
  /** El camino a pie va en puntos sueltos, a la misma distancia en la pantalla a cualquier escala. */
  function dots({ properties, geometry: { coordinates: c } }) {
    const gapM = 12 * 40075016 * Math.cos(39.5 * Math.PI / 180) / (512 * 2 ** map.getZoom());
    const out = [];
    let next = 0;
    for (let i = 0; i < c.length - 1; i++) {
      const [a, b] = [c[i], c[i + 1]];
      const d = metres({ lat: a[1], lon: a[0] }, { lat: b[1], lon: b[0] });
      for (; next < d; next += gapM) out.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [a[0] + next / d * (b[0] - a[0]), a[1] + next / d * (b[1] - a[1])] } });
      next -= d;
    }
    return out;
  }
  function paint() {
    const { p } = state;
    const all = legs.flatMap((l) => {
      const props = { kind: l.mode === 'walk' ? 'walk' : 'ride', color: l.mode === 'walk' ? css('--violet') : colorOf(l), done: l.b <= p.i };
      if (!(l.a <= p.i && p.i < l.b) || !l.cut) return [feature(l.points, props)];
      const { i, at: here } = l.cut;
      return [feature([...l.points.slice(0, i + 1), here], { ...props, done: true }), feature([here, ...l.points.slice(i + 1)], props)];
    });
    const data = { type: 'FeatureCollection', features: all.flatMap((f) => (f.properties.kind === 'walk' ? dots(f) : [f])) };
    const src = map.getSource('trip');
    if (src) { src.setData(data); return; }
    map.addSource('trip', { type: 'geojson', data });
    const fade = ['case', ['get', 'done'], 0.35, 1];
    const line = (id, filter, paintIt, cap = 'round') => map.addLayer({ id, type: 'line', source: 'trip', filter: ['==', ['get', 'kind'], filter], layout: { 'line-cap': cap, 'line-join': 'round' }, paint: paintIt });
    line('rideCase', 'ride', { 'line-color': css('--bg'), 'line-width': 9 });
    line('ride', 'ride', { 'line-color': ['get', 'color'], 'line-width': 6, 'line-opacity': fade });
    map.addLayer({ id: 'walk', type: 'circle', source: 'trip', filter: ['==', ['get', 'kind'], 'walk'], paint: { 'circle-radius': 4, 'circle-color': ['get', 'color'], 'circle-opacity': fade, 'circle-stroke-width': 1.5, 'circle-stroke-color': css('--card'), 'circle-stroke-opacity': fade } });
  }
  function mark(p, node, anchor = 'center', offset = [0, 0]) { if (placed(p)) marks.push(new lib.Marker({ element: node, anchor, offset }).setLngLat(at(p)).addTo(map)); }
  function signs() {
    marks.forEach((m) => m.remove());
    marks = [];
    const { nodes, label, p } = state;
    legs.forEach((l, k) => {
      if (l.mode === 'walk') { if (l.gate && l.b >= p.i) mark(l.gate, el('i', 'exitDot near')); return; }
      const before = legs[k - 1]?.mode !== 'walk' ? legs[k - 1] : null;
      const sign = el('div', 'stopSign', before ? badge(before.mode, before.line) : null, before ? '→' : null, badge(l.mode, l.line), el('span', '', label(nodes[l.a])));
      mark(nodes[l.a], el('i', 'stopDot'));
      if (l.a > p.i || (l.a === p.i && !p.f)) mark(nodes[l.a], sign, ...(before ? ['bottom', [0, -12]] : ['left', [14, 0]])); // las que ya han pasado, sin letrero
      if (!legs[k + 1] || legs[k + 1].mode === 'walk') { mark(nodes[l.b], el('i', 'stopDot')); mark(nodes[l.b], el('div', 'stopSign', el('span', '', legs[k + 1] ? tr`Baja en ${label(nodes[l.b])}` : label(nodes[l.b]))), 'left', [14, 0]); }
    });
    if (legs.at(-1).mode === 'walk') { const pin = el('i', 'goalPin'); pin.innerHTML = PIN; mark(nodes.at(-1), pin, 'bottom'); }
  }
  /** Recorrido entero. Se calcula una vez, al empezar, y otra si se sale del camino. */
  async function trace() {
    const { nodes, door, access } = state;
    return Promise.all(legsOf(nodes).map(async (l) => {
      const [a, b] = [nodes[l.a], nodes[l.b]];
      if (l.mode === 'walk') {
        const gate = door(l.a);
        if (!placed(a) || !placed(b)) return { ...l, points: [], straight: true };
        return { ...l, gate, ...await walkPath(gate?.entering === false ? gate : a, gate?.entering ? gate : b, access) };
      }
      const list = nodes.slice(l.a, l.b + 1);
      if (!list.every(placed)) return { ...l, points: [] };
      const metro = l.mode === 'metro';
      const packed = await json(metro ? 'horarios/metro/trazado.json' : `horarios/${l.mode}/trazado-${encodeURIComponent(l.line)}.json`).catch(() => []);
      const shapes = packed.map((s) => unpack(s).map(([y, x]) => ({ lat: y / 1e5, lon: x / 1e5 })));
      return { ...l, ...ridePath(metro ? [...shapes, ...shapes.map((s) => [...s].reverse())] : shapes, list) }; // el metro va y vuelve por la misma vía
    }));
  }
  const current = () => legs.find((l) => l.a <= state.p.i && state.p.i < l.b);
  /** Punto en el que se dibuja a la persona: el del GPS, o el estimado sobre el recorrido. */
  function spot() {
    const { nodes, p, here } = state;
    const l = current();
    if (here) return here;
    if (!l?.points.length) return nodes[p.i];
    const sums = lengths(l.points);
    const [from, to] = l.mode === 'walk' ? [0, sums.at(-1)] : [l.at[p.i - l.a], l.at[p.i - l.a + 1]];
    return pointAt(l.points, sums, from + p.f * (to - from));
  }
  function frame(move) {
    if (!map || !state || view === 'free') return;
    const now = spot();
    const l = current();
    if (!placed(now)) return;
    const b = new lib.LngLatBounds(at(now), at(now));
    if (view === 'all') legs.forEach((x) => x.points.forEach((q) => b.extend(at(q))));
    else if (l) (l.cut ? l.points.slice(l.cut.i + 1) : l.points).forEach((q) => b.extend(at(q)));
    if (view === 'me' && l && placed(state.nodes[l.b])) b.extend(at(state.nodes[l.b])); // la estación, además de su entrada
    map.fitBounds(b, { padding: pad, maxZoom: 17, duration: move ? 500 : 0 });
  }
  async function update(next) {
    state = next;
    ready ??= start().then(() => true, () => false);
    if (!await ready) { host.hidden = true; return; } // sin mapa, las indicaciones siguen sirviendo
    if (!state) return; // se ha terminado el trayecto
    const id = state.nodes.map((n) => `${n.key}${n.edge?.line ?? ''}`).join();
    if (route !== id) {
      route = id;
      drawn = -1;
      last = '';
      const mine = trace();
      traced = mine;
      mine.then((list) => { if (traced === mine) legs = list; });
    }
    await traced; // puede llegar otra posición mientras se calcula
    if (!map || !state) return;
    const where = state.p.i + (state.p.f ? 0.5 : 0);
    if (drawn !== where) { drawn = where; signs(); }
    const l = current();
    if (l?.points.length > 1) {
      let cut = along(l.points, spot());
      if (l.mode === 'walk' && state.here && !l.straight && cut.off > OFF && !l.busy) { // se ha ido por otra calle
        l.busy = true;
        const path = await walkPath(state.here, l.points.at(-1), state.access);
        l.busy = false;
        if (!map || !state || current() !== l) return;
        Object.assign(l, path);
        cut = along(l.points, spot());
      }
      l.cut = cut;
      if (l.mode === 'walk' && !l.straight) state.left(l.a, cut.left);
    }
    paint();
    const now = spot();
    if (placed(now)) {
      me ??= new lib.Marker({ element: el('div', 'me') }).setLngLat(at(now)).addTo(map);
      me.setLngLat(at(now));
      me.getElement().classList.toggle('maybe', !state.here);
    }
    const step = `${state.p.i}|${full}`;
    frame(last === step);
    last = step;
  }
  return {
    host, update,
    show(on) { host.hidden = !on; },
    /** Pasa a pantalla completa o vuelve; `bottom` es lo que tapa la ficha de abajo. */
    resize(on, bottom) {
      const key = `${on}|${bottom}`;
      if (key === size) return;
      size = key;
      const changed = full !== on;
      full = on;
      pad = on ? { top: 84, bottom: bottom + 30, left: 96, right: 96 } : { top: 46, bottom: 26, left: 96, right: 96 };
      if (changed) view = 'me';
      if (!map) return;
      map.cooperativeGestures[on ? 'disable' : 'enable']();
      map.resize();
      if (legs.length) frame(false);
    },
    stop() {
      quit?.();
      map = me = ready = state = quit = traced = null;
      marks = [];
      legs = [];
      route = size = '';
      drawn = -1;
    },
  };
}
