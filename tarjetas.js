// Ayuda para elegir tarjeta (#/tarjetas). Datos de metrovalencia.es (tarifas, tarifas temporales y fichas de cada título).
// scripts/tarifas.py avisa si cambian. Pasada la fecha UNTIL no se enseñan precios, porque ya no serían los vigentes.
import { lang, locale, tr } from './i18n.js';
import { valenciaNow } from './timetable.js';

const CHECKED = '2026-12-30';
const UNTIL = '2027-06-30';
const ZONES = ['A', 'B', 'AB', 'B+', 'AB+'];
// Precio por zona, en euros. A y B cuestan lo mismo. SUMA T solo existe para AB y AB+.
const PRICES = {
  suma10: { A: 5.4, AB: 7.5, 'B+': 7.5, 'AB+': 12.6 },
  tuin: { A: 0.8, AB: 1.2, 'B+': 1.6, 'AB+': 2 }, // lo que se resta del saldo
  month: { A: 21, AB: 31.8, 'B+': 21, 'AB+': 31.8 },
  young: { A: 14.9, AB: 22.5, 'B+': 14.9, 'AB+': 22.5 },
  single: { A: 1.5, AB: 2.8, 'B+': 3.5, 'AB+': 4.8 },
  day: { AB: [4.5, 7.5, 11], 'AB+': [9, 14, 17] },
};
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC' });
const TUIN_CUT = 0.4; // descuento que se aplica al recargar
const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
const euros = (n) => money.format(n);
const whole = (n) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
const FARES = { es: 'es/nuestras-tarifas-temporales', ca: 'ca/les-nostres-tarifes-temporals', en: 'en/our-temporary-fares' };

export function createCards({ box, el, btn }) {
  let zone = 'A';

  function draw() {
    const priced = valenciaNow().date <= UNTIL;
    const at = (name) => PRICES[name][zone === 'B' ? 'A' : zone];
    const cost = (text) => (priced ? text : null);
    const air = zone.includes('+');

    const chips = el('div', 'zonePick', ...ZONES.map((z) => {
      const b = btn(z, () => { zone = z; draw(); box.querySelector('.zonePick [aria-pressed=true]').focus({ preventScroll: true }); }, '', tr`Zona ${z}`);
      b.setAttribute('aria-pressed', z === zone);
      return b;
    }));
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', tr`Zona del viaje`);
    const map = el('a', '', tr`Ver zonas`);
    map.href = '#/plano/zonas';

    const row = (name, a, b) => {
      const th = el('th', '', name);
      th.scope = 'row';
      return el('tr', '', th, el('td', '', a), el('td', '', b));
    };
    const head = el('tr', '', el('td'), ...['SUMA 10', 'TuiN'].map((t) => { const th = el('th', '', t); th.scope = 'col'; return th; }));
    const table = el('table', 'versus', el('thead', '', head), el('tbody', '',
      priced ? row(tr`Cada viaje`, euros(at('suma10') / 10), euros(at('tuin') * (1 - TUIN_CUT))) : null,
      row(tr`Pagas`, priced ? tr`${euros(at('suma10'))}, 10 viajes` : tr`10 viajes`, tr`Saldo, desde ${whole(5)}`),
      row(tr`Bus de la EMT`, zone.startsWith('B') ? tr`No en zona B` : tr`Sí`, tr`No`),
      row(tr`Cercanías`, tr`Sí`, tr`No`),
      row(tr`Zona`, tr`La eliges al comprar`, tr`Se calcula sola`),
      row(tr`Caduca`, tr`Al cambiar las tarifas`, tr`No`)));

    const option = (name, price, text) => el('li', '', el('div', 'top', el('h3', '', name), price ? el('strong', '', price) : null), el('p', 'muted', text));
    const [d1, d2, d3] = PRICES.day[air ? 'AB+' : 'AB'];
    const link = el('a', '', tr`Tarifas oficiales`);
    Object.assign(link, { href: `https://www.metrovalencia.es/${FARES[lang]}/`, target: '_blank', rel: 'noopener' });

    box.replaceChildren(
      el('h2', '', tr`Qué billete necesitas`),
      el('p', '', tr`Compras una tarjeta vacía una sola vez y la recargas con uno de estos billetes.`),
      el('div', 'zoneBar', el('span', 'muted', tr`Zona: A es València y +, el aeropuerto`), map), chips,
      el('article', 'card', el('h3', '', tr`¿SUMA 10 o TuiN?`),
        el('p', '', el('strong', '', 'SUMA 10'), ` ${tr`si a veces coges el bus.`} `, el('strong', '', 'TuiN'), ` ${tr`si solo usas metro y tranvía.`}`),
        table,
        cost(el('p', 'muted', tr`Con TuiN verás que se restan ${euros(at('tuin'))} por viaje. El descuento ya te lo han dado al recargar, en forma de más saldo.`)),
        el('p', 'muted', tr`No caben las dos en la misma tarjeta. Para pasar de TuiN a SUMA debe quedarte menos de ${whole(1)}.`)),
      el('ul', 'card tickets',
        option('SUMA Mensual', cost(euros(at('month'))), [tr`Viajes sin límite durante 30 días, también en bus.`, cost(tr`Compensa a partir de unos ${Math.ceil(at('month') / at('suma10') * 10)} viajes.`), tr`Necesitas una tarjeta con tu nombre.`].filter(Boolean).join(' ')),
        option(tr`Sencillo`, cost(euros(at('single'))), tr`Un viaje, solo en metro y tranvía. El más caro por viaje.`),
        option(air ? 'SUMA T+' : 'SUMA T', cost(`${euros(d1)} · ${euros(d2)} · ${euros(d3)}`), tr`Viajes sin límite durante 24, 48 o 72 horas, en zona ${air ? 'AB+' : 'AB'}. Para visitas.`)),
      el('h2', '', tr`Más barato según tu edad`),
      el('ul', 'card tickets',
        option(tr`Menos de 15 años`, cost(tr`Gratis`), tr`Móbilis14. Metro, bus y Cercanías.`),
        option(tr`De 15 a 30, con Carnet Jove`, cost(euros(at('young'))), tr`SUMA Mensual Jove, 30 días sin límite.`),
        option(tr`Más de 65`, cost(euros(5.9)), tr`Gent Major, 30 días sin límite. Solo metro y tranvía.`)),
      el('h2', '', tr`La tarjeta vacía`),
      el('ul', 'card tickets',
        option(tr`Cartón`, cost(euros(1.1)), tr`Dura 3 años.`),
        option(tr`Plástico`, cost(euros(2.2)), tr`Dura 5 años.`),
        option(tr`Con tu nombre`, cost(euros(4.4)), tr`Para los abonos mensuales. Hay que pedirla antes.`)),
      el('p', 'muted', tr`Si tienes una Móbilis sin caducar, también sirve para SUMA 10.`),
      el('p', 'muted', priced ? tr`Precios con descuento hasta el ${day(UNTIL)}, revisados el ${day(CHECKED)}.` : tr`Los precios han cambiado.`, ' ', link));
  }

  return { show(z) { if (ZONES.includes(z)) zone = z; draw(); } };
}
