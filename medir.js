// Página aparte, sin enlazar: apunta cada minuto lo que anuncian las cuatro redes, para estudiar sus retrasos.
// Los guarda aquí y los manda solos, comprimidos, a un sitio privado (api/medidas.mjs) con la clave que va en el enlace.
import { LIVE_API, parseBusText } from './sources.js';
import { valenciaNow } from './timetable.js';

const METRO = ["25","67","105","125","76","20","193","77","70","196"];
const EMT = ["2281","773","2277","2054","1623","697","689","580","372","344","961","886","882","866","761","612","599","540","442","2259","2229","2227","2169","2042","1724","169","145","983","978","958","951","833","815","814","726","712","681","420","388","333","290","268","2342","2250","2213","1850"];
const METROBUS = ["409","700","3015","4079","3718","160","4043","3682","3566","3535","3412","3260","3087","1896","1319","4143","3941","3830","955","892","487","4140","4139","4125","4112","4097","4090","4047","4045","4031","3999","3888","3885","3876","3864","3770","3743","3704","3489","3396","3101","3013"];
const FROM = 7 * 60, TO = 21 * 60; // todos los días, hora de València
const always = new URLSearchParams(location.search).has('prueba');

async function get(url, kind = 'json') {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r[kind]();
}
/** Pide parada a parada, de tres en tres. La que falla queda como null. */
async function each(ids, one) {
  const out = [], left = [...ids];
  await Promise.all([1, 2, 3].map(async () => {
    while (left.length) { const id = left.shift(); out.push([id, await one(id).catch(() => null)]); }
  }));
  return out;
}
const NETS = {
  // El servidor deja fuera las estaciones que tardan: se vuelven a pedir, y la que no llega queda apuntada sin respuesta.
  Metrovalencia: async () => {
    const got = new Map(METRO.map((id) => [id, null]));
    for (let i = 0; i < 4; i++) {
      const left = METRO.filter((id) => !got.get(id));
      if (!left.length) break;
      if (i) await new Promise((ok) => { setTimeout(ok, 2000); });
      const r = await get(`${LIVE_API}/api/metro?ids=${left}`).catch(() => null);
      for (const [id, s] of Object.entries(r?.stations ?? {})) if (s.deps) got.set(id, s.deps.map((d) => [d.line, d.dest, d.minutes]));
    }
    return [...got];
  },
  'Cercanías': async () => [['', (await get(`${LIVE_API}/api/tren`)).trains.map((t) => [t.num, t.date, t.stop, t.at, t.cancelled ? 1 : 0])]],
  MetroBus: () => each(METROBUS, async (id) => (await get(`https://api.softoursistemas.com/metrobus/estimacion/ocupacion/${id}`))
    .flatMap((l) => l.estimations.map((e) => [l.line, e.vehicleId, e.minutesToArrival, e.almex?.['trip-id'] ?? '', e.almex?.latitude ?? '', e.almex?.longitude ?? '']))),
  EMT: () => each(EMT, async (id) => parseBusText(await get(`https://geoportal.emtvalencia.es/EMT/mapfunctions/MapUtilsPetitions.php?sec=getSAE&parada=${id}&adaptados=false&idioma=es&nocache=${Date.now()}`, 'text'))
    .deps.map((d) => [d.line, d.dest, d.minutes, d.time])),
};

