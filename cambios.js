// Lo que cuesta cambiar de línea y andar: tiempos reales por un lado e incomodidad por otro.
// La incomodidad solo sirve para elegir entre viajes; nunca se suma a la hora de llegada que se enseña.
// Los minutos que se pueden cambiar en los ajustes están en tiempos.js.
import { times, DEFAULTS } from './tiempos.js';
import { isBus } from './redes.js';

/**
 * Estaciones distintas entre las que se cambia andando, en minutos. Alacant se une con Xàtiva (260 m, algo más de 3 minutos,
 * abierto en diciembre de 2025) y con Bailén por pasillos que quedan fuera de los tornos.
 */
const WALKS = [['190', '71', 4], ['190', '108', 4], ['108', '71', 7], ['24', '108', 6]];
/** Las mismas, al paso elegido en los ajustes. */
export const walks = () => WALKS.map(([a, b, min]) => [a, b, Math.max(1, Math.round(min * DEFAULTS.pace / times.pace))]);

// Estaciones bajo tierra, según los túneles de OpenStreetMap (30-12-2026). Una nueva se añade a mano.
const UNDERGROUND = new Set('108 120 121 122 123 177 178 179 180 181 190 191 192 107 21 22 23 24 25 26 27 28 41 42 56 66 67 68 69 70 71 73 74 75 76 79'.split(' '));
const STREET = { 67: ['4', '6'] }; // líneas que paran en la calle aunque la estación sea subterránea: los tranvías en Benimaclet
export const underground = (net, id, line) => net === 'metro' && UNDERGROUND.has(id) && !STREET[id]?.includes(line);
/** La estación del aeropuerto está dentro de la terminal: `times.airport` cuenta todo, del andén a la terminal. Por eso no está en `UNDERGROUND`. */
export const AIRPORT = { id: '182', reach: 300, lat: 39.492367, lon: -0.474919 };
/** Minutos para entrar o salir de una estación. Es una estimación: Metrovalencia no publica este dato. */
export const gate = (net, id, line) => (net === 'tren' ? TRAIN_GATES[id]?.() ?? 0 : underground(net, id, line) ? times.gate : 0);
/** En Cercanías: el Cabanyal está bajo tierra y en la Estació del Nord hay que cruzar el vestíbulo. Son estimaciones. */
const TRAIN_GATES = { 65003: () => times.gate, 65000: () => 2 };
const NORTH = { id: '65000', min: 8 }; // lo que pide Renfe para cambiar de tren en la Estació del Nord (transfers.txt)
/** Minutos entre dos trenes de Cercanías en la misma estación. Fuera de la Estació del Nord, Renfe no da el dato: como cambiar de piso en el metro. */
export const trainChange = (id) => (id === NORTH.id ? NORTH.min : times.otherFloor);

/**
 * Estaciones con andenes en dos pisos: las líneas de uno de ellos; las demás paran en el otro. Según OpenStreetMap (30-12-2026).
 * En las otras subterráneas consta un solo piso. Xàtiva tiene dos, pero uno por sentido: seguir en el mismo sentido no cambia de piso.
 */
const FLOOR = { 25: ['1', '2'], 67: ['4', '6'] };
/** Minutos entre bajar de un tren y subir a otro en la misma estación: más si es en otro piso. Es una estimación. */
export const changeMinutes = (id, a, b) => (FLOOR[id] && FLOOR[id].includes(a) !== FLOOR[id].includes(b) ? times.otherFloor : times.sameFloor);

const MISS = 0.2; // parte que cuenta de lo que se tardaría de más si se pierde el enlace
/** Minutos de viaje más que se aceptan por ahorrarse un cambio: menos si el otro tren para en la misma vía. */
export const changeCost = (same) => (same ? times.sameTrack : times.change);
/**
 * Incomodidad de un viaje, en minutos. Andar ya cuenta en la hora de llegada y aquí vuelve a contar: de entrada, el doble que ir sentado.
 * Al cambiar entre metro, bus y tren, o entre buses, siempre se va por la calle: ese rato solo cuenta en la hora de llegada.
 */
export function burden(p) {
  const rides = p.legs.filter((l) => l.mode !== 'walk');
  return p.legs.reduce((t, l, i) => t + (l.mode === 'walk' && !needed(p.legs[i - 1], p.legs[i + 1]) ? l.min * times.onFoot : 0), 0)
    + rides.slice(1).reduce((t, l) => t + changeCost(l.same), 0) + MISS * (p.risk ?? 0);
}
const needed = (a, b) => !!a && !!b && (a.mode !== 'metro' || b.mode !== 'metro');
/** Dónde se cambia: la estación o parada en la que se baja; entre el bus y otro medio, la estación. `nameOf` da el nombre de un extremo ('from' o 'to'). */
export function changesAt(p, nameOf = (l, side) => l[`${side}Name`]) {
  const rides = p.legs.filter((l) => l.mode !== 'walk');
  return rides.slice(1).map((l, i) => (isBus(rides[i].mode) && !isBus(l.mode) ? nameOf(l, 'from') : nameOf(rides[i], 'to')));
}
/** Si un viaje cambia de metro a metro en la estación preferida (`via`, su código). */
const changesIn = (p, via) => p.legs.some((l, i) => i && l.mode === 'metro' && l.fromId === via && p.legs[i - 1].mode === 'metro' && p.legs[i - 1].toId === via);
/** Los viajes que van delante si se prefiere cambiar en `via`: los que cambian ahí y, si los hay, los metros directos que no cuestan mucho más. */
export function preferred(plans, via) {
  const mine = new Set(via ? plans.filter((p) => changesIn(p, via)) : []);
  if (!mine.size) return mine;
  const cost = (p) => effort(p) - (p.legs.find((l) => l.mode !== 'walk').dep ?? 0) + (p.legs[0].mode === 'walk' ? p.legs[0].min : 0);
  const most = Math.min(...[...mine].map(cost)) + 10;
  for (const p of plans) if (p.legs.filter((l) => l.mode !== 'walk').length === 1 && p.legs.every((l) => !isBus(l.mode)) && cost(p) <= most) mine.add(p);
  return mine;
}
/** Los `n` primeros, con los preferidos delante y dejando sitio a los demás. */
export function preferredFirst(plans, via, n) {
  const mine = preferred(plans, via);
  const rest = plans.filter((p) => !mine.has(p));
  const first = plans.filter((p) => mine.has(p)).slice(0, Math.max(Math.ceil(n * 0.6), n - rest.length));
  return [...first, ...rest.slice(0, n - first.length)];
}
/** Para ordenar viajes: el menor es el que más conviene. */
export const effort = (p) => p.arrive + burden(p);
