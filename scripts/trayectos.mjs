// Comprueba los cambios de los trayectos con el horario publicado: node scripts/trayectos.mjs
import fs from 'node:fs';
import { planCombined } from '../combine.js';
import { effort, changeMinutes, preferred } from '../cambios.js';
import { valenciaNow } from '../timetable.js';
import { changeState } from '../follow.js';
import { parseNotices, parseTrains } from '../api/tren.mjs';
import { liveOf } from '../tren.js';

const root = new URL('../', import.meta.url);
globalThis.fetch = async (path) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(new URL(path, root), 'utf8')) });
const stops = JSON.parse(fs.readFileSync(new URL('horarios/metro/paradas.json', root), 'utf8')).map(([id, name, , lat, lon]) => ({ kind: 'metro', id, name, lat, lon }));
const at = (name) => stops.find((s) => s.name === name);
// Trayectos con un cambio cómodo dentro de una estación: nunca deben proponer salir a la calle.
const INSIDE = [['Machado', 'Patraix'], ['Patraix', 'Machado'], ['Facultats - Manuel Broseta', 'Jesús'], ['Jesús', 'Facultats - Manuel Broseta'], ['Mislata', 'Safranar'], ['Campanar', 'Amistat']];
// Aquí no hay más remedio que ir andando de una estación a otra.
const OUTSIDE = [['Campanar', 'Oceanogràfic'], ['Mislata', 'Moreres']];
const outside = (p) => p.legs.slice(1, -1).some((l) => l.mode === 'walk');
// Cambios de piso y en el mismo piso: siempre con el tiempo que pide la estación.
const tight = (p) => p.legs.some((l, i) => {
  const a = p.legs[i - 1];
  return a && a.mode === 'metro' && l.mode === 'metro' && l.dep - a.dep - a.min < changeMinutes(l.fromId, a.line, l.line);
});
const { date } = valenciaNow();
let bad = 0;
const fail = (...x) => { bad++; console.error('Mal:', ...x); };
for (const [pairs, street] of [[INSIDE, false], [OUTSIDE, true]]) for (const [a, b] of pairs) for (const minute of [480, 603, 850, 1037, 1200]) {
  const plans = await planCombined(at(a), at(b), stops, ['metro'], { now: { date, minute }, live: false });
  const where = `${a} a ${b}, minuto ${minute}`;
  if (!plans.length) fail(where, 'sin viajes');
  else if (street ? !plans.some(outside) : plans.some(outside)) fail(where, street ? 'falta el cambio andando' : 'propone salir a la calle');
  if (plans.some(tight)) fail(where, 'cambio sin tiempo');
  if (plans.some((p, i) => i && effort(p) < effort(plans[i - 1]))) fail(where, 'desordenados');
}
// Con un transbordo preferido, ese va delante y no quita los demás.
for (const [a, b] of [['Patraix', 'Facultats - Manuel Broseta'], ['Facultats - Manuel Broseta', 'Patraix']]) for (const minute of [603, 850, 1037]) {
  const via = at('Colón').id;
  const plans = await planCombined(at(a), at(b), stops, ['metro'], { now: { date, minute }, live: false, via });
  const mine = preferred(plans, via);
  const where = `${a} a ${b} por Colón, minuto ${minute}`;
  if (!mine.has(plans[0])) fail(where, 'no sale primero');
  if (mine.size === plans.length) fail(where, 'faltan las otras opciones');
  if (plans.some((p, i) => i && mine.has(p) && !mine.has(plans[i - 1]))) fail(where, 'mezclados');
}
// Del andén del aeropuerto a la terminal, 3 minutos en total y en los dos sentidos.
const terminal = { kind: 'place', id: 't', name: 'Terminal', lat: 39.4915, lon: -0.4735 };
for (const [a, b] of [[terminal, at('Colón')], [at('Colón'), terminal]]) {
  const p = (await planCombined(a, b, stops, ['metro'], { now: { date, minute: 603 }, live: false }))[0];
  const foot = p?.legs.filter((l) => l.mode === 'walk').reduce((t, l) => t + l.min, 0);
  if (foot !== 3) fail(`${a.name} a ${b.name}`, foot, 'min andando');
}
// A mitad de viaje, al perder un transbordo: lo del mismo andén vale enseguida; para otro andén hace falta el tiempo del cambio.
for (const minute of [603, 850, 1130]) for (const next of ['metro:22', null]) {
  const hub = at('Àngel Guimerà');
  const plans = await planCombined(hub, at('Marítim'), stops, ['metro'], { now: { date, minute }, live: false, here: { wait: 1, line: next ? '5' : '1', next } });
  const least = next ? 1 : 1 + changeMinutes(hub.id, '1', '5');
  if (!plans.length || plans.some((p) => p.legs[0].mode !== 'walk' && p.legs[0].dep < least)) fail('Seguir desde Àngel Guimerà, minuto', minute, next);
}
// Cuándo se da por perdido. Un trayecto con cambio en B a las 10 (minutos) y llegada a C.
const M = 60000;
const node = (key, arr, dep, wait, mode) => ({ key, name: key, arr: arr * M, dep: dep * M, wait, edge: mode && { mode, line: '1' } });
const nodes = [node('metro:a', 0, 0, true, 'metro'), node('metro:b', 5, 10, true, 'metro'), node('metro:c', 20, 20, false, null)];
const kind = (now, anchor, by, sure = false, more = {}) => { const s = changeState({ nodes, by, anchor: { f: 0, ...anchor, at: anchor.at * M }, ...more }, now * M, sure); return s && `${s.kind} ${s.j}`; };
for (const [what, got, want] of [
  ['sin ubicación, antes', kind(9, { i: 0, at: 0 }, 'time'), null],
  ['sin ubicación, después: solo pregunta', kind(12, { i: 0, at: 0 }, 'time'), 'ask 1'],
  ['última posición antes de salir: solo pregunta', kind(12, { i: 1, at: 9 }, 'gps'), 'ask 1'],
  ['ubicación precisa en la estación después', kind(12, { i: 1, at: 12 }, 'gps', true), 'missed 1'],
  ['ubicación precisa, recién salido', kind(11, { i: 1, at: 11 }, 'gps', true), null],
  ['ubicación precisa, ya en el segundo', kind(12, { i: 1, f: 0.3, at: 12 }, 'gps', true), null],
  ['va a llegar tarde', kind(8, { i: 0, f: 0.2, at: 8 }, 'gps', true), 'late 1'],
  ['dice que lo ha perdido', kind(11, { i: 1, at: 11 }, 'tap', false, { lost: 1 }), 'missed 1'],
  ['dice que lo ha cogido', kind(12, { i: 1, at: 12 }, 'gps', true, { took: 1 }), null],
]) if (got !== want) fail(what, got);
// Cercanías: solo en tren, metro y tren, y un viaje de metro que no debe cambiar por tener trenes.
const every = ['metro', 'bus', 'tren'].flatMap((kind) => JSON.parse(fs.readFileSync(new URL(`horarios/${kind}/paradas.json`, root), 'utf8')).map(([id, name, , lat, lon]) => ({ kind, id, name, lat, lon })));
const rail = (id) => every.find((s) => s.kind === 'tren' && s.id === id);
for (const [a, b, nets, modes] of [[rail('64200'), rail('65200'), ['metro', 'tren'], 'tren'], [at('Patraix'), rail('64200'), ['metro', 'tren'], 'metro,tren'], [rail('69110'), at('Facultats - Manuel Broseta'), ['metro', 'bus', 'tren'], 'tren'], [at('Patraix'), at('Marítim'), ['metro', 'bus', 'tren'], 'metro']]) for (const minute of [600, 1020]) {
  const plans = await planCombined(a, b, every, nets, { now: { date, minute }, live: false });
  const where = `${a.name} a ${b.name}, minuto ${minute}`;
  if (!plans.length) { fail(where, 'sin viajes'); continue; }
  for (const mode of modes.split(',')) if (!plans[0].legs.some((l) => l.mode === mode)) fail(where, 'falta', mode);
  const change = (p) => p.legs.some((l, i) => i && l.mode === 'tren' && p.legs[i - 1].mode === 'tren' && l.fromName === 'València-Estació del Nord' && l.dep - p.legs[i - 1].dep - p.legs[i - 1].min < 8);
  if (plans.some(change)) fail(where, 'cambio de tren sin tiempo');
}
// El directo de Renfe: el tren por su número, el día de servicio, la vía y los cancelados.
const entity = (tripId, more) => ({ tripUpdate: { trip: { tripId, startDate: '20270101', ...more.trip }, stopTimeUpdate: more.next } });
const [late, gone, ...others] = parseTrains(
  { entity: [entity('4065V24334C6', { next: [{ stopId: '65003', arrival: { time: '1798844700' } }] }), entity('4065V24336C6', { trip: { scheduleRelationship: 'CANCELED' } }), entity('1065V24334C6', { next: [{ stopId: '1' }] })] },
  { entity: [{ vehicle: { trip: { tripId: '4065V24334C6' }, vehicle: { label: 'C6-24334-PLATF.(3)' }, stopId: '65000' } }] },
);
if (others.length || late?.num !== '24334' || late.date !== '2027-01-01' || late.at !== 1445 || late.platform?.name !== '3' || !gone?.cancelled) fail('directo de Cercanías', late, gone, others);
if (liveOf(late, ['65000', '65002', '65003'], 1420, [0, 8, 20])?.late !== 5 || liveOf(late, ['65000'], 1420, [0]) !== null || !liveOf(gone, [], 0, []).cancelled) fail('retraso de Cercanías');
const news = (routeId, start) => ({ alert: { activePeriod: [{ start }], informedEntity: [{ routeId }], descriptionText: { translation: [{ text: 'Uno.' }, { text: 'Un.' }] } } });
if (JSON.stringify(parseNotices({ entity: [news('40T0001C1', 999000), news('10T0001C1', 999000), news('40T0001C2', 1)] }, 10 ** 7)) !== '[]' || parseNotices({ entity: [news('40T0001C1', 999000)] }, 10 ** 6)[0]?.text.ca !== 'Un.') fail('avisos de Cercanías');
console.log(bad ? `${bad} fallos` : 'Trayectos correctos');
process.exit(bad ? 1 : 0);
