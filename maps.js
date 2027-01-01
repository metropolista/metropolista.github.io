// Enlace a la app de mapas elegida en ajustes con la ruta de un tramo a pie. Esa app no recibe nada hasta que se pulsa.
import { doorOf } from './access.js';
import { tr } from './i18n.js';

const has = (s) => Number.isFinite(s?.lat) && Number.isFinite(s?.lon);
const text = (p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;

// El iPad se presenta como un Mac, pero con pantalla táctil.
const APPLE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const ANDROID = /Android/.test(navigator.userAgent);
const KEY = 'mapas';
/** Apps entre las que se puede elegir en este aparato; la primera es la de siempre si no se elige. En un ordenador, solo Google. */
export const mapApps = APPLE ? ['apple', 'google'] : ANDROID ? ['google', 'otra'] : ['google'];
export function mapApp() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* almacenamiento bloqueado */ }
  return mapApps.includes(saved) ? saved : mapApps[0];
}

/** Dirección de la ruta andando de `from` a `to`; sin `from`, desde donde esté el móvil. */
function routeUrl(from, to) {
  const app = mapApp();
  // geo: lo abre la app que diga Android, pero solo admite un punto: ni la salida ni que se va andando.
  if (app === 'otra') return `geo:${text(to)}?q=${text(to)}`;
  if (app === 'apple') return `https://maps.apple.com/directions?${new URLSearchParams({ ...(from ? { source: text(from) } : {}), destination: text(to), mode: 'walking' })}`;
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: 1, ...(from ? { origin: text(from) } : {}), destination: text(to), travelmode: 'walking' })}`;
}

/**
 * Sin `from`, o si es la ubicación de la persona, Maps sale de donde esté el móvil. Devuelve null si no se sabe a dónde ir.
 * Con `access`, las estaciones se cambian por su acceso con ascensor y se dice a cuál va; `near` es desde dónde se llega cuando no hay `from`. */
export function walkLink(from, to, name, access = false, near = from) {
  if (!has(to) || (from && !from.here && !has(from))) return null;
  const [start, goal] = access ? [from && !from.here ? doorOf(from, to) : null, doorOf(to, near)] : [];
  const href = routeUrl(from && !from.here ? start ?? from : null, goal ?? to);
  const a = document.createElement('a');
  Object.assign(a, { className: 'maps', href, target: href.startsWith('geo:') ? '' : '_blank', rel: 'noopener noreferrer', textContent: tr`Camino en Maps` });
  a.setAttribute('aria-label', tr`Camino en Maps, andando hasta ${name}`);
  if (!start && !goal) return a;
  const box = document.createElement('span');
  box.className = 'mapsBox';
  const note = document.createElement('small');
  note.textContent = [start?.note, goal?.note].filter(Boolean).join(' ');
  box.append(a, note);
  return box;
}
