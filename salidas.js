// Por qué salida salir del metro según a dónde se va después andando, y por cuál entrar según de dónde se viene.
// salidas.json lo genera scripts/salidas.py: [latitud, longitud, nombre], con el nombre vacío si no consta o es ambiguo.
import { json } from './timetable.js';
import { metres } from './planner.js';
import { tr } from './i18n.js';
import { closeOutside } from './dialog.js';
import { mapStyle } from './near.js';

const TIE = 25; // metros: con menos diferencia no se sabe cuál conviene, porque se mide en línea recta
let all = {};
/** No falla ni hace esperar más de un segundo: sin salidas, el trayecto sale igual. */
export const exitsReady = Promise.race([json('salidas.json').then((x) => { all = x; }, () => {}), new Promise((ok) => { setTimeout(ok, 1000); })]);

const sorted = (id, to) => (all[id] ?? []).map(([lat, lon, name]) => ({ lat, lon, name: name.replaceAll('C/ ', 'C/\u00a0'), m: metres(to, { lat, lon }) })).sort((a, b) => a.m - b.m);
const placed = (to) => Number.isFinite(to?.lat) && Number.isFinite(to?.lon);

/** { names, lat, lon }: la salida de la estación `id` más cercana a `to`, o las dos si casi empatan. null si no se sabe cuál es o cómo se llama. */
export function exitFor(id, to) {
  if (!placed(to)) return null;
  const exits = sorted(id, to);
  const names = [...new Set(exits.filter((e) => e.m - exits[0].m < TIE).map((e) => e.name))];
  return !names.length || names.length > 2 || names.includes('') ? null : { names, lat: exits[0].lat, lon: exits[0].lon };
}

/** «Sal por C/ Tal» o «Entra por C/ Tal»; con dos, cualquiera de ellas. */
export function doorText(entering, one, other) {
  if (entering) return other ? tr`Entra por ${one} o ${other}` : tr`Entra por ${one}`;
  return other ? tr`Sal por ${one} o ${other}` : tr`Sal por ${one}`;
}

/** Para enseñarlas en el mapa cuando no tienen nombre: todas, con `near` en la más cercana y las que casi empatan. null si no hay ninguna mejor que otra. */
export function exitsToShow(id, to) {
  if (!placed(to)) return null;
  const exits = sorted(id, to).map((e, i, l) => ({ ...e, near: e.m - l[0].m < TIE }));
  return exits.some((e) => !e.near) ? exits : null;
}

const PIN = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 1C5.900 1 1 5.900 1 12c0 7.800 11 19 11 19s11-11.200 11-19C23 5.900 18.100 1 12 1z"/><circle cx="12" cy="12" r="4"/></svg>';
/** Ventana con el mapa de las salidas de la estación y el destino; con `entering`, de las entradas y el origen. */
export async function openExits({ el, btn }, station, to, where, exits, entering = false) {
  const title = entering ? tr`Entradas de ${station.name}` : tr`Salidas de ${station.name}`;
  const spot = entering ? 'start' : 'goal';
  const dialog = el('dialog', 'days access');
  dialog.setAttribute('aria-label', title);
  const box = el('div', 'accessMap');
  const by = el('p', 'muted accessBy');
  by.innerHTML = `${entering ? tr`Entradas y mapa:` : tr`Salidas y mapa:`} <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://openfreemap.org">OpenFreeMap</a>, © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>`;
  const sign = (cls) => {
    const i = el('i', cls === 'goal' ? 'goalPin' : `exitDot ${cls}`);
    if (cls === 'goal') i.innerHTML = PIN;
    return i;
  };
  const key = (cls, text) => el('li', '', sign(cls), text);
  dialog.append(el('h2', '', title), box, by,
    el('ul', 'exitKey', key('near', exits.filter((e) => e.near).length > 1 ? tr`Las más cercanas` : tr`La más cercana`), key('', entering ? tr`Otras entradas` : tr`Otras salidas`), key(spot, where)),
    btn(tr`Cerrar`, () => dialog.close()));
  closeOutside(dialog);
  let map = null;
  dialog.onclose = () => { map?.remove(); dialog.remove(); };
  document.body.append(dialog);
  dialog.showModal();
  try {
    const lib = await import('./vendor/maplibre/maplibre-gl.mjs');
    if (!dialog.open) return;
    map = new lib.Map({ container: box, style: mapStyle(document.documentElement.dataset.theme === 'light'), center: [station.lon, station.lat], zoom: 16, minZoom: 13, maxZoom: 19, dragRotate: false, pitchWithRotate: false, attributionControl: false });
    map.touchZoomRotate.disableRotation();
    const bounds = new lib.LngLatBounds();
    const pin = (cls, p) => { new lib.Marker({ element: sign(cls), anchor: cls === 'goal' ? 'bottom' : 'center' }).setLngLat([p.lon, p.lat]).addTo(map); bounds.extend([p.lon, p.lat]); };
    pin(spot, to);
    [...exits].reverse().forEach((e) => pin(e.near ? 'near' : '', e)); // la mejor, por encima
    map.fitBounds(bounds, { padding: 40, maxZoom: 17.5, animate: false });
  } catch { by.textContent = tr`No se ha podido cargar el mapa.`; box.hidden = true; }
}
