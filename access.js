// Accesibilidad de una parada: qué se sabe, averías de ascensor y plano con el acceso exacto.
// Los datos salen de scripts/accesos.py. Lo que no consta se dice: nunca se supone que algo es accesible.
import { LIVE_API } from './sources.js';
import { json } from './timetable.js';
import { metres } from './planner.js';
import { tr } from './i18n.js';
import { closeOutside } from './dialog.js';
import { mapStyle } from './near.js';
import { trainsNow } from './tren.js';

const KINDS = {
  lift: tr`Ascensor`,
  maybe: tr`Ascensor, sitio sin confirmar`,
  ramp: tr`Acceso adaptado`,
  stairs: tr`Sin acceso adaptado`,
  '': tr`Acceso, sin datos de si es adaptado`,
};
const ORDER = Object.keys(KINDS);
const ICON = {
  lift: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="2.500" width="16" height="19" rx="2.500"/><path d="M8.500 10.500L12 6.500l3.500 4M8.500 13.500l3.500 4 3.500-4"/></svg>',
  ramp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19h18V8z"/></svg>',
  stairs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h5v-5h5v-5h5V5h3"/></svg>',
  '': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10.500l5 5 5-5M5 20h14"/></svg>',
};
ICON.maybe = ICON.lift;

/** «Avería en ascensor Acceso C/ Tal, 3», en el idioma elegido. Lo que no sea un ascensor se deja como lo publica Metrovalencia. */
function faultText(text) {
  if (!/ascensor/i.test(text)) return text;
  const where = text.match(/Acceso\s+(.+)$/i)?.[1];
  return where ? tr`Ascensor averiado: ${where}` : tr`Ascensor averiado`;
}

export const shown = () => { try { return localStorage.getItem('accesibilidad') !== 'no'; } catch { return true; } };

/** Averías de ascensor de toda la red; null si no se ha podido saber. */
async function allBroken() {
  try {
    const { lifts } = await (await fetch(`${LIVE_API}/api/avisos`, { signal: AbortSignal.timeout(12000) })).json();
    return Array.isArray(lifts) ? lifts : null;
  } catch { return null; }
}
async function brokenLifts(id) {
  const lifts = await allBroken();
  return lifts && lifts.filter((x) => x.id === id).map((x) => faultText(x.text));
}

const UNSURE = new Set(['69110']); // Gandia: accesible en el plano de Renfe de marzo de 2025, y no en su horario
const flat = (s) => String(s ?? '').normalize('NFD').replace(/\(.*?\)|[^a-z0-9]/gi, '').toLowerCase();
/** Lo que se sabe de Cercanías: { stations: código a [nombre, '1' | '2' | otro], list: trenes no accesibles y líneas, live: avisos de ahora, o null }. */
async function trainAccess() {
  const [stations, list, live] = await Promise.all([json('horarios/tren/paradas.json'), json('horarios/tren/adaptados.json'), trainsNow().then((x) => x.access ?? null, () => null)]);
  return { stations: new Map(stations.map((s) => [s[0], [s[1], s[5]]])), list, live };
}
const noticesAt = (data, id) => data.live?.filter((x) => (x.stop ? x.stop === id : flat(x.name) === flat(data.stations.get(id)?.[0])));

/**
 * Con «Accesible»: qué se sabe de las estaciones donde se sube, se baja o se cambia, y de los trenes.
 * Devuelve { notes: viaje a lo que hay que decir, known: se han podido mirar las averías, plans }. `blocked`: Renfe dice que no es accesible.
 * `partial`: no consta lo suficiente; van al final. Los que tienen un ascensor averiado, detrás de los que no.
 */
export async function checkTrips(plans) {
  const uses = (mode) => plans.some((p) => p.legs.some((l) => l.mode === mode));
  const [metro, train] = await Promise.all([uses('metro') ? loadDoors() : null, uses('tren') ? trainAccess() : null]);
  const ends = (p, mode) => [...new Set(p.legs.filter((l) => l.mode === mode).flatMap((l) => [l.fromId ?? l.from, l.toId ?? l.to]))].map(String);
  const notes = new Map(plans.map((p) => {
    const n = {
      nets: new Set(p.legs.map((l) => l.mode)),
      broken: ends(p, 'metro').filter((id) => metro.lifts?.some((x) => x.id === id && /ascensor/i.test(x.text))),
      ramp: ends(p, 'metro').filter((id) => !['yes', 'tram'].includes(metro.all[id]?.platform)),
      closed: [], no: [], unsure: [], lifts: [], train: false,
    };
    for (const id of ends(p, 'tren')) {
      const [name = id, wheels] = train.stations.get(id) ?? [];
      const now = noticesAt(train, id) ?? [];
      if (now.some((x) => x.closed)) n.closed.push(name);
      if (wheels !== '1') (wheels === '2' && !UNSURE.has(id) ? n.no : n.unsure).push(name);
      n.lifts.push(...now.filter((x) => !x.closed).map((x) => (x.toward ? tr`${name} (sentido ${x.toward})` : name)));
    }
    n.train = p.legs.some((l) => l.mode === 'tren' && train.list.no.includes(l.num));
    n.blocked = n.closed.length > 0 || n.no.length > 0 || n.train;
    n.partial = n.nets.has('amb') || n.unsure.length > 0;
    return [p, n];
  }));
  const down = (p) => notes.get(p).broken.length + notes.get(p).lifts.length > 0;
  return {
    notes, known: !(metro && !metro.lifts) && !(train && !train.live),
    plans: [...plans].sort((a, b) => !!a.over - !!b.over || notes.get(a).partial - notes.get(b).partial || down(a) - down(b)),
  };
}

