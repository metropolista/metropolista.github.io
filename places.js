// Búsqueda de calles, direcciones y lugares del área de València.
// CartoCiudad (Instituto Geográfico Nacional) acierta más con los números de calle; Photon (OpenStreetMap), con los lugares por su nombre.
import { metres } from './planner.js';
import { AIRPORT } from './cambios.js';
import { tr } from './i18n.js';

const CARTO = 'https://www.cartociudad.es/geocoder/api/geocoder';
const PHOTON = 'https://photon.komoot.io/api/';
const CENTRE = { lat: 39.47, lon: -0.376 };
const REACH = 45000; // metros desde el centro: hasta donde llega la red de metro
const STREET = /^(calle|carrer|c\/|plaza|placa|pza|pl\.|avenida|avinguda|avda|av\.|paseo|passeig|gran via|camino|cami|ronda)(\s|$|(?<=[/.]))/;
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** El aeropuerto, en la terminal: los buscadores lo sitúan en medio de la pista. */
const landed = (at) => (metres(at, AIRPORT) < 1500 ? { lat: AIRPORT.lat, lon: AIRPORT.lon } : at);
const inside = (p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && metres(CENTRE, p) < REACH;
// CartoCiudad escribe las calles en mayúsculas.
const pretty = (t) => t.replaceAll('"', "'").replace(/\p{Lu}{3,}/gu, (w) => w[0] + w.slice(1).toLowerCase()).replace(/(?<=[ '])(de|del|la|el|els|les|los|las|l|d|i|y)(?=[ '])/gi, (w) => w.toLowerCase());

/* Direcciones con número: o se encuentra ese portal exacto, o no se da ninguno */
const WAYS = { // como los llama CartoCiudad: como los escribe la gente
  calle: 'calle|carrer|c/|c\\.|cl\\.', plaza: 'plaza|plaça|pza\\.?|pl\\.', avenida: 'avenida|avinguda|avda\\.?|avd\\.?|av\\.', paseo: 'paseo|passeig|pg\\.', 'gran via': 'gran v[ií]a|g\\.? ?v\\.',
  camino: 'camino|cam[ií]', ronda: 'ronda', travesia: 'traves[ií]a|travessia', pasaje: 'pasaje|passatge', carretera: 'carretera|ctra\\.?',
};
const WAY = Object.values(WAYS).join('|');
const ADDRESS = new RegExp(`(?:^|[\\s,;:(-])(${WAY})(?:\\s+|(?<=[/.]))(.*?[^\\s,].*?)[\\s,]+(?:n[ºo°]?\\.? ?|n[uú]m(?:ero|\\.)? ?)?(\\d{1,4})(?![\\d]|\\s+de |\\s+d['’])(.*)$`, 'i');
const wayOf = (text) => Object.keys(WAYS).find((k) => new RegExp(`^(${WAYS[k]})$`, 'i').test(text.trim()) || norm(text).trim() === k);
const words = (text) => [...new Set(norm(text).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w && !['de', 'del', 'la', 'el', 'els', 'les', 'los', 'las', 'l', 'd', 'i', 'y'].includes(w)))].sort().join(' ');

/** En los portales del Ayuntamiento de València, CartoCiudad llama «Polígono» a los paseos: Neptuno, la Alameda. */
const named = (list) => (Array.isArray(list) ? list : []).map((a) => (/\.250_/.test(a.id) && /^POL[IÍ]GONO /.test(a.address) ? { ...a, tip_via: 'PASEO', address: a.address.replace(/^\S+/, 'PASEO') } : a));

/**
 * CartoCiudad mezcla los portales del Ayuntamiento con los del Catastro (su `id` lleva «.G46_»), que a veces están mal situados.
 * Fuera los repetidos del Catastro y los que caen lejos de sus números vecinos: Xàtiva 24 sale a 900 m de Xàtiva 22 y 26.
 */
