// Lo que cuesta cambiar de línea y andar: tiempos reales por un lado e incomodidad por otro.
// La incomodidad solo sirve para elegir entre viajes; nunca se suma a la hora de llegada que se enseña.

/**
 * Estaciones distintas entre las que se cambia andando, en minutos. Alacant se une con Xàtiva (260 m, algo más de 3 minutos,
 * abierto en diciembre de 2025) y con Bailén por pasillos que quedan fuera de los tornos.
 */
export const WALKS = [['190', '71', 4], ['190', '108', 4], ['108', '71', 7], ['24', '108', 6]];

// Estaciones bajo tierra, según los túneles de OpenStreetMap (30-12-2026). Una nueva se añade a mano.
const UNDERGROUND = new Set('108 120 121 122 123 177 178 179 180 181 182 190 191 192 107 21 22 23 24 25 26 27 28 41 42 56 66 67 68 69 70 71 73 74 75 76 79'.split(' '));
const STREET = new Set(['4', '6', '8']); // tranvías: en Benimaclet y Marítim paran en la calle
const GATE = 2; // minutos entre la calle y el andén. Es una estimación: Metrovalencia no publica este dato
/** Minutos para entrar o salir de una estación. */
export const gate = (net, id, line) => (net === 'metro' && UNDERGROUND.has(id) && !STREET.has(line) ? GATE : 0);

/** Minutos de viaje más que se aceptan por ahorrarse un cambio: menos si el otro tren para en la misma vía. */
const CHANGE = 4;
const SAME_TRACK = 3;
const MISS = 0.2; // parte que cuenta de lo que se tardaría de más si se pierde el enlace
export const changeCost = (same) => (same ? SAME_TRACK : CHANGE);
/** Incomodidad de un viaje, en minutos. Andar cuenta el doble que ir sentado: una vez en la hora de llegada y otra aquí. */
export function burden(p) {
  const rides = p.legs.filter((l) => l.mode !== 'walk');
  return p.legs.reduce((t, l) => t + (l.mode === 'walk' ? l.min : 0), 0)
    + rides.slice(1).reduce((t, l) => t + changeCost(l.same), 0) + MISS * (p.risk ?? 0);
}
/** Para ordenar viajes: el menor es el que más conviene. */
export const effort = (p) => p.arrive + burden(p);
