// Nombres de calle en la lengua elegida. En inglés van en valenciano, que es lo que se lee en la placa.
// CartoCiudad pone el tipo de vía en español y, si la calle tiene dos nombres, los dos: «Calle Barques / Barcas 5».
// Los lugares se guardan siempre así, enteros, y esto se aplica solo al enseñarlos: al cambiar de lengua cambian también los guardados.
import { lang } from './i18n.js';

const WAYS = { // tipo de vía: cómo se escribe en español y en valenciano
  calle: ['Calle', 'Carrer'], plaza: ['Plaza', 'Plaça'], avenida: ['Avenida', 'Avinguda'], paseo: ['Paseo', 'Passeig'], camino: ['Camino', 'Camí'],
  travesia: ['Travesía', 'Travessia'], pasaje: ['Pasaje', 'Passatge'], 'gran via': ['Gran Vía', 'Gran Via'], ronda: ['Ronda', 'Ronda'], carretera: ['Carretera', 'Carretera'],
  glorieta: ['Glorieta', 'Glorieta'], poligono: ['Polígono', 'Polígon'], callejon: ['Callejón', 'Carreró'],
};
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ADDRESS = /(^|, )(calle|plaza|avenida|paseo|camino|traves[ií]a|pasaje|gran v[ií]a|ronda|carretera|glorieta|pol[ií]gono|callej[oó]n)( +)([^,(]*[^,( ])/gi;

/** «Calle Barques / Barcas 5, València»: «Carrer Barques 5, València» o «Calle Barcas 5, València». Lo que no es una calle queda igual. */
export function street(text, to = lang) {
  return String(text ?? '').replace(ADDRESS, (all, before, way, gap, rest) => {
    const [, names, number] = rest.match(/^(.*?)((?: \d+(?: \S{1,2})?)?)$/);
    const two = names.match(/^(.+?) \/ (.+)$/); // primero el valenciano
    if (to === 'es' && !two) return all;
    const name = two ? two[to === 'es' ? 2 : 1] : names;
    return `${before}${WAYS[plain(way)][to === 'es' ? 0 : 1]}${gap}${name}${number}`;
  });
}
/** Nombre de una parada, tal cual, o de un sitio. */
export const nameOf = (s) => (s.kind === 'place' ? street(s.name) : s.name);
