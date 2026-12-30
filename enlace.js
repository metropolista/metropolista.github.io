// Enlace para guardar de una vez lugares, trayectos y paradas: #/guardar/<partes>/<control>.
// Lo prepara el conector (api/mcp.mjs) y lo abre la app (guardar.js). Todo va detrás de «#», que el navegador no envía a ningún servidor.
//   l:lat:lon:nombre:dirección   lugar para «Mis lugares»
//   p:lat:lon:nombre:dirección   sitio que solo usa un trayecto
//   t:origen:destino:medio       cada extremo es la posición de un sitio en el enlace (0, 1…) o una parada (m71, b2221)
//   s:m71,b2221                  paradas favoritas
// El control descarta enlaces cortados o mal copiados: una cifra cambiada llevaría a otra calle.
const NETS = { m: 'metro', b: 'bus' };
const MODES = ['both', 'metro', 'bus', 'access'];
// Fuera también los paréntesis y comillas, que rompen los enlaces en Markdown.
const pack = (s) => encodeURIComponent(s).replace(/[()'!*~_]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replaceAll('%20', '+');
const unpack = (s) => decodeURIComponent(s.replaceAll('+', ' '));
const stopCode = (s) => `${s.kind[0]}${s.id}`;
function control(parts) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(parts.map((p) => p.split(':').map(unpack).join('\n')).join('\n\n'))) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(36).padStart(7, '0');
}

/** `places`: [{ lat, lon, name, detail, save }]. `trips`: [{ from, to, mode }], con un sitio de `places` o una parada en cada extremo. `stops`: [{ kind, id }]. */
export function writeLink({ places, trips, stops }) {
  const end = (s) => (places.includes(s) ? places.indexOf(s) : stopCode(s));
  const parts = [
    ...places.map((p) => [p.save ? 'l' : 'p', p.lat.toFixed(6), p.lon.toFixed(6), pack(p.name), pack(p.detail)].join(':')),
    ...trips.map((t) => ['t', end(t.from), end(t.to), t.mode].join(':')),
    ...(stops.length ? [`s:${stops.map(stopCode).join(',')}`] : []),
  ];
  return `#/guardar/${[...parts, control(parts)].join('/')}`;
}

/** Lo contrario: { places, trips, stops }, con las paradas como { kind, id }. Null si el enlace no está entero. */
export function readLink(hash) {
  try {
    const parts = hash.replace(/^#\/guardar\//, '').split('/');
    const mark = parts.pop();
    if (!parts.length || control(parts) !== mark) return null;
    const out = { places: [], trips: [], stops: [] };
    const stop = (code) => {
      const [, net, id] = code.match(/^([mb])(\d+)$/);
      return { kind: NETS[net], id };
    };
    const end = (code) => {
      const s = /^\d+$/.test(code) ? out.places[code] : stop(code);
      if (!s) throw new Error('Falta un extremo');
      return s;
    };
    for (const part of parts) {
      const [type, a, b, c, d] = part.split(':');
      if (type === 'l' || type === 'p') {
        const [lat, lon, name, detail] = [Number(a), Number(b), unpack(c).trim().slice(0, 60), unpack(d).trim().slice(0, 160)];
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || !name || !detail) return null;
        out.places.push({ kind: 'place', id: `${lat.toFixed(6)},${lon.toFixed(6)}`, name, detail, lat, lon, save: type === 'l' });
      } else if (type === 't') out.trips.push({ from: end(a), to: end(b), mode: MODES.includes(c) ? c : 'both' });
      else if (type === 's') out.stops.push(...a.split(',').map(stop));
    }
    return out;
  } catch { return null; }
}
