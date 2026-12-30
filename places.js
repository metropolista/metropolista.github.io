// Búsqueda de calles, direcciones y lugares del área de València.
// CartoCiudad (Instituto Geográfico Nacional) acierta más con los números de calle; Photon (OpenStreetMap), con los lugares por su nombre.
import { metres } from './planner.js';
import { tr } from './i18n.js';

const CARTO = 'https://www.cartociudad.es/geocoder/api/geocoder';
const PHOTON = 'https://photon.komoot.io/api/';
const CENTRE = { lat: 39.47, lon: -0.376 };
const REACH = 45000; // metros desde el centro: hasta donde llega la red de metro
const STREET = /^(calle|carrer|c\/|plaza|placa|pza|pl\.|avenida|avinguda|avda|av\.|paseo|passeig|gran via|camino|cami|ronda)(\s|$|(?<=[/.]))/;
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const inside = (p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && metres(CENTRE, p) < REACH;
// CartoCiudad escribe las calles en mayúsculas.
const pretty = (t) => t.replace(/\p{Lu}{3,}/gu, (w) => w[0] + w.slice(1).toLowerCase());

async function get(url, params) {
  const r = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function carto(q) {
  const text = norm(q);
  const ask = (t) => get(`${CARTO}/candidates`, { q: t, limit: 25, countrycodes: 'es' });
  // Sin el municipio, a veces no devuelve las calles de València.
  const answers = await Promise.allSettled([...(text.includes('valencia') ? [] : [ask(`${q}, València`)]), ask(q)]);
  if (answers.every((x) => x.status === 'rejected')) throw answers[0].reason;
  const found = answers.flatMap((x) => (Array.isArray(x.value) ? x.value : []));
  // Si no se nombra un municipio, València va primero.
  const rank = (a) => (a.muni && a.muniCode !== '46250' && text.includes(norm(a.muni)) ? 0 : a.muniCode === '46250' ? 1 : 2);
  const kind = { portal: 0, callejero: 1, toponimo: 2, poblacion: 3 };
  // Los negocios vienen con su dirección entre corchetes; aquí estorban.
  return found.filter((a) => a.provinceCode === '46' && a.type in kind && !a.address.includes('['))
    .map((a) => ({ a, r: rank(a) })).sort((x, y) => x.r - y.r || (/\d/.test(q) ? kind[x.a.type] - kind[y.a.type] : 0)).map(({ a }) => {
      const at = Number(a.lat) ? { lat: Number(a.lat), lon: Number(a.lng) } : null;
      const [name, ...rest] = pretty(a.address).split(/, | (?=\()/);
      return {
        name, detail: rest.join(', ').replace(/[()]/g, '') || a.muni || '', town: a.muni, at,
        locate: async () => {
          if (at) return at;
          const f = await get(`${CARTO}/find`, { q: a.address, id: a.id, type: a.type });
          return { lat: Number(f.lat), lon: Number(f.lng) };
        },
      };
    }).filter((p) => !p.at || inside(p.at));
}

async function photon(q) {
  const { features } = await get(PHOTON, { q, limit: 10, ...CENTRE, bbox: '-0.95,39.0,-0.15,39.85' });
  return features.filter((f) => !['bus_stop', 'platform', 'stop_position', 'station', 'tram_stop', 'subway_entrance'].includes(f.properties.osm_value)).map((f) => {
    const p = f.properties;
    const street = [p.street, p.housenumber].filter(Boolean).join(' ');
    const at = { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
    return { name: p.name || street, detail: [p.name && street, p.city || p.town || p.county].filter(Boolean).join(', '), town: p.city || p.town, at, locate: async () => at };
  }).filter((p) => p.name && inside(p.at));
}

/** Hasta seis sitios: { name, detail, locate() }. Falla solo si no responde ninguno de los dos buscadores. */
export async function searchPlaces(q) {
  const [streets, sites] = await Promise.allSettled([carto(q), photon(q)]);
  if (streets.status === 'rejected' && sites.status === 'rejected') throw streets.reason;
  const [a, b] = [streets.value ?? [], sites.value ?? []];
  const street = STREET.test(norm(q));
  const order = street || /\d/.test(q) ? [...a.slice(0, 4), ...b, ...a.slice(4)] : [...b.slice(0, 4), ...a, ...b.slice(4)];
  // Una calle o plaza sin municipio es la de València; muchos pueblos tienen otra con el mismo nombre.
  const ours = (p) => /^val[eè]ncia$/i.test(p.town ?? '');
  // «Calle Sueca» está en València; «Calle Mayor, Sueca», en Sueca.
  const words = norm(q).replace(STREET, ' ').replace(/^(\s|de |del |la |el |els |les |los |las |l'|d')+/, '').trim();
  const rank = (p) => (ours(p) ? 1 : p.town && words !== norm(p.town) && words.includes(norm(p.town)) ? 2 : 0);
  if (street) order.sort((x, y) => rank(y) - rank(x));
  const kept = [];
  for (const p of order) {
    const same = (k) => (norm(k.name) === norm(p.name) && norm(k.detail) === norm(p.detail)) || (k.at && p.at && metres(k.at, p.at) < 15);
    if (!kept.some(same)) kept.push(p);
    if (kept.length === 6) break;
  }
  return kept;
}

export async function toPlace(p) {
  const at = await p.locate();
  if (!inside(at)) throw new Error('Fuera de la zona');
  return { kind: 'place', id: `${at.lat.toFixed(6)},${at.lon.toFixed(6)}`, name: p.name, detail: p.detail, lat: at.lat, lon: at.lon };
}

/** Posición actual. El mensaje de error se puede enseñar tal cual. */
export function whereAmI() {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) { no(new Error(tr`Este navegador no da la ubicación. Escribe una dirección.`)); return; }
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude: lat, longitude: lon } }) => ok({ kind: 'place', id: `${lat.toFixed(6)},${lon.toFixed(6)}`, name: tr`Mi ubicación`, here: true, lat, lon }),
      (e) => no(new Error(e.code === 1 ? tr`Sin permiso de ubicación. Puedes escribir una dirección.` : tr`No se ha podido saber dónde estás. Escribe una dirección.`)),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  });
}

/** Avisa con los resultados cuando se deja de escribir; descarta los que ya no tocan. */
export function placeSearch(onFound, onFail) {
  let timer = 0;
  let last = 0;
  return (q) => {
    clearTimeout(timer);
    const run = ++last;
    if (q.trim().length < 4) return;
    timer = setTimeout(() => searchPlaces(q.trim()).then((r) => { if (run === last) onFound(r); }, () => { if (run === last) onFail(); }), 350);
  };
}
