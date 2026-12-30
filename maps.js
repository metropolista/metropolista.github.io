// Enlace a Google Maps con la ruta de un tramo a pie. Google no recibe nada hasta que se pulsa.
import { doorOf } from './access.js';
import { tr } from './i18n.js';

const has = (s) => Number.isFinite(s?.lat) && Number.isFinite(s?.lon);
const text = (p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;

/**
 * Sin `from`, o si es la ubicación de la persona, Maps sale de donde esté el móvil. Devuelve null si no se sabe a dónde ir.
 * Con `access`, las estaciones se cambian por su acceso con ascensor y se dice a cuál va; `near` es desde dónde se llega cuando no hay `from`. */
export function walkLink(from, to, name, access = false, near = from) {
  if (!has(to) || (from && !from.here && !has(from))) return null;
  const [start, goal] = access ? [from && !from.here ? doorOf(from, to) : null, doorOf(to, near)] : [];
  const query = new URLSearchParams({ api: 1, ...(from && !from.here ? { origin: text(start ?? from) } : {}), destination: text(goal ?? to), travelmode: 'walking' });
  const a = document.createElement('a');
  Object.assign(a, { className: 'maps', href: `https://www.google.com/maps/dir/?${query}`, target: '_blank', rel: 'noopener noreferrer', textContent: tr`Ver en Maps` });
  a.setAttribute('aria-label', tr`Ver en Maps la ruta andando hasta ${name}`);
  if (!start && !goal) return a;
  const box = document.createElement('span');
  box.className = 'mapsBox';
  const note = document.createElement('small');
  note.textContent = [start?.note, goal?.note].filter(Boolean).join(' ');
  box.append(a, note);
  return box;
}
