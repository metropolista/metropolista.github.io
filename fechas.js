// Fechas que se dicen en el texto de un aviso, en castellano o valenciano: «el miércoles día 11», «los días 20, 22 y 23», «del 13 al 19 de marzo».
import { addDays, dayDiff } from './timetable.js';

const MONTHS = ['enero|gener', 'febrero|febrer', 'marzo|març', 'abril', 'mayo|maig', 'junio|juny', 'julio|juliol', 'agosto|agost', 'septiembre|setembre', 'octubre', 'noviembre|novembre', 'diciembre|desembre'];
const MONTH = MONTHS.join('|');
const LIST = String.raw`\d{1,2}(?:\s*(?:,|y|i|al?|a la madrugada del|a la matinada del)\s*\d{1,2})*(?!\d|[.,]\d|\s*(?:%|horas|hores|h\b|años|anys|€))`;
const SPOKEN = new RegExp(String.raw`(?:\b(?:d[ií]as?|dies|del?|el|al|d’)\s+(?:pr[oò]xim\s+|próximo\s+|(?:lunes|martes|miércoles|jueves|viernes|sábado|domingo|dilluns|dimarts|dimecres|dijous|divendres|dissabte|diumenge)\s+)*)(${LIST})(?:\s+(?:de\s+|d’)(${MONTH})(?![a-zà-ú]))?`, 'gi');

/** Días de los que habla `text`, desde su publicación (`said`) hasta tres semanas después: ['AAAA-MM-DD'], en orden. */
export function daysIn(text, said) {
  const found = new Set();
  for (const [whole, list, month] of text.matchAll(SPOKEN)) {
    // Sin mes, solo si dice «día» o es un intervalo: «el 80 %» o «la línea 4» no son fechas.
    if (!month && !/^(d[ií]as?|dies)\s/i.test(whole) && !/\d\s+al?\s/.test(list)) continue;
    const at = month && MONTHS.findIndex((m) => new RegExp(`^(${m})$`, 'i').test(month));
    const dateOf = (n) => {
      for (let i = 0; i <= 21; i++) {
        const d = addDays(said, i);
        if (Number(d.slice(8)) === n && (!month || Number(d.slice(5, 7)) === at + 1)) return d;
      }
      return null;
    };
    let before = null;
    for (const [, join, n] of list.matchAll(/([^\d]*)(\d{1,2})/g)) {
      const d = dateOf(Number(n));
      if (before && d && /^\s*a/.test(join)) for (let i = 1; i < dayDiff(d, before); i++) found.add(addDays(before, i));
      if (d) found.add(d);
      before = d;
    }
  }
  if (/\b(mañana|demà)\b(?! del)/i.test(text) && !/la mañana/i.test(text)) found.add(addDays(said, 1));
  return [...found].sort();
}
