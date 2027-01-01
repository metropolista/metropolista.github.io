// Redes de transporte y cuáles se usan. Cercanías se puede quitar en los ajustes; fuera de la página, en el conector, está siempre.
const KEY = 'cercanias';
export const KINDS = ['metro', 'bus', 'tren'];

let trains = true;
try { trains = localStorage.getItem(KEY) !== 'no'; } catch { /* sin almacenamiento */ }
export const trainsOn = () => trains;
/** Vale al volver a cargar la app: cambia las paradas, los medios y lo que se busca. */
export const setTrains = (on) => { try { localStorage.setItem(KEY, on ? 'si' : 'no'); } catch { /* almacenamiento bloqueado */ } };
/** Lo guardado de una red que no se usa no se borra: solo deja de verse. */
export const visible = (s) => s.kind !== 'tren' || trains;

const withTrains = (...nets) => (trains ? [...nets, 'tren'] : nets);
/** Redes de cada medio del desplegable. «Metro accesible» es solo metro. */
export const netsOf = (mode) => ({ both: withTrains('metro', 'bus'), rail: withTrains('metro'), bus: ['bus'] }[mode] ?? ['metro']);
/** Los tramos de Cercanías que se hacen en autobús se llaman «C3 bus» (scripts/horarios.py). */
export const byRoad = (line) => / bus$/.test(line);
