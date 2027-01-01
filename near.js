// «Cerca de mí»: mapa con las paradas de alrededor, minutos andando y, si se pone un destino, a qué hora se llega desde cada una.
import { metres, walkMinutes, walkTo } from './planner.js';
import { planByStop } from './combine.js';
import { effort } from './cambios.js';
import { whereAmI } from './places.js';
import { locate as checkLocation, useLocation } from './ubicacion.js';
import { tr, lang } from './i18n.js';
import { netsOf } from './redes.js';
import { nameOf } from './calles.js';
import { bikesNear, showBikes } from './bicis.js';
import { walkLink } from './maps.js';

const AROUND = { metro: { max: 2000, count: 4 }, bus: { max: 700, count: 8 }, amb: { max: 700, count: 4 }, tren: { max: 2000, count: 2 } }; // metros y paradas de cada red
const TILES = 'https://tiles.openfreemap.org';
// Metro de frente, autobús de lado y tren de Cercanías con sus vías.
const ICONS = {
  metro: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 18l-3 5M16 18l3 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path fill="currentColor" fill-rule="evenodd" d="M8 1h8a5 5 0 0 1 5 5v9a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V6a5 5 0 0 1 5-5zM7.5 5.5a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-4a1 1 0 0 0-1-1zM8 14a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM16 14a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z"/></svg>',
  bus: '<svg viewBox="0 0 30 22" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M4 2h20.5a3 3 0 0 1 2.9 2.3L29 11v5.500a1.500 1.500 0 0 1-1.500 1.500h-2a3.800 3.800 0 0 0-7.500 0H12a3.800 3.800 0 0 0-7.500 0h-2A1.500 1.500 0 0 1 1 16.500V5a3 3 0 0 1 3-3zM4.500 5.500v5h5v-5zM12 5.500v5h5v-5zM19.500 5.500v5h6.300l-1.200-5z"/><circle cx="8.200" cy="18.500" r="2.600" fill="currentColor"/><circle cx="21.800" cy="18.500" r="2.600" fill="currentColor"/></svg>',
  bike: '<svg viewBox="0 0 30 22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="15" r="5"/><circle cx="23" cy="15" r="5"/><path d="M7 15l4.500-8.500h8L23 15M11.500 6.500L15 15l4.500-8.500M7 15h8M9.500 4h4M19.500 6.500L18.500 3H22"/></g></svg>',
  tren: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.500 18.500L5 23M15.500 18.500L19 23M6.800 21h10.400" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path fill="currentColor" fill-rule="evenodd" d="M12 1c4.500 0 7 2.600 7.600 6.500l.9 6.300A4 4 0 0 1 16.500 18h-9a4 4 0 0 1-4-4.200l.9-6.300C5 3.600 7.500 1 12 1zM7.600 7l-.5 3.500h9.800L16.400 7zM11 13h2v2.500h-2z"/></svg>',
};
ICONS.amb = ICONS.bus;
const icon = (kind, cls) => { const i = document.createElement('i'); i.className = `${cls} ${kind}`; i.innerHTML = ICONS[kind]; return i; };
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const key = (s) => `${s.kind}:${s.id}`;

const SHOWN = 3; // opciones que se enseñan con un destino puesto
const WORSE = 20; // minutos: llegar más tarde que esto respecto a la mejor no compensa
/** Las paradas desde las que de verdad conviene salir, ordenadas por hora de llegada. */
export function worthwhile(rows) {
  const lines = (r) => r.plan.legs.filter((l) => l.mode !== 'walk').map((l) => `${l.mode}:${l.line}`).join();
  const took = (r) => r.plan.arrive - r.plan.leave;
  const kept = [];
  for (const r of rows.filter((x) => x.plan).sort((a, b) => effort(a.plan) - effort(b.plan) || b.plan.leave - a.plan.leave || a.walk - b.walk)) {
    const useless = kept.some((k) => lines(k) === lines(r) // el mismo viaje, cogido en otra parada
      || (k.walk <= r.walk + 4 && (k.plan.leave >= r.plan.leave || took(r) > took(k) + 5))); // no ahorra andar y sale antes o tarda bastante más
    if (!useless && r.plan.arrive <= (kept[0] ?? r).plan.arrive + WORSE) kept.push(r);
    if (kept.length === SHOWN) break;
  }
  return kept;
}

