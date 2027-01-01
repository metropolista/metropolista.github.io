// Redes de transporte y cuáles se usan. Cercanías y MetroBus se pueden quitar en los ajustes; fuera de la página, en el conector, están siempre.
export const KINDS = ['metro', 'bus', 'amb', 'tren']; // `amb`: MetroBus, los autobuses amarillos del área metropolitana
const KEYS = { tren: 'cercanias', amb: 'metrobus' }; // ajuste de cada red que se puede quitar
/** Si falta una de estas, la app sigue con las demás. */
export const optional = (kind) => kind in KEYS;

const on = {};
for (const [kind, k] of Object.entries(KEYS)) {
  on[kind] = true;
  try { on[kind] = localStorage.getItem(k) !== 'no'; } catch { /* sin almacenamiento */ }
}
/** Vale al volver a cargar la app: cambia las paradas, los medios y lo que se busca. */
const set = (kind, yes) => { try { localStorage.setItem(KEYS[kind], yes ? 'si' : 'no'); } catch { /* almacenamiento bloqueado */ } };
export const trainsOn = () => on.tren;
export const setTrains = (yes) => set('tren', yes);
export const metrobusOn = () => on.amb;
export const setMetrobus = (yes) => set('amb', yes);
/** Lo guardado de una red que no se usa no se borra: solo deja de verse. */
export const visible = (s) => on[s.kind] !== false;
/** Los de la EMT y los de MetroBus. */
export const isBus = (kind) => kind === 'bus' || kind === 'amb';

const MODES = { both: ['metro', 'bus', 'amb', 'tren'], rail: ['metro', 'tren'], bus: ['bus', 'amb'] };
/** Redes de cada medio del desplegable. «Metro accesible» es solo metro. */
export const netsOf = (mode) => (MODES[mode] ?? ['metro']).filter((kind) => on[kind] !== false);
/** Los tramos de Cercanías que se hacen en autobús se llaman «C3 bus» (scripts/horarios.py). */
export const byRoad = (line) => / bus$/.test(line);
