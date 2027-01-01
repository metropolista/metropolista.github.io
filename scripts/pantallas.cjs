// Abre todas las pantallas de la app en un móvil simulado y dice cuál falla. Necesita Playwright; no se ejecuta en GitHub.
//   node scripts/pantallas.cjs [dirección] [carpeta para las capturas]
// Sin dirección, mira la app publicada. No envía nada: el buzón solo se abre.
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] ?? 'https://metropolista.github.io/';
const SHOTS = process.argv[3];
const HERE = { latitude: 39.4698, longitude: -0.3770 }; // plaza del Ayuntamiento
const stop = (kind, id, name, lines, lat, lon) => ({ kind, id, name, lines, lat, lon });
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
let bad = 0;

(async () => {
  const browser = await chromium.launch();
  const list = {};
  for (const kind of ['metro', 'bus', 'amb', 'tren']) list[kind] = await (await fetch(`${BASE}horarios/${kind}/paradas.json`)).json();
  const real = (kind, test) => { const [id, name, lines, lat, lon] = list[kind].find(test); return stop(kind, id, name, lines.join(', '), lat, lon); };
  const metro = real('metro', (s) => s[1] === 'Patraix');
  const colon = real('metro', (s) => s[1] === 'Colón');
  const tren = real('tren', (s) => s[0] === '65000');
  const sagunt = real('tren', (s) => s[0] === '65200');
  const amb = real('amb', (s) => s[0] === '1319');
  const paterna = real('amb', (s) => s[0] === '3590');
  const bus = real('bus', (s) => s[2].length > 4);
  const store = {
    'inicio-v1': '1', bicis: 'si', tema: 'light', idioma: 'es',
    'favoritas-v1': JSON.stringify([metro, bus, amb, tren]),
    'habituales-v1': JSON.stringify([{ from: metro, to: colon }, { from: tren, to: sagunt }, { from: amb, to: paterna }]),
  };

  /** `look(page)`: lo que hay que ver para dar por buena la pantalla; falla si devuelve falso. */
  const screen = async (name, hash, look, { keep = {}, ms = 3500 } = {}) => {
    const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'es-ES', timezoneId: 'Europe/Madrid', geolocation: HERE, permissions: ['geolocation'], serviceWorkers: 'block', acceptDownloads: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((s) => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) == null) localStorage.setItem(k, v); }, { ...store, ...keep });
    try {
      await page.goto(BASE + hash);
      await wait(ms);
      if (!await look(page)) errors.push('no se ve lo que debería');
      const text = await page.evaluate(() => document.body.innerText);
      const odd = text.match(/.{0,30}(undefined|NaN|\[object|\bnull\b).{0,20}/);
      if (odd) errors.push(`texto raro: «${odd[0]}»`);
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) errors.push('se sale por la derecha');
    } catch (e) { errors.push(e.message.split('\n')[0]); }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name.replace(/[^\wáéíóúñ]+/gi, '-')}.png` }).catch(() => {});
    console.log(errors.length ? `MAL  ${name}: ${[...new Set(errors)].join('; ')}` : `bien ${name}`);
    if (errors.length) bad++;
    await context.close();
  };
  // Los trayectos esperan al directo, que puede tardar.
  const until = (test) => async (p) => { for (let i = 0; i < 25; i++) { if (await test(p)) return true; await wait(1000); } return false; };
  const has = (selector, n = 1) => until(async (p) => await p.locator(`${selector} >> visible=true`).count() >= n);
  const says = (selector, re) => until(async (p) => re.test(await p.locator(selector).innerText()));
  const link = (a, b, mode = 'combinado') => `#/ir/${a.kind}:${a.id}/${b.kind}:${b.id}/${mode}`;
  const button = (p, name) => p.getByRole('button', { name }).first();
  const settings = async (p) => { await p.tap('#settings'); await wait(400); };

  const TASKS = [
    ['trayectos', '#/ir', says('#usual', /\d\d:\d\d|min/), { ms: 7000 }],
    ['trayectos en oscuro y valenciano', '#/ir', has('#usual *', 3), { keep: { tema: 'dark', idioma: 'ca' } }],
    ['trayectos en inglés', '#/ir', has('#usual *', 3), { keep: { idioma: 'en' } }],
    ['viaje en metro', link(metro, colon), says('#plans', /\d\d:\d\d/), { ms: 7000 }],
    ['viaje en tren', link(tren, sagunt), says('#plans', /\d\d:\d\d/), { ms: 7000 }],
    ['viaje en MetroBus', link(amb, paterna), says('#plans', /\d\d:\d\d/), { ms: 7000 }],
    ['parada de metro', `#/parada/metro/${metro.id}`, says('#stop', /\d\d:\d\d|min/)],
    ['parada de la EMT', `#/parada/bus/${bus.id}`, says('#stop', /\d\d:\d\d|min/)],
    ['parada de MetroBus', `#/parada/amb/${amb.id}`, says('#stop', /\d\d:\d\d|min/)],
    ['estación de Cercanías', `#/parada/tren/${tren.id}`, says('#stop', /\d\d:\d\d|min/)],
    ['paradas favoritas', '#/', has('#favs *', 4)],
    ['cerca de mí con bicis', '#/cerca', async (p) => await has('#nearStops *', 3)(p) && await has('#bikeList *', 1)(p), { ms: 8000 }],
    ['plano', '#/plano', has('#plan .named', 20)],
    ['qué tren coger', '#/tren', says('#guide', /\w{20,}|\w+ \w+/)],
    ['tarjetas', '#/tarjetas', says('#cards', /€/)],
    ['copia de seguridad', '#/ir', async (p) => {
      await settings(p);
      await button(p, /Copia de seguridad/).tap();
      const [file] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), button(p, 'Guardar copia').tap()]);
      const text = require('fs').readFileSync(await file.path(), 'utf8');
      return text.includes('Patraix') && text.includes('habituales-v1');
    }],
    ['errores y comentarios, sin enviar', '#/ir', async (p) => { await settings(p); await button(p, /Reportar un error/).tap(); await wait(300); return has('dialog textarea')(p); }],
    ['trayecto en marcha y su mapa', link(metro, colon), async (p) => {
      if (await button(p, 'Iniciar trayecto').count() === 0) await p.locator('#plans summary, #plans button').first().tap();
      await button(p, 'Iniciar trayecto').tap({ timeout: 5000 });
      await wait(1500);
      if (!p.url().includes('#/viaje')) return false;
      await p.goto(`${BASE}#/viaje/mapa`);
      await wait(4000);
      return has('canvas')(p);
    }, { ms: 7000 }],
    ['licencia', 'licencia.html', says('body', /Renfe/)],
    ['privacidad', 'privacidad.html', says('body', /MetroBus/)],
  ];
  await Promise.all(Array.from({ length: 5 }, async () => { for (let t; (t = TASKS.shift());) await screen(...t); }));
  await browser.close();
  console.log(bad ? `${bad} pantallas con fallos` : 'Todas las pantallas bien');
  process.exit(bad ? 1 : 0);
})();