/** Callejero simplificado con los colores de la app. */
export function mapStyle(light) {
  const c = light
    ? { water: '#cfdcf5', park: '#e3f0e2', building: '#f0eaf7', road: '#ffffff', casing: '#ddd2ec', rail: '#c9b8e6' }
    : { water: '#16233f', park: '#17261f', building: '#1a142b', road: '#34294f', casing: '#120e1f', rail: '#4d3b78' };
  const src = { source: 'map' };
  const grow = (a, b) => ['interpolate', ['exponential', 1.5], ['zoom'], 12, a, 18, b];
  const main = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], true, false];
  const line = (id, filter, color, width, extra = {}) => ({ id, type: 'line', ...src, 'source-layer': 'transportation', filter, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width, ...extra } });
  const text = (id, layer, layout, extra = {}) => ({
    id, type: 'symbol', ...src, 'source-layer': layer, ...extra,
    layout: { 'text-field': ['coalesce', ['get', `name:${lang}`], ['get', 'name']], 'text-font': ['Noto Sans Regular'], ...layout },
    paint: { 'text-color': css('--muted'), 'text-halo-color': css('--bg'), 'text-halo-width': 1.4 },
  });
  return {
    version: 8,
    glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
    sources: { map: { type: 'vector', url: `${TILES}/planet` } },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': css('--bg') } },
      { id: 'park', type: 'fill', ...src, 'source-layer': 'park', paint: { 'fill-color': c.park } },
      { id: 'green', type: 'fill', ...src, 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['grass', 'wood'], true, false], paint: { 'fill-color': c.park } },
      { id: 'water', type: 'fill', ...src, 'source-layer': 'water', paint: { 'fill-color': c.water } },
      { id: 'building', type: 'fill', ...src, 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.building } },
      line('path', ['match', ['get', 'class'], ['path', 'track'], true, false], c.road, grow(0.4, 3)),
      line('street', ['match', ['get', 'class'], ['minor', 'service'], true, false], c.road, grow(0.6, 12)),
      line('mainCase', main, c.casing, grow(3, 26)),
      line('main', main, c.road, grow(2, 22)),
      line('rail', ['match', ['get', 'class'], ['rail', 'transit'], true, false], c.rail, grow(0.8, 3), { 'line-dasharray': [3, 2] }),
      text('streetName', 'transportation_name', { 'symbol-placement': 'line', 'text-size': 11 }, { minzoom: 14.5 }),
      text('place', 'place', { 'text-size': 13 }, { filter: ['match', ['get', 'class'], ['town', 'village', 'suburb', 'neighbourhood', 'quarter'], true, false] }),
    ],
  };
}

