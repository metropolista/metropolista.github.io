// Nombre de los festivos de València, solo para decir por qué un día es distinto. Si lo es o no, lo dice el horario publicado.
import { addDays } from './timetable.js';
import { tr } from './i18n.js';

const FIXED = {
  '01-01': tr`Año Nuevo`, '01-06': tr`Reyes`, '01-22': tr`San Vicente Mártir`, '03-19': tr`San José`, '05-01': tr`1 de Mayo`, '06-24': tr`San Juan`, '08-15': tr`la Asunción`,
  '10-09': tr`9 de Octubre`, '10-12': tr`12 de Octubre`, '11-01': tr`Todos los Santos`, '12-06': tr`la Constitución`, '12-08': tr`la Inmaculada`, '12-25': tr`Navidad`,
};
const OWN = { '12-24': tr`Nochebuena`, '12-31': tr`Nochevieja` };

/** Domingo de Pascua (algoritmo gregoriano anónimo). */
function easter(y) {
  const [a, b, c] = [y % 19, Math.floor(y / 100), y % 100];
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}
function holiday(date) {
  const sunday = easter(Number(date.slice(0, 4)));
  const moving = { [addDays(sunday, -2)]: tr`Viernes Santo`, [addDays(sunday, 1)]: tr`Lunes de Pascua`, [addDays(sunday, 8)]: tr`San Vicente Ferrer` };
  return moving[date] ?? FIXED[date.slice(5)];
}
/** «Reyes», «víspera de Reyes» o nada. */
export function dayLabel(date) {
  const day = date.slice(5);
  if (OWN[day]) return OWN[day];
  if (day >= '03-15' && day <= '03-19') return tr`Fallas`;
  const next = holiday(addDays(date, 1));
  return holiday(date) ?? (next ? tr`víspera de ${next}` : '');
}
