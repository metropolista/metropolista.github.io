// «Copia de seguridad» de los ajustes: un archivo con los lugares, trayectos, paradas y ajustes, para recuperarlos en este móvil o en otro.
// El archivo no pasa por ningún servidor: lo guarda o lo envía la persona. Va en .txt porque los navegadores no dejan compartir .json.
import { closeOutside } from './dialog.js';
import { locale, tr } from './i18n.js';
import { KINDS } from './redes.js';

const VERSION = 1; // solo sube si una app anterior no sabría leer la copia
const LIMIT = 1e6; // bytes: una copia normal ocupa unos pocos miles
const BEFORE = 'antes-de-copia'; // en sessionStorage: lo que había antes de recuperar, para deshacer

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isPlace = (s) => isObject(s) && s.kind === 'place' && typeof s.id === 'string' && typeof s.name === 'string' && Number.isFinite(s.lat) && Number.isFinite(s.lon);
const isStop = (s) => isObject(s) && KINDS.includes(s.kind) && typeof s.id === 'string' && typeof s.name === 'string';
const isEnd = (s) => isStop(s) || isPlace(s);
const list = (ok) => (x) => (Array.isArray(x) ? x.filter(ok) : undefined);
const oneOf = (...values) => (x) => (values.includes(x) ? x : undefined);
const fields = (ok) => (x) => (isObject(x) ? Object.fromEntries(Object.entries(x).filter(([, v]) => ok(v))) : undefined);

/** Lo que entra en la copia, por su nombre en localStorage. Cada función deja pasar solo lo que tiene la forma esperada. Un ajuste nuevo se añade aquí. */
const DATA = {
  'lugares-v1': list((p) => isPlace(p) && typeof p.detail === 'string'),
  'habituales-v1': list((u) => isObject(u) && isEnd(u.from) && isEnd(u.to)),
  'favoritas-v1': list(isStop),
  'lineas-v1': fields((v) => Array.isArray(v) && v.every((x) => typeof x === 'string')),
  'viaje-v1': (x) => (isObject(x) && ['both', 'rail', 'metro', 'bus', 'access'].includes(x.mode) ? { mode: x.mode, ...(x.access === true && { access: true }) } : undefined), // el medio elegido, no el último viaje
  tiempos: fields(Number.isFinite),
};
const PLAIN = { // estos se guardan tal cual, sin JSON
  idioma: oneOf('es', 'ca', 'en'),
  tema: oneOf('light', 'dark', 'auto'),
  'orden-paradas': oneOf('cerca', 'mio'),
  accesibilidad: oneOf('si', 'no'),
  bicis: oneOf('si', 'no'),
  cercanias: oneOf('si', 'no'),
  metrobus: oneOf('si', 'no'),
  mapas: oneOf('google', 'apple', 'otra'), // si en el otro móvil no se puede elegir, allí se usa la de siempre
  ubicacion: oneOf('no'), // el «Sí» depende del permiso de cada móvil
};
const OLD_TRIP = 'habitual-v1'; // cuando solo se podía guardar un trayecto
const KEYS = [...Object.keys(DATA), ...Object.keys(PLAIN), OLD_TRIP];

const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
/** Solo lo conocido y bien formado. */
function clean(data) {
  const out = {};
  for (const [k, check] of Object.entries({ ...DATA, ...PLAIN })) {
    const value = check(data[k]);
    if (value !== undefined) out[k] = value;
  }
  return out;
}
function current() {
  const data = {};
  for (const k of Object.keys(DATA)) data[k] = json(localStorage.getItem(k));
  for (const k of Object.keys(PLAIN)) data[k] = localStorage.getItem(k);
  data['habituales-v1'] ??= [json(localStorage.getItem(OLD_TRIP))];
  return clean(data);
}

const two = (n) => String(n).padStart(2, '0');
function makeFile() {
  const now = new Date();
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const text = `${tr`Copia de Metropolista. Lleva tus direcciones: no la compartas. Para usarla, abre Metropolista y ve a Ajustes, Copia de seguridad, Recuperar una copia.`}\n\n${
    JSON.stringify({ app: 'Metropolista', version: VERSION, date: now.toISOString(), data: current() }, null, 1)}\n`;
  return new File([text], `metropolista-copia-${day}.txt`, { type: 'text/plain' });
}
/** { date, data }, o un texto con lo que pasa si no sirve. */
function readCopy(text) {
  const copy = json(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  if (!isObject(copy) || copy.app !== 'Metropolista' || !isObject(copy.data) || !Number.isFinite(copy.version)) return tr`Ese archivo no es una copia de Metropolista o no está completo. No se ha cambiado nada.`;
  if (copy.version > VERSION) return tr`Esa copia es de una versión más nueva. Toca «Actualizar app» en los ajustes y vuelve a probar.`;
  return { date: new Date(copy.date), data: clean(copy.data) };
}

/** «2 lugares, 1 trayecto, 3 paradas», sin lo que está a cero. */
export const amounts = ({ places, trips, stops }) => [
  places && (places === 1 ? tr`1 lugar` : tr`${places} lugares`),
  trips && (trips === 1 ? tr`1 trayecto` : tr`${trips} trayectos`),
  stops && (stops === 1 ? tr`1 parada` : tr`${stops} paradas`),
].filter(Boolean).join(', ');
const contents = (data) => amounts({ places: data['lugares-v1']?.length, trips: data['habituales-v1']?.length, stops: data['favoritas-v1']?.length });

function put(raw) {
  for (const k of KEYS) if (k in raw) { if (raw[k] == null) localStorage.removeItem(k); else localStorage.setItem(k, raw[k]); }
}
function reopen() {
  history.replaceState(null, '', '#/ir');
  location.reload();
}
/** Cambia todo lo guardado por lo de la copia y vuelve a abrir la app. Si no se puede guardar, lo deja como estaba y devuelve false. */
function restore(data) {
  const before = Object.fromEntries(KEYS.map((k) => [k, localStorage.getItem(k)]));
  const raw = Object.fromEntries(KEYS.map((k) => [k, data[k] === undefined ? null : k in PLAIN ? data[k] : JSON.stringify(data[k])]));
  if (raw.ubicacion == null) delete raw.ubicacion; // se queda como esté en este móvil
  try {
    sessionStorage.setItem(BEFORE, JSON.stringify(before));
    put(raw);
  } catch {
    try { put(before); sessionStorage.removeItem(BEFORE); } catch { /* almacenamiento bloqueado: no se ha cambiado nada */ }
    return false;
  }
  reopen();
  return true;
}
/** Tras recuperar una copia: { what, undo, done }, o null. Lo enseña app.js al volver a abrirse. */
export function justRestored() {
  let before = null;
  try { before = json(sessionStorage.getItem(BEFORE)); } catch { /* almacenamiento bloqueado */ }
  if (!isObject(before)) return null;
  const done = () => sessionStorage.removeItem(BEFORE);
  return { what: contents(current()), done, undo: () => { done(); put(before); reopen(); } };
}

const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter((k) => k != null)); return n; };
const button = (text, cls, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };

