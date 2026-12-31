// Comprueba que cada dirección lleva a su portal, en el buscador de la app y en el conector. Se ejecuta a diario: `node scripts/direcciones.mjs`.
// Los puntos son de portales de sitios públicos. Los marcados con * se han contrastado con otro mapa (OpenStreetMap o Google).
import { findAddress, searchPlaces } from '../places.js';
import { metres } from '../planner.js';
import { answer } from '../api/mcp.mjs';

const KNOWN = [
  ['Calle Hospital 32', 39.4708, -0.3833], // * el 30-12-2026 un punto puesto a ojo llevó a la calle Quevedo
  ["Carrer de l'Hospital, 32, 46001 València", 39.4708, -0.3833],
  ['Comisaría C/ Hospital 32', 39.4708, -0.3833],
  ['Plaza del Ayuntamiento 1', 39.4698, -0.3770], // *
  ["Plaça de l'Ajuntament 1", 39.4698, -0.3770],
  ['Calle Guillem de Castro 118', 39.4796, -0.3829], // * IVAM: el Catastro lo repite a 110 m
  ['Calle Xàtiva 24', 39.4669, -0.3775], // * Estació del Nord: el Catastro lo sitúa a 900 m
  ['Calle Colón 27', 39.4694, -0.3719],
  ['Av. Blasco Ibáñez 13', 39.4793, -0.3641],
  ['Calle de la Paz 5', 39.4736, -0.3744],
  ['Paseo de Neptuno 2', 39.4632, -0.3235], // los paseos vienen como «Polígono» en CartoCiudad
  ['Paseo Neptú / Neptuno 2, València', 39.4632, -0.3235], // tal como lo propone la propia app
  ['Paseo de Neptuno 2, Playa de las Arenas, Valencia 46011', 39.4632, -0.3235],
  ['Paseo de la Alameda 20', 39.4731, -0.3634],
];
const NONE = ['Calle Hospital 999', 'Calle Inventada 7']; // no existen: mejor decirlo que dar otro sitio
const NEAR = 80;

const DOWN = 75; // como en contraste.py

// Cortes durante la prueba: con ellos, un portal que falta no dice nada. Photon no cuenta: los portales salen de CartoCiudad.
let cuts = 0;
const real = globalThis.fetch;
globalThis.fetch = async (...args) => {
  const cut = String(args[0]).includes('photon') ? 0 : 1;
  try {
    const r = await real(...args);
    if (r.status === 403 || r.status === 429 || r.status >= 500) cuts += cut;
    return r;
  } catch (e) { cuts += cut; throw e; }
};

let fails = [];
const test = (name, at, lat, lon) => {
  const off = at ? Math.round(metres(at, { lat, lon })) : null;
  if (off == null || off > NEAR) fails.push(`${name}: ${off == null ? 'no se encuentra' : `a ${off} m de su sitio`}`);
  return off;
};
const again = async (fn) => { try { return await fn(); } catch { await new Promise((ok) => { setTimeout(ok, 3000); }); return fn(); } };
const ask = async (destino) => {
  const [, body] = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'planificar_trayecto', arguments: { origen: 'metro:71', destino, medio: 'metro', salir_a: '23:00' } } });
  const text = body.result?.content[0].text ?? '';
  const [, lat, lon] = decodeURIComponent(text.match(/#\/ir\/[^/]+\/([^/]+)/)?.[1] ?? '').match(/^p:([\d.-]+):([\d.-]+):/) ?? [];
  return { text, at: lat ? { lat: Number(lat), lon: Number(lon) } : null };
};

async function check() {
  await Promise.all(KNOWN.map(async ([text, lat, lon]) => {
    const [first] = await again(() => searchPlaces(text));
    const a = test(`Buscador, ${text}`, first && await first.locate(), lat, lon);
    const b = test(`Portal, ${text}`, (await again(() => findAddress(text)))?.place, lat, lon);
    console.log(`${text}: ${a} m y ${b} m`);
  }));
  for (const text of NONE) if ((await again(() => findAddress(text)))?.place) fails.push(`${text}: no existe y se ha dado un punto`);
  // Conector: la dirección escrita, y unas coordenadas equivocadas que llevan su nombre.
  for (const destino of ['Calle Hospital 32', '39.4699,-0.3815,Calle Hospital 32']) {
    const { text, at } = await ask(destino);
    test(`Conector, ${destino}`, at, 39.4708, -0.3833);
    if (!text.includes('Calle Hospital 32')) fails.push(`Conector, ${destino}: no dice la dirección`);
  }
  if ((await ask('39.4699,-0.3815,Calle Hospital 999')).at) fails.push('Conector: acepta coordenadas con una dirección que no existe');
}

for (const wait of [30000, 60000, 0]) {
  [fails, cuts] = [[], 0];
  try { await check(); } catch (e) {
    if (!cuts) throw e;
    fails.push(String(e));
  }
  if (!fails.length || !cuts) break; // si nadie se ha cortado, el fallo es de verdad
  console.log(`\nBuscador cortado ${cuts} veces.`);
  await new Promise((ok) => { setTimeout(ok, wait); });
}
console.log(fails.length ? `\nFallos:\n${fails.join('\n')}` : '\nTodas las direcciones llevan a su sitio.');
process.exit(!fails.length ? 0 : cuts ? DOWN : 1);