let table = null; // lo último leído: { all, lifts }
/** Deja a mano los accesos y las averías, para `doorOf`. */
export async function loadDoors() {
  const [all, lifts] = await Promise.all([json('accesos.json'), allBroken()]);
  table = { all, lifts };
  return table;
}
/**
 * Por dónde entrar o salir de una estación con «Accesible», viniendo de `near` o yendo hacia allí: { lat, lon, note }.
 * El ascensor antes que otro acceso adaptado, y el situado con seguridad antes que el dudoso. Si no consta, la propia estación, y se dice.
 * null si no es una estación de metro o si no hay nada que decir.
 */
export function doorOf(s, near) {
  if (s?.kind !== 'metro' || !Number.isFinite(s.lat)) return null;
  const station = { lat: s.lat, lon: s.lon };
  const data = table?.all[s.id];
  const broken = table?.lifts?.some((x) => x.id === s.id && /ascensor/i.test(x.text)) ? ` ${tr`Hay un ascensor averiado en esta estación.`}` : '';
  const from = Number.isFinite(near?.lat) ? near : station;
  for (const [kind, note] of [['lift', tr`Ascensor de ${s.name}.`], ['ramp', tr`Acceso adaptado de ${s.name}.`], ['maybe', tr`Ascensor de ${s.name}, sitio sin confirmar.`]]) {
    const [best] = (data?.doors ?? []).filter((d) => d[2] === kind).map(([lat, lon]) => ({ lat, lon })).sort((a, b) => metres(from, a) - metres(from, b));
    if (best) return { ...best, note: note + broken };
  }
  if (data?.platform === 'tram') return broken ? { ...station, note: broken.trim() } : null;
  return { ...station, note: tr`No consta dónde está el acceso adaptado de ${s.name}: la ruta va a la estación.` + broken };
}

function onTrain(platform) {
  if (platform === 'yes') return tr`Hay plataforma para pasar del andén al tren.`;
  if (platform === 'tram') return tr`En las paradas de tranvía se sube desde el andén, sin plataforma añadida.`;
  const ask = tr`La rampa manual se pide en el 961 924 166.`;
  return platform === 'no' ? `${tr`Sin plataforma entre el andén y el tren.`} ${ask}` : `${tr`No consta si hay plataforma entre el andén y el tren.`} ${ask}`;
}