export function openCopy() {
  const dialog = el('dialog', 'days copy');
  dialog.setAttribute('aria-labelledby', 'copyTitle');
  const title = el('h2', '', tr`Copia de seguridad`);
  title.id = 'copyTitle';
  title.tabIndex = -1;
  const body = el('div', 'copyBody');
  const notice = () => { const p = el('p'); p.setAttribute('role', 'status'); return p; };
  const saved = notice(), status = notice(); // bajo los botones de guardar y al final
  const say = (text, where = status) => { saved.textContent = status.textContent = ''; where.textContent = text; where.scrollIntoView({ block: 'nearest' }); };

  const save = () => {
    const file = makeFile();
    const a = el('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    say(tr`La copia va a la carpeta Descargas con el nombre ${file.name}.`, saved);
  };
  const share = async () => {
    try { await navigator.share({ files: [makeFile()] }); } catch (e) { if (e.name !== 'AbortError') say(tr`No se ha podido enviar la copia.`, saved); }
  };
  const input = el('input');
  Object.assign(input, { type: 'file', accept: '.txt,text/plain', hidden: true });
  input.onchange = async () => {
    const [file] = input.files;
    input.value = ''; // para poder elegir otra vez el mismo
    if (!file) return;
    const copy = file.size > LIMIT ? readCopy('') : readCopy(await file.text().catch(() => ''));
    if (typeof copy === 'string') say(copy); else confirm(copy);
  };

  function start() {
    const canShare = !!navigator.canShare?.({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] });
    const apple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    // En iPhone, guardar en Archivos es una opción más del menú de compartir, y descargar falla en la app instalada.
    const buttons = canShare && apple ? [button(tr`Guardar copia`, 'main', share)]
      : [button(tr`Guardar copia`, 'main', save), canShare ? button(tr`Enviar copia`, '', share) : null];
    const have = contents(current());
    body.replaceChildren(
      el('p', '', tr`Guarda en un archivo tus lugares, trayectos, paradas y ajustes, para no perderlos o pasarlos a otro móvil.`),
      have ? el('p', 'muted', tr`Ahora tienes: ${have}.`) : '',
      el('div', 'actions', ...buttons), saved,
      el('p', 'muted', tr`Lleva tus direcciones: envíatela solo a ti, por ejemplo a tu correo.`),
      el('h3', '', tr`Recuperar una copia`),
      el('p', 'muted', tr`Elige el archivo de la copia. Antes de cambiar nada verás lo que trae.`),
      el('div', 'actions', button(tr`Elegir archivo`, '', () => input.click())), status);
    saved.textContent = status.textContent = '';
    close.textContent = tr`Cerrar`;
    close.onclick = () => dialog.close();
  }
  function confirm({ date, data }) {
    const now = contents(current());
    const when = Number.isNaN(date.getTime()) ? '' : date.toLocaleString(locale, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    saved.textContent = status.textContent = '';
    body.replaceChildren(
      el('h3', '', tr`¿Recuperar esta copia?`),
      el('dl', '', ...[[tr`Fecha`, when], [tr`Trae`, contents(data) || tr`Solo ajustes`]].filter(([, v]) => v).map(([k, v]) => el('div', '', el('dt', 'muted', k), el('dd', '', v)))),
      el('p', '', now ? tr`Sustituirá lo que tienes ahora en este móvil: ${now} y los ajustes.` : tr`Se guardará en este móvil, con sus ajustes.`),
      now ? el('p', 'muted', tr`Después podrás deshacerlo durante unos segundos.`) : '',
      el('div', 'actions', button(tr`Recuperar`, 'main', () => { if (!restore(data)) say(tr`El navegador no deja guardar. No se ha cambiado nada.`); })), status);
    close.textContent = tr`Cancelar`;
    close.onclick = start;
    title.focus({ preventScroll: true });
  }

  const close = button('', '', null);
  start();
  dialog.append(title, body, input, close);
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  title.focus({ preventScroll: true });
}
