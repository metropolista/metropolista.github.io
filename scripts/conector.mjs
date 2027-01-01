// Comprueba que el conector responde, con el horario publicado y sin red: node scripts/conector.mjs
// Usa código de la app: hay que pasarlo al cambiar timetable.js, combine.js, cambios.js, planner.js, places.js o enlace.js.
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
globalThis.fetch = async (url) => {
  const file = new URL(`.${new URL(String(url)).pathname}`, root);
  if (!fs.existsSync(file)) throw new Error('Sin red');
  return new Response(fs.readFileSync(file));
};
const { answer } = await import('../api/mcp.mjs');
let bad = 0;
for (const [name, args] of [
  ['buscar_parada', { lugar: 'Colón' }],
  ['proximas_salidas', { parada: 'Colón' }],
  ['buscar_parada', { lugar: 'tren:65000' }],
  ['proximas_salidas', { parada: 'amb:1319' }],
  ['planificar_trayecto', { origen: 'amb:1319', destino: 'amb:3590' }],
  ['proximas_salidas', { parada: 'tren:65000' }],
  ['planificar_trayecto', { origen: 'tren:65000', destino: 'Silla', salir_a: '23:59' }],
  ['planificar_trayecto', { origen: 'Patraix', destino: 'Sagunt', medio: 'metro_y_cercanias', llegar_antes_de: '23:30' }],
  ['planificar_trayecto', { origen: 'Patraix', destino: 'Colón' }],
  ['planificar_trayecto', { origen: 'Patraix', destino: 'Colón', medio: 'metro', salir_a: '23:30' }],
  ['planificar_trayecto', { origen: 'Patraix', destino: 'Colón', llegar_antes_de: '23:45' }],
]) {
  const [, { result, error }] = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  if (error || result.isError) { bad++; console.error('Mal:', name, args, error ?? result.content[0].text); }
}
console.log(bad ? `${bad} fallos` : 'Conector correcto');
process.exit(bad ? 1 : 0);