if (/^#k=[\w-]{20,}$/.test(location.hash)) { localStorage.setItem('medir-clave', location.hash.slice(3)); history.replaceState(null, '', location.pathname + location.search); }

const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const db = await new Promise((ok, no) => {
  const r = indexedDB.open('medir', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('rondas', { autoIncrement: true });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
// Solo mide quien abre el enlace con la clave buena: aquí está su huella, la misma que en api/medidas.mjs.
const KEY = 'f7a52909b612e88540309b810587d69634980e38d31fa54f40ceb624d2ab26e6';
const key = localStorage.getItem('medir-clave');
const mine = !!key && [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map((b) => b.toString(16).padStart(2, '0')).join('') === KEY;
const store = (mode) => db.transaction('rondas', mode).objectStore('rondas');

const state = Object.fromEntries(Object.keys(NETS).map((n) => [n, { first: null, last: null }]));
const BATCH = 400; // apuntes por envío: cuatro por minuto
const EVERY = always ? 0 : 30 * 60000;
let note = '', lock = null, sending = false, tried = 0, sent = null, unsent = false;
let last = 0, rounds = 0;
const busy = {};
const on = () => mine && localStorage.getItem('medir-en-marcha') === '1';
const open = () => {
  if (always) return true;
  const { minute } = valenciaNow();
  return minute >= FROM && minute < TO;
};
// La prueba se para sola: diez minutos desde que se toca «Empezar».
const TEST = 10 * 60000;
let ended = false, endedAt = 0;
const busyNow = () => Object.values(busy).some(Boolean);
async function finish() {
  ended = true; endedAt = Date.now();
  localStorage.setItem('medir-en-marcha', '0');
  draw();
  while (sending || busyNow()) await new Promise((ok) => { setTimeout(ok, 500); }); // la última vuelta
  await send();
  lock?.release(); lock = null;
}
async function awake() {
  if (!on() || document.hidden || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; }
}
async function round(net) {
  if (busy[net]) return; // la vuelta anterior aún no ha acabado
  busy[net] = true;
  const at = Math.round(Date.now() / 1000), s = state[net];
  let rows;
  try { rows = await NETS[net](); } catch { rows = null; }
  const good = rows?.filter((r) => r[1]).length ?? 0;
  s.first ??= at;
  if (good && good * 2 >= rows.length) s.last = at; // con menos de la mitad de las paradas, la vuelta no cuenta como buena
  try { await done(store('readwrite').add([at, net, rows])); note = ''; } catch { note = 'full'; }
  busy[net] = false;
  draw();
}
function tick() {
  if (ended && unsent) send();
  if (always && on() && !(Date.now() - Number(localStorage.getItem('medir-inicio') ?? 0) < TEST)) finish();
  awake();
  last = Date.now();
  if (on() && open()) { rounds += 1; for (const net of Object.keys(NETS)) round(net); }
  else for (const s of Object.values(state)) s.first = s.last = null; // al volver a empezar no cuenta lo de antes
  if (on() && Date.now() - tried >= EVERY) send();
  const h = new Date().getHours(); // mueve el texto para no marcar la pantalla
  document.querySelector('#m').style.transform = `translateY(${(h % 5 - 2) * 14}px)`;
  draw();
}

const LIMIT = 60000; // lo que admite api/medidas.mjs en cada envío
async function pack(rows) {
  const gz = new Blob([rows.map((r) => `${JSON.stringify(r)}\n`).join('')]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(gz).arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
/** Manda lo pendiente en orden. Si algo falla, se queda guardado y se intenta en el siguiente turno. */
async function send() {
  if (sending) return;
  sending = true;
  try {
    for (;;) {
      const from = Number(localStorage.getItem('medir-enviado') ?? 0), range = IDBKeyRange.lowerBound(from, true);
      const keys = await done(store('readonly').getAllKeys(range, BATCH));
      if (!keys.length) break;
      let rows = await done(store('readonly').getAll(IDBKeyRange.bound(keys[0], keys.at(-1)))), text = await pack(rows);
      while (text.length > LIMIT) { rows = rows.slice(0, Math.ceil(rows.length / 2)); text = await pack(rows); }
      const r = await fetch(`${LIVE_API}/api/medidas`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ clave: localStorage.getItem('medir-clave'), datos: text }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      localStorage.setItem('medir-enviado', keys[rows.length - 1]);
      sent = Math.round(Date.now() / 1000); unsent = false;
      if (keys.length < BATCH && rows.length === keys.length) break;
    }
    // Lo enviado se conserva una semana en este aparato, por si acaso.
    const old = Date.now() / 1000 - 7 * 86400, limit = Number(localStorage.getItem('medir-enviado') ?? 0);
    const c = store('readwrite').openCursor();
    c.onsuccess = () => { const x = c.result; if (x && x.key <= limit && x.value[0] < old) { x.delete(); x.continue(); } };
  } catch { unsent = true; }
  sending = false; tried = Date.now(); draw();
}
const hhmm = (s) => new Date(s * 1000).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
// Cambia cada segundo, para que se vea que sigue midiendo.
const alive = () => `Minutos medidos: ${rounds}. Siguiente en ${Math.max(0, Math.ceil((last + 60000 - Date.now()) / 1000))} s.${always ? ' La prueba se para sola a los 10 minutos.' : ''}`;
setInterval(() => { const v = document.querySelector('#vivo'); if (v) v.textContent = alive(); }, 1000);
const LATE = 180; // segundos sin respuesta para decir que una red falla
const late = (s) => s.first && Date.now() / 1000 - (s.last ?? s.first) > LATE;
const list = (names) => names.map((n) => (n === 'Metrovalencia' ? 'el metro' : n === 'EMT' ? 'la EMT' : n)).join(', ').replace(/, ([^,]*)$/, ' y $1');
/** Lo que se lee de lejos: si va bien, si falla algo y si hay que hacer algo. */
function health() {
  const bad = Object.keys(state).filter((n) => late(state[n])), all = bad.length === Object.keys(state).length;
  if (note === 'full') return ['mal', 'No se guardan los datos', 'Libera espacio en el móvil y vuelve a abrir esta página.'];
  if (!navigator.onLine || (open() && all)) return ['mal', 'Sin conexión', 'Mira si el móvil tiene wifi. Al volver la conexión, sigue sola.'];
  if (!open()) return unsent ? ['ojo', 'Faltan datos por enviar', 'Están guardados y se volverá a intentar. No tienes que hacer nada.']
    : ['bien', 'Todo bien, en pausa', 'Mide de 7 a 21 h y vuelve a empezar sola. Deja la página abierta.'];
  if (bad.length) return ['ojo', `Falla ${list(bad)}`, 'Lo demás sigue midiendo. No tienes que hacer nada: se reintenta cada minuto.'];
  if (unsent) return ['ojo', 'Mide, pero no envía', 'Los datos están guardados y se volverá a intentar. No tienes que hacer nada.'];
  if (!lock || lock.released) return ['ojo', 'Mide, pero la pantalla puede apagarse', 'Ponla en los ajustes del móvil para que no se apague mientras carga.'];
  if (Object.values(state).some((s) => !s.last)) return ['', 'Empezando…', 'En un momento sabrás si responde todo.'];
  return ['bien', 'Todo bien, midiendo', 'Deja el móvil enchufado y esta página a la vista.'];
}
function draw() {
  const m = document.querySelector('#m'), run = on();
  if (ended) {
    const [kind, sign, title, text] = unsent ? ['ojo', '!', 'Falta enviar los datos', 'Están guardados. Mira si hay wifi y deja esta página abierta: se vuelve a intentar cada minuto.']
      : busyNow() || sending || tried < endedAt ? ['', '…', 'Enviando los últimos datos', 'No cierres la página todavía.']
        : ['bien', '✓', 'Prueba terminada', 'Los datos ya se han enviado. Puedes cerrar esta página.'];
    m.innerHTML = `<section class="${kind}" role="status"><i aria-hidden="true">${sign}</i><h1>${title}</h1><p>${text}</p></section>`;
    return;
  }
  if (!run) {
    m.innerHTML = `<h1>Medir los retrasos</h1><p>Deja el móvil enchufado, con el wifi de casa y esta página a la vista.</p>
      ${mine ? '<button class="main" data-do="start">Empezar</button>' : '<p class="mal">Esta página es privada. Sin su enlace completo no mide ni envía nada.</p>'}`;
    return;
  }
  const [kind, title, text] = health();
  const word = (s) => (late(s) ? ['ojo', s.last ? `Falla desde las ${hhmm(s.last)}` : 'No responde'] : s.last ? ['bien', `Bien · ${hhmm(s.last)}`] : ['', 'Esperando']);
  m.innerHTML = `<section class="${kind}" role="status"><i aria-hidden="true">${{ bien: '✓', ojo: '!', mal: '✕' }[kind] ?? '…'}</i><h1>${title}</h1><p>${text}</p></section>
    ${open() ? `<p id="vivo">${alive()}</p><ul>${Object.entries(state).map(([n, s]) => { const [k, t] = word(s); return `<li><b>${n}</b><span class="${k}">${t}</span></li>`; }).join('')}</ul>` : ''}
    <p>${sent ? `Último envío: ${hhmm(sent)}.` : unsent ? 'Aún no se ha enviado nada.' : 'Los datos se envían solos.'}</p>
    <button data-do="stop">Parar</button>`;
}
addEventListener('online', draw); addEventListener('offline', draw);
document.querySelector('#m').addEventListener('click', async (e) => {
  const what = e.target.dataset.do;
  if (what === 'start' && mine) {
    localStorage.setItem('medir-en-marcha', '1'); localStorage.setItem('medir-inicio', Date.now()); ended = false; rounds = 0;
    navigator.storage?.persist?.(); await awake(); tick();
  } else if (what === 'stop') { localStorage.setItem('medir-en-marcha', '0'); lock?.release(); lock = null; draw(); send(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { awake().then(draw); } });
// Una sola pestaña mide; otra abierta a la vez duplicaría las consultas.
navigator.locks.request('medir', { ifAvailable: true }, (own) => {
  if (!own) { document.querySelector('#m').innerHTML = '<h1>Ya está abierta</h1><p>Esta página ya está midiendo en otra pestaña.</p>'; return null; }
  tick(); setInterval(tick, 60000);
  return new Promise(() => {});
});