export function createNear({ $, el, btn, finder, describe, planCard, walkMark, clock, inMinutes, getStops }) {
  let from = null;
  let goal = null;
  let map = null;
  let maplibre = null;
  let markers = [];
  let bikeMarkers = [];
  let bikes = []; // estaciones de Valenbisi; solo sin destino, porque los viajes no las usan
  let rows = []; // { s, walk, plan }
  let run = 0;
  let open = null; // parada cuya ruta se está viendo

  const status = $('#nearStatus');
  finder($('#goal'), (p) => { goal = p; $('#goal').value = nameOf(p); open = null; compute(true); }, () => { if (goal) { goal = null; open = null; compute(true); } }, true);
  $('#goalClear').onclick = () => { $('#goal').value = ''; $('#goal').closest('.field').querySelector('.results').hidden = true; if (goal) { goal = null; open = null; compute(true); } };
  finder($('#here'), (p) => setFrom(p), () => {}, true);
  $('#hereShow').onclick = () => { $('#hereField').hidden = false; $('#here').focus(); };
  $('#locate').onclick = () => locate();

  function setFrom(p) {
    from = p;
    open = null;
    $('#hereField').hidden = true;
    $('#here').value = '';
    $('#hereName').textContent = nameOf(p);
    compute(true);
  }
  async function locate() {
    status.textContent = tr`Buscando tu ubicación…`;
    try { setFrom(await whereAmI()); } catch (e) {
      status.textContent = e.message;
      if (!from) $('#hereField').hidden = false;
    }
  }

  async function loadBikes(id, fit) {
    const wanted = () => id === run && !goal && rows.length && showBikes();
    if (!wanted()) { bikes = []; $('#bikes').hidden = true; placeBikes(); return; }
    let problem = false;
    let next = [];
    try { next = await bikesNear(from); } catch { problem = true; }
    if (!wanted()) return;
    bikes = next;
    $('#bikes').hidden = false;
    $('#bikeStatus').textContent = problem ? tr`Ahora mismo no se sabe cuántas bicis hay.` : bikes.length ? tr`Bicis y huecos a las ${bikes[0].updated.slice(11, 16)}.` : tr`No hay estaciones de Valenbisi cerca.`;
    $('#bikeList').replaceChildren(...bikes.map((b) => {
      const li = el('li', 'nearRow', icon('bike', 'ico'), el('div', 'dest', el('strong', '', b.name), el('div', 'muted', `${count(b)} · ${b.free === 1 ? tr`1 hueco` : tr`${b.free} huecos`}`), el('div', 'meta', walkMark(b.walk), walkLink(from, b, b.name))));
      li.dataset.id = b.id;
      return li;
    }));
    if (fit && map && bikes.length) frame();
    placeBikes();
  }
  const count = (b) => (b.bikes === 1 ? tr`1 bici` : tr`${b.bikes} bicis`);
  function placeBikes() {
    bikeMarkers.forEach((m) => m.remove());
    bikeMarkers = !map ? [] : bikes.map((b) => {
      const pin = btn('', () => {
        document.querySelectorAll('#bikeList li').forEach((li) => li.classList.toggle('on', li.dataset.id === String(b.id)));
        $('#bikeList .on')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, `pin bike${b.bikes ? '' : ' none'}`, tr`Valenbisi ${b.name}, ${count(b)}`);
      pin.append(icon('bike', 'ico'), count(b));
      return new maplibre.Marker({ element: pin, anchor: 'top' }).setLngLat([b.lon, b.lat]).addTo(map);
    });
  }

  async function drawMap(fit) {
    const box = $('#map');
    try {
      maplibre ??= await import('./vendor/maplibre/maplibre-gl.mjs');
      const light = document.documentElement.dataset.theme === 'light';
      if (!map) {
        box.hidden = false;
        map = new maplibre.Map({
          container: box, style: mapStyle(light), center: [from.lon, from.lat], zoom: 15, minZoom: 11, maxZoom: 18,
          dragRotate: false, pitchWithRotate: false, attributionControl: false, // va escrita debajo, para no tapar paradas
          cooperativeGestures: true, // con un dedo se mueve la página; con dos, el mapa
          locale: { 'CooperativeGesturesHandler.MobileHelpText': tr`Usa dos dedos para mover el mapa`, 'CooperativeGesturesHandler.WindowsHelpText': tr`Usa Ctrl y la rueda para acercar`, 'CooperativeGesturesHandler.MacHelpText': tr`Usa ⌘ y la rueda para acercar` },
        });
        map.touchZoomRotate.disableRotation();
        map.on('zoomend', () => { if (bestRow()) placeMarkers(); });
        new MutationObserver(() => map.setStyle(mapStyle(document.documentElement.dataset.theme === 'light'))).observe(document.documentElement, { attributeFilter: ['data-theme'] });
      }
    } catch { box.hidden = $('#mapBy').hidden = true; return; } // sin mapa, la lista sigue sirviendo
    map.resize();
    if (fit) frame();
    placeMarkers();
    placeBikes();
  }
  const bestRow = () => goal && rows.find((r) => r.plan);
  function placeMarkers() {
    markers.forEach((m) => m.remove());
    const me = el('div', 'me');
    me.setAttribute('aria-label', nameOf(from));
    const best = bestRow();
    const taken = [];
    /** Lado de la parada en el que la etiqueta cabe sin tapar otra; con destino son pocas y anchas. */
    const side = (r) => {
      if (!r.plan) return { anchor: 'bottom' };
      const [w, h] = [120, 38];
      const { x, y } = map.project([r.s.lon, r.s.lat]);
      const { clientWidth: W, clientHeight: H } = map.getContainer();
      const boxes = { bottom: [x - w / 2, y - h], top: [x - w / 2, y], left: [x, y - h / 2], right: [x - w, y - h / 2], 'bottom-left': [x, y - h], 'bottom-right': [x - w, y - h], 'top-left': [x, y], 'top-right': [x - w, y] };
      const cost = ([a, b]) => taken.reduce((n, [c, d]) => n + Math.max(0, w - Math.abs(a - c)) * Math.max(0, h - Math.abs(b - d)), 0) + (a < 0 || b < 0 || a + w > W || b + h > H ? 1000 : 0);
      // Si aun así se tapan, un poco más arriba o abajo.
      const spots = [0, -14, 14].flatMap((dy) => Object.entries(boxes).map(([anchor, [a, b]]) => ({ anchor, offset: [0, dy], at: [a, b + dy], cost: cost([a, b + dy]) + Math.abs(dy) })));
      const spot = spots.sort((p, q) => p.cost - q.cost)[0];
      taken.push(spot.at);
      return { anchor: spot.anchor, offset: spot.offset };
    };
    const sides = new Map(rows.map((r) => [r, side(r)]));
    markers = [new maplibre.Marker({ element: me }).setLngLat([from.lon, from.lat]).addTo(map), ...[...rows].reverse().map((r) => {
      const strong = r === best || r === open;
      const pin = btn('', () => choose(r), `pin ${r.s.kind}${strong ? ' best' : ''}`, tr`${r.s.name}, ${r.walk} min andando`);
      pin.append(icon(r.s.kind, 'ico'), r.plan ? el('span', 'times', el('span', '', tr`Sal ${clock(Math.max(0, r.plan.leave))}`), el('strong', '', tr`Llegas ${clock(r.plan.arrive)}`)) : `${r.walk} min`);
      return new maplibre.Marker({ element: pin, ...sides.get(r) }).setLngLat([r.s.lon, r.s.lat]).addTo(map);
    })];
  }
  function frame() {
    const best = bestRow();
    const bounds = new maplibre.LngLatBounds([from.lon, from.lat], [from.lon, from.lat]);
    // Encuadra lo más cercano; el resto se ve al alejar.
    [...rows].sort((a, b) => a.walk - b.walk).filter((r, i) => i < 7 || r.plan).forEach((r) => bounds.extend([r.s.lon, r.s.lat]));
    bikes.slice(0, 2).forEach((b) => bounds.extend([b.lon, b.lat]));
    map.fitBounds(bounds, { padding: best ? { top: 54, bottom: 26, left: 72, right: 72 } : { top: 54, bottom: 26, left: 40, right: 40 }, maxZoom: 16.5, animate: false });
  }

  function choose(r) {
    if (!goal) { location.hash = `#/parada/${r.s.kind}/${r.s.id}`; return; }
    open = open === r ? null : r;
    drawList();
    drawMap(false);
    $('#nearStops .on')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function drawList() {
    const best = goal && rows.find((r) => r.plan);
    $('#nearStops').replaceChildren(...rows.map((r) => {
      const { s, walk, plan } = r;
      const b = btn('', () => choose(r), 'nearRow');
      const time = goal ? el('div', 'when', !plan ? tr`Sin viaje` : plan.leave <= 0 ? tr`Sal ya` : plan.leave < 60 ? tr`Sal en ${inMinutes(plan.leave)}` : tr`Sal a las ${clock(plan.leave)}`, plan ? el('small', '', tr`Llegas ${clock(plan.arrive)}`) : null) : null;
      b.append(icon(s.kind, 'ico'), el('div', 'dest', el('strong', '', s.name), el('div', 'muted', describe(s)), el('div', 'meta', walkMark(walk), r === best && rows.length > 1 ? el('span', 'tagBest', tr`Mejor opción`) : null)), ...(time ? [time] : []));
      const li = el('li', r === open ? 'on' : '', b);
      if (r === open && plan) li.append(planCard(plan, goal, from));
      return li;
    }));
  }

  async function compute(fit) {
    const id = ++run;
    const stops = getStops();
    if (!from || !stops.length) return;
    const near = (kind) => stops.filter((s) => s.kind === kind && s.lines && Number.isFinite(s.lat))
      .map((s) => ({ s, m: from.kind === s.kind && from.id === s.id ? 0 : metres(from, s) })).filter((x) => x.m <= AROUND[kind].max)
      .sort((a, b) => a.m - b.m).slice(0, AROUND[kind].count).map(({ s }) => ({ s, walk: walkTo(from, s), plan: null }));
    const next = [...near('metro'), ...near('bus'), ...near('amb'), ...near('tren')].sort((a, b) => a.walk - b.walk);
    if (!next.length) {
      rows = [];
      drawList();
      loadBikes(id);
      status.textContent = tr`No hay paradas cerca. Prueba con una dirección de València.`;
      $('#hereField').hidden = false;
      $('#map').hidden = $('#mapBy').hidden = true;
      return;
    }
    $('#map').hidden = $('#mapBy').hidden = false;
    if (goal) {
      loadBikes(id);
      if (fit) { status.textContent = tr`Calculando la mejor opción…`; rows = next; $('#nearStops').replaceChildren(); drawMap(true); }
      try {
        const plans = await planByStop(from, goal, stops, next.map((r) => [key(r.s), r.walk]), netsOf('both'));
        if (id !== run) return;
        next.forEach((r) => { r.plan = plans.get(key(r.s)) ?? null; });
        const good = worthwhile(next);
        if (good.length) next.splice(0, next.length, ...good);
        const foot = walkMinutes(metres(from, goal));
        status.textContent = `${good.length ? tr`Las mejores opciones para llegar a ${nameOf(goal)}.` : tr`No se han encontrado viajes a ${nameOf(goal)} ahora mismo.`}${foot <= 30 ? tr` Andando son unos ${foot} min.` : ''}`;
      } catch { if (id !== run) return; status.textContent = tr`No se han podido calcular los viajes. Se reintentará solo.`; }
    } else status.textContent = tr`Toca una parada para ver sus salidas.`;
    open = open && next.find((r) => key(r.s) === key(open.s) && r.plan);
    if (goal && fit && !open) open = next.find((r) => r.plan) ?? null;
    rows = next;
    drawList();
    drawMap(fit);
    loadBikes(id, fit);
  }

  return {
    /** Un lugar guardado ha cambiado de nombre o de sitio. */
    moved(old, now) {
      if (goal && key(goal) === key(old)) { goal = now; $('#goal').value = nameOf(now); } else if (from && key(from) === key(old)) { from = now; $('#hereName').textContent = nameOf(now); } else return;
      open = null;
      if (!$('#near').hidden) compute(true);
    },
    /** `place`: punto de partida que llega en un enlace. */
    async show(place) {
      if (place) { setFrom(place); return; }
      if (from) { compute(true); return; }
      await checkLocation();
      if (from) return; // ha elegido otro sitio mientras tanto
      if (useLocation()) locate();
      else { status.textContent = tr`Pulsa el botón de ubicación o escribe dónde estás.`; $('#hereField').hidden = false; }
    },
    refresh: () => compute(false),
  };
}
