// Enlace a Google Maps con la ruta de un tramo a pie. Google no recibe nada hasta que se pulsa.
import { tr } from './i18n.js';

/**
 * Punto exacto al que se manda a la persona. `s`: { kind, id, lat, lon }, una parada o un sitio.
 * Aquí se puede cambiar el centro de una estación por uno de sus accesos (accesos.json).
 */
const pointOf = (s) => ({ lat: s.lat, lon: s.lon });
const has = (s) => Number.isFinite(s?.lat) && Number.isFinite(s?.lon);
const text = (p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;

/** Sin `from`, o si es la ubicación de la persona, Maps sale de donde esté el móvil. Devuelve null si no se sabe a dónde ir. */
export function walkLink(from, to, name) {
  if (!has(to) || (from && !from.here && !has(from))) return null;
  const query = new URLSearchParams({ api: 1, ...(from && !from.here ? { origin: text(pointOf(from)) } : {}), destination: text(pointOf(to)), travelmode: 'walking' });
  const a = document.createElement('a');
  Object.assign(a, { className: 'maps', href: `https://www.google.com/maps/dir/?${query}`, target: '_blank', rel: 'noopener noreferrer', textContent: tr`Ver en Maps` });
  a.setAttribute('aria-label', tr`Ver en Maps la ruta andando hasta ${name}`);
  return a;
}
