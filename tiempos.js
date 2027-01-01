// Tiempos con los que se calculan los trayectos. Algunos se cambian en los ajustes y se guardan solo en el móvil:
// fuera de la página, en el conector, valen siempre los de entrada. Todos son estimaciones nuestras, no datos de Metrovalencia ni de la EMT.
const KEY = 'tiempos';

/** Los que se cambian en los ajustes: valor de entrada, mínimo, máximo y paso. */
const LIMITS = {
  pace: [4.5, 2, 7, 0.5], // km/h andando
  gate: [3, 0, 10, 1], // entre la calle y el andén de una estación subterránea
  airport: [3, 1, 15, 1], // entre el andén del aeropuerto y la terminal, contando todo
  sameFloor: [3, 1, 15, 1], // entre dos trenes, en el mismo piso
  otherFloor: [4, 1, 15, 1], // entre dos trenes, en otro piso
};
/** Los que no se cambian en los ajustes. Los tres últimos solo eligen entre viajes. */
const FIXED = {
  toBus: 2, // de margen en la parada del bus al que se cambia
  toMetro: 3, // de margen al llegar de la calle a una estación en superficie
  toTrain: 3, // de margen al llegar de la calle a una estación de Cercanías
  toUnderground: 1, // de margen en el andén, después de entrar en una subterránea
  change: 4, // de viaje que se aceptan por ahorrarse un cambio
  sameTrack: 3, // lo mismo si el otro tren para en la misma vía
  onFoot: 1, // de viaje que se aceptan por andar un minuto menos
};
export const DEFAULTS = Object.fromEntries(Object.entries(LIMITS).map(([k, [value]]) => [k, value]));

function valid(k, value) {
  const [normal, min, max] = LIMITS[k];
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : normal;
}
function read() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* sin almacenamiento o mal guardado */ }
  return { ...FIXED, ...Object.fromEntries(Object.keys(LIMITS).map((k) => [k, valid(k, saved?.[k])])) };
}
/** Los tiempos en uso. Es siempre el mismo objeto. */
export const times = read();

export const changed = (keys = Object.keys(LIMITS)) => keys.some((k) => times[k] !== DEFAULTS[k]);
/** Cambia unos cuantos. Solo se guarda lo que no es de entrada, para que lo demás siga al día si la app lo corrige. */
export function setTimes(values) {
  for (const k of Object.keys(LIMITS)) if (k in values) times[k] = valid(k, values[k]);
  const own = Object.fromEntries(Object.keys(LIMITS).filter((k) => times[k] !== DEFAULTS[k]).map((k) => [k, times[k]]));
  try {
    if (Object.keys(own).length) localStorage.setItem(KEY, JSON.stringify(own)); else localStorage.removeItem(KEY);
  } catch { /* almacenamiento bloqueado: vale hasta cerrar */ }
}
/** Un paso más (1) o menos (-1), o null si ya no se puede. */
export function step(k, way) {
  const [, min, max, by] = LIMITS[k];
  const next = times[k] + way * by;
  return next < min || next > max ? null : next;
}
export const perMinute = () => times.pace * 1000 / 60; // metros