export function createAccess({ el, btn, warn }) {
  async function openMap(s, doors, faults) {
    const dialog = el('dialog', 'days access');
    dialog.setAttribute('aria-label', tr`Accesos de ${s.name}`);
    const box = el('div', 'accessMap');
    const list = el('ul');
    const by = el('p', 'muted accessBy');
    by.innerHTML = `${tr`Accesos y mapa:`} <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://openfreemap.org">OpenFreeMap</a>, © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>`;
    let map = null;
    const pins = [];
    const pick = (i) => {
      pins.forEach((p, n) => p.classList.toggle('on', n === i));
      [...list.children].forEach((li, n) => li.classList.toggle('sel', n === i));
      list.children[i].scrollIntoView({ block: 'nearest' });
      map?.easeTo({ center: [doors[i][1], doors[i][0]], zoom: Math.max(map.getZoom(), 17.5) });
    };
    list.append(...doors.map(([, , kind, name], i) => {
      const b = btn('', () => pick(i));
      const mark = el('i', `door ${kind || 'none'}`);
      mark.innerHTML = ICON[kind];
      b.append(mark, el('span', '', el('strong', '', KINDS[kind]), name ? el('small', '', name.startsWith('Junto a ') ? tr`Junto a ${name.slice(8)}` : name) : null));
      return el('li', '', b);
    }));
    dialog.append(el('h2', '', tr`Accesos de ${s.name}`), ...faults.map((t) => el('div', 'notice', t)), box, by, list, btn(tr`Cerrar`, () => dialog.close()));
    closeOutside(dialog);
    dialog.onclose = () => { map?.remove(); dialog.remove(); };
    document.body.append(dialog);
    dialog.showModal();
    try {
      const lib = await import('./vendor/maplibre/maplibre-gl.mjs');
      if (!dialog.open) return;
      map = new lib.Map({ container: box, style: mapStyle(document.documentElement.dataset.theme === 'light'), center: [s.lon, s.lat], zoom: 16, minZoom: 13, maxZoom: 19, dragRotate: false, pitchWithRotate: false, attributionControl: false });
      map.touchZoomRotate.disableRotation();
      const bounds = new lib.LngLatBounds();
      // Los ascensores se ponen los últimos, para que queden por encima.
      doors.map((d, i) => [d, i]).reverse().forEach(([[lat, lon, kind], i]) => {
        const pin = btn('', () => pick(i), `door ${kind || 'none'}`, KINDS[kind]);
        pin.innerHTML = ICON[kind];
        pins[i] = pin;
        new lib.Marker({ element: pin }).setLngLat([lon, lat]).addTo(map);
        bounds.extend([lon, lat]);
      });
      map.fitBounds(bounds, { padding: 44, maxZoom: 17.5, animate: false });
    } catch { box.hidden = true; } // sin mapa, la lista sigue sirviendo
  }

  /** Una línea plegada en la ficha de una parada; nada si se ha ocultado en los ajustes. */
  return function card(s) {
    if (!shown()) return [];
    const tag = el('span', 'live late');
    tag.hidden = true;
    const box = el('details', 'card accessCard', el('summary', '', el('span', '', tr`Accesibilidad`), tag));
    if (s.kind === 'bus') {
      box.append(el('p', '', tr`Todos los autobuses tienen rampa, según la EMT.`), el('p', '', tr`Lo normal es que se pueda subir desde la acera, pero la EMT no confirma el acceso en cada parada.`));
      return [box];
    }
    if (s.kind === 'amb') {
      box.append(el('p', '', tr`No consta si esta parada ni sus autobuses son accesibles.`));
      return [box];
    }
    if (s.kind === 'tren') {
      trainAccess().then((data) => {
        const now = noticesAt(data, s.id);
        const closed = now?.some((x) => x.closed);
        const lifts = now?.filter((x) => !x.closed) ?? [];
        if (now?.length) { tag.hidden = false; tag.textContent = closed ? tr`Sin acceso` : lifts.length > 1 ? tr`${lifts.length} averías` : tr`Avería`; }
        for (const t of [...(closed ? [tr`Ahora Renfe no garantiza el acceso a esta estación para personas con movilidad reducida.`] : []), ...lifts.map((x) => (x.toward ? tr`Ascensor averiado: sentido ${x.toward}, vía ${x.track}` : tr`Ascensor averiado`))]) {
          const n = el('div', 'notice');
          n.innerHTML = warn;
          n.append(el('span', '', t));
          box.append(n);
        }
        const wheels = data.stations.get(s.id)?.[1];
        const all = String(s.lines ?? '').split(/,\s*/).filter(Boolean).every((l) => data.list.lines[l] === 'todos');
        box.append(el('p', '', UNSURE.has(s.id) ? tr`Renfe da datos contradictorios: su plano la marca como accesible y su horario no.`
          : wheels === '2' ? tr`Según Renfe, esta estación no es accesible.` : wheels !== '1' ? tr`No hay datos de accesibilidad de esta estación.`
            : now?.length ? tr`En condiciones normales, Renfe da esta estación por accesible.` : tr`Según Renfe, esta estación es accesible.`));
        if (wheels === '1' && !all) box.append(el('p', '', tr`No todos los trenes que paran aquí lo son.`));
        if (!now) box.append(el('p', 'muted', tr`No se ha podido comprobar si hay ascensores averiados.`));
      }).catch(() => box.append(el('p', '', tr`No se han podido cargar los datos de accesibilidad.`)));
      return [box];
    }
    Promise.all([json('accesos.json'), brokenLifts(s.id)]).then(([all, faults]) => {
      const data = all[s.id];
      if (!data) { box.append(el('p', '', tr`No hay datos de accesibilidad de esta estación.`)); return; }
      const doors = [...data.doors].sort((a, b) => ORDER.indexOf(a[2]) - ORDER.indexOf(b[2]));
      const has = (...kinds) => doors.some((d) => kinds.includes(d[2]));
      if (faults?.length) { tag.hidden = false; tag.textContent = faults.length > 1 ? tr`${faults.length} averías` : tr`Avería`; }
      for (const t of faults ?? []) {
        const n = el('div', 'notice');
        n.innerHTML = warn;
        n.append(el('span', '', t));
        box.append(n);
      }
      box.append(el('p', '', tr`Recorrido adaptado hasta el andén, según Metrovalencia.`), el('p', '', onTrain(data.platform)));
      if (s.id === '20') box.append(el('p', '', tr`Algunos trenes que empiezan o acaban aquí pueden no ser accesibles. Lo indica la pantalla de la estación.`));
      if (faults === null) box.append(el('p', 'muted', tr`No se ha podido comprobar si hay ascensores averiados.`));
      const label = has('lift', 'maybe') ? tr`Ver dónde está el ascensor` : has('ramp') ? tr`Ver el acceso adaptado` : '';
      if (label) box.append(btn(label, () => openMap(s, doors, faults ?? []), 'go'));
      else box.append(el('p', 'muted', tr`No consta en qué punto de la calle está el acceso adaptado.`));
    }).catch(() => box.append(el('p', '', tr`No se han podido cargar los datos de accesibilidad.`)));
    return [box];
  };
}
