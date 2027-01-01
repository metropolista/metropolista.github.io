// Busca huecos grandes en el horario guardado de cada red, sin conexión: node scripts/completo.mjs
// Que el fichero llegue y se lea no quiere decir que esté entero: en enero de 2027 faltaban 27 líneas de MetroBus que sí circulaban.
// Termina con error si falta mucho; lo pequeño (una línea de temporada que acaba) queda como aviso en la ejecución.
import fs from 'node:fs';
import { KINDS } from '../redes.js';
import { addDays, valenciaNow } from '../timetable.js';

const root = new URL('../horarios/', import.meta.url);
const read = (path) => JSON.parse(fs.readFileSync(new URL(path, root), 'utf8'));
const { date: today } = valenciaNow();
const AREA = { lat: [38.6, 40.6], lon: [-1.6, 0.6] };
let bad = 0;
const fail = (...x) => { bad++; console.log('::error::', ...x); };
const warn = (...x) => console.log('::warning::', ...x);

for (const net of KINDS) {
  const { days, guess = {} } = read(`${net}/dias.json`);
  const stops = read(`${net}/paradas.json`);
  const trips = new Map(); // tipo de día: { línea: viajes }
  const ids = new Set(stops.map((s) => s[0]));
  let odd = 0;
  for (const kind of new Set(Object.values(days))) {
    const count = new Map();
    const { stops: used, routes } = read(`${net}/viajes-${kind}.json`);
    if (used.some((id) => !ids.has(id))) fail(net, kind, 'viajes con paradas que no están en el listado');
    for (const [line, , , shapes, starts] of routes) {
      count.set(line, (count.get(line) ?? 0) + starts.length / 2);
      // Una hora entre dos paradas solo la hace el tren.
      odd += shapes.filter((hops) => hops.some((h) => h < 0 || h > (net === 'tren' ? 90 : 60))).length;
    }
    trips.set(kind, count);
  }
  if (odd) warn(net, odd, 'recorridos con saltos raros de hora');
  const far = stops.filter(([, , , lat, lon]) => !(lat > AREA.lat[0] && lat < AREA.lat[1] && lon > AREA.lon[0] && lon < AREA.lon[1]));
  if (far.length) fail(net, far.length, 'paradas fuera de la zona:', far.slice(0, 3).map((s) => s[1]).join(', '));
  const broken = stops.filter(([id]) => { const { byDay } = read(`${net}/${id}.json`); return Object.values(days).some((k) => !(k in byDay)); });
  if (broken.length) fail(net, broken.length, 'paradas con un horario de otra versión');

  const total = (d) => [...trips.get(days[d]).values()].reduce((a, b) => a + b, 0);
  const span = (from, n) => Array.from({ length: n }, (_, i) => addDays(today, from + i)).filter((d) => d in days);
  // Líneas que circulaban estos días y dejan de salir en los diez siguientes.
  const ran = (list) => new Set(list.flatMap((d) => [...trips.get(days[d]).keys()]));
  const all = new Set([...trips.values()].flatMap((c) => [...c.keys()]));
  const next = ran(span(0, 10));
  const gone = [...ran(span(-11, 11))].filter((l) => !next.has(l)).sort();
  // Días con muchísimo menos servicio que el más flojo de los demás.
  const totals = Object.keys(days).map(total).sort((a, b) => a - b);
  const usual = totals[Math.floor(totals.length / 2)];
  const poor = span(0, 10).filter((d) => total(d) < usual * 0.25);
  (gone.length > Math.max(3, all.size * 0.1) ? fail : gone.length ? warn : () => {})(net, 'líneas que dejan de salir:', gone.join(', '));
  if (poor.length) fail(net, 'días casi sin servicio:', poor.join(', '));
  console.log(`${net}: ${stops.length} paradas, ${all.size} líneas, hoy ${today in days ? total(today) : 'sin'} viajes, hasta ${Object.keys(days).sort().at(-1)}${Object.keys(guess).length ? `, ${Object.keys(guess).length} líneas con horario de antes` : ''}`);
}
console.log(bad ? `${bad} fallos` : 'Horarios completos');
process.exit(bad ? 1 : 0);