function trusted(list) {
  const doors = list.filter((a) => a.type === 'portal' && Number(a.lat)).map((a) => ({
    a, n: Number(a.portalNumber), at: { lat: Number(a.lat), lon: Number(a.lng) }, second: /\.G\d+_/.test(a.id), street: `${words(a.address.split(',')[0].replace(/\s\d.*$/, ''))}|${a.muniCode}`,
  }));
  const bad = new Set(doors.filter((d) => {
    if (d.second && doors.some((x) => !x.second && x.street === d.street && x.n === d.n)) return true;
    const near = doors.filter((x) => x !== d && x.street === d.street && x.n !== d.n && Math.abs(x.n - d.n) <= 4).map((x) => metres(d.at, x.at));
    return near.length > 1 && Math.min(...near) > 300;
  }).map((d) => d.a));
  return list.filter((a) => !bad.has(a));
}

/** «Museo, C/ Colón 5, Torrent»: { label: 'Museo', way: 'calle', street: 'Colón', number: 5, town: 'Torrent', text }. Null si no hay calle y número. */
export function parseAddress(text) {
  const all = String(text ?? '').normalize('NFC').trim();
  const m = all.match(ADDRESS);
  if (!m || !words(m[2])) return null;
  // Tras el número puede venir el piso o el código postal; el municipio va al final y sin cifras.
  const rest = m[4].replace(/[()]/g, ',').split(',').map((t) => t.replace(/\b\d{5}\b/, '').trim())
    .filter((t) => t && !/\d/.test(t) && !/^(val[eè]ncia|españa|espanya|spain|comunitat valenciana|comunidad valenciana|bajo|baix|[a-z]|bis|piso|pis|puerta|porta|planta|esc.*|izq.*|dcha.*|dreta|esquerra)$/i.test(t));
  const place = all.slice(0, m.index).replace(/[\s,;:(-]+$/, '').trim();
  return { label: place, way: wayOf(m[1]), street: m[2].replace(/[\s,]+$/, ''), number: Number(m[3]), town: rest[0] ?? '', text: all.slice(m.index).replace(/^[\s,;:(-]+/, '').replace(/^([^(]*)\)$/, '$1') };
}

/**
 * El portal exacto de una dirección con calle y número: { place } o, si no está claro, { near: [direcciones parecidas] }.
 * Null si el texto no es una dirección con número. Falla si el buscador no responde.
 */
export async function findAddress(text) {
  const want = parseAddress(text);
  if (!want) return null;
  const got = await door(want);
  // «Paseo de Neptuno 2, Playa de las Arenas, 46011 València»: con código postal de la ciudad, lo de en medio es el barrio. El 46016 también es de Tavernes Blanques.
  return !got.place && want.town && /\b460(0[1-9]|1[0-57-9]|2[0-5])\b/.test(want.text) ? door({ ...want, town: '' }) : got;
}
async function door(want) {
  const ask = (way) => get(`${CARTO}/candidates`, { q: `${way}${want.street} ${want.number}, ${want.town || 'València'}`, limit: 25, countrycodes: 'es' });
  // Los paseos mal llamados «Polígono» solo salen todos si se pregunta sin «paseo».
  const answers = await Promise.all([ask(`${want.way} `), ...(want.way === 'paseo' ? [ask('')] : [])]);
  const found = [...new Map(answers.flatMap(named).map((a) => [a.id, a])).values()];
  const list = trusted(found).filter((a) => a.provinceCode === '46' && ['portal', 'callejero'].includes(a.type) && !a.address.includes('[')).map((a) => {
    const [name, ...rest] = pretty(a.address).split(/, | (?=\()/);
    const detail = rest.join(', ').replace(/[()]/g, '') || a.muni || '';
    const [, way = '', street = name, letter] = name.match(new RegExp(`^(${Object.keys(WAYS).join('|')})\\s+(.*?)(?:\\s+\\d+(\\s\\S{1,2})?)?$`, 'i')) ?? [];
    return { type: a.type, name, detail, way: wayOf(way), letter, second: /\.G\d+_/.test(a.id), streets: street.split('/').map(words), number: Number(a.portalNumber), lat: Number(a.lat), lon: Number(a.lng) };
  });
  const there = (a) => (want.town ? norm(a.detail).includes(norm(want.town)) : norm(a.detail) === 'valencia');
  // «Neptú / Neptuno», como lo escribe CartoCiudad, son los dos nombres de la misma calle.
  const asked = want.street.split('/').map(words).filter(Boolean);
  const all = list.filter((a) => a.type === 'portal' && a.number === want.number && a.way === want.way && asked.every((s) => a.streets.includes(s)) && there(a) && inside(a));
  // Si el Ayuntamiento y el Catastro lo sitúan distinto, vale el del Ayuntamiento.
  const doors = all.some((a) => !a.second) ? all.filter((a) => !a.second) : all;
  // Si solo existe con letra (24 A), es esa puerta.
  const exact = doors.some((a) => !a.letter) ? doors.filter((a) => !a.letter) : doors;
  // Dos portales distintos con la misma dirección: no se elige a ciegas.
  if (exact.length && exact.every((a) => metres(a, exact[0]) < 100)) {
    const { name, detail, lat, lon } = exact[0];
    return { want, place: { kind: 'place', id: `${lat.toFixed(6)},${lon.toFixed(6)}`, name, detail, lat, lon } };
  }
  return { want, near: [...new Set(list.map((a) => `${a.name}, ${a.detail}`))].slice(0, 5) };
}

/** Dirección que hay en unas coordenadas, o null. */
export async function addressAt({ lat, lon }) {
  const a = await get(`${CARTO}/reverseGeocode`, { lat, lon });
  if (!a?.address) return null;
  return `${pretty([a.tip_via, a.address, a.portalNumber || ''].filter(Boolean).join(' '))}, ${a.muni}`;
}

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
  const found = answers.flatMap((x) => named(x.value));
  // Si no se nombra un municipio, València va primero.
  const rank = (a) => (a.muni && a.muniCode !== '46250' && text.includes(norm(a.muni)) ? 0 : a.muniCode === '46250' ? 1 : 2);
  const kind = { portal: 0, callejero: 1, toponimo: 2, poblacion: 3 };
  // Los negocios vienen con su dirección entre corchetes; aquí estorban.
  return trusted(found).filter((a) => a.provinceCode === '46' && a.type in kind && !a.address.includes('['))
    .map((a) => ({ a, r: rank(a) })).sort((x, y) => x.r - y.r || (/\d/.test(q) ? kind[x.a.type] - kind[y.a.type] : 0)).map(({ a }) => {
      const spot = Number(a.lat) ? { lat: Number(a.lat), lon: Number(a.lng) } : null;
      const at = spot && norm(a.tip_via).startsWith('aerodrom') ? landed(spot) : spot;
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
    const spot = { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
    const at = p.osm_value === 'aerodrome' ? landed(spot) : spot;
    return { name: p.name || street, detail: [p.name && street, p.city || p.town || p.county].filter(Boolean).join(', '), town: p.city || p.town, at, locate: async () => at };
  }).filter((p) => p.name && inside(p.at));
}

/** Hasta seis sitios: { name, detail, locate() }. Falla solo si no responde ninguno de los dos buscadores. */
export async function searchPlaces(q) {
  // «Museo C/ Colón 5»: para el buscador de portales sobra lo de delante.
  const address = parseAddress(q);
  const [streets, sites, exact] = await Promise.allSettled([carto(address?.text ?? q), photon(q), findAddress(q)]);
  if (streets.status === 'rejected' && sites.status === 'rejected') throw streets.reason;
  const [a, b] = [streets.value ?? [], sites.value ?? []];
  const street = STREET.test(norm(address?.text ?? q));
  const order = street || /\d/.test(q) ? [...a.slice(0, 4), ...b, ...a.slice(4)] : [...b.slice(0, 4), ...a, ...b.slice(4)];
  // Una calle o plaza sin municipio es la de València; muchos pueblos tienen otra con el mismo nombre.
  const ours = (p) => /^val[eè]ncia$/i.test(p.town ?? '');
  // «Calle Sueca» está en València; «Calle Mayor, Sueca», en Sueca.
  const wanted = norm(address?.text ?? q).replace(STREET, ' ').replace(/^(\s|de |del |la |el |els |les |los |las |l'|d')+/, '').replace(/[\d,\s]+/g, ' ').trim();
  const rank = (p) => (ours(p) ? 1 : p.town && wanted !== norm(p.town) && wanted.includes(norm(p.town)) ? 2 : 0);
  if (street) order.sort((x, y) => rank(y) - rank(x));
  const door = exact.value?.place; // el portal pedido, si existe, siempre el primero
  if (door) order.unshift({ name: door.name, detail: door.detail, at: door, locate: async () => door });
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
