// Ajuste «Usar mi ubicación» y la posición que usa la app por su cuenta. Vive solo en memoria: no se guarda.
import { metres } from './planner.js';

const KEY = 'ubicacion';
const ORDER = 'orden-paradas';
const MOVED = 150; // metros: por debajo se considera el mismo sitio, para que nada cambie de orden solo
const ROUGH = 2000; // metros de margen a partir de los que una posición no sirve
const FRESH = 60000;
const OLD = 5 * 60000;

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* almacenamiento bloqueado */ } };
let choice = read(KEY); // 'si', 'no' o nada si no se ha tocado: entonces manda el permiso que ya tenga el navegador
let order = read(ORDER);
let granted = false;
let refused = false; // permiso negado: no se vuelve a preguntar hasta tocar el ajuste
let here = null; // { lat, lon }: el mismo objeto mientras no se cambie de sitio
let at = 0;
let asking = null;
let onMove = () => {};

export const useLocation = () => choice !== 'no' && !refused && (choice === 'si' || granted);
/** Elegido «No» a propósito: ni siquiera durante un trayecto en marcha. */
export const locationOff = () => choice === 'no';
/** Orden elegido para las paradas favoritas. Por cercanía de entrada, pero sin ubicación se usa el de la persona. */
export const wantsNearest = () => order !== 'mio';
export const nearestFirst = () => wantsNearest() && !!position();
export const position = () => (useLocation() ? here : null);
/** `fn()` se llama cuando se sabe dónde está la persona, cuando ha cambiado de sitio y al cambiar los ajustes. */
export const onPosition = (fn) => { onMove = fn; };

async function permission() {
  const state = await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state, () => '');
  granted = state === 'granted';
  if (granted) refused = false;
  if (state === 'denied') refused = true;
}
const ask = (options) => new Promise((ok) => {
  if (!navigator.geolocation) { ok(false); return; }
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    refused = false;
    if (c.accuracy <= ROUGH) {
      const now = { lat: c.latitude, lon: c.longitude };
      const moved = !here || metres(here, now) > MOVED;
      at = Date.now();
      if (moved) { here = now; if (useLocation()) onMove(); }
    }
    ok(true);
  }, (e) => { if (e.code === 1) { refused = true; here = null; } ok(e.code !== 1); }, options);
});

/** Pone al día la posición si hace falta. Quien no puede esperar usa `soon`. */
export function locate() {
  asking ??= permission().then(() => (useLocation() && Date.now() - at > FRESH ? ask({ maximumAge: FRESH, timeout: 15000 }) : null)).finally(() => { asking = null; });
  return asking;
}
/** Espera un momento a la posición si la que hay es vieja; si llega más tarde, avisa `onPosition`. */
export async function soon() {
  const search = locate();
  if (Date.now() - at > OLD) await Promise.race([search, new Promise((ok) => { setTimeout(ok, 1500); })]);
  return position();
}

/** Desde los ajustes. Devuelve false si el navegador no da permiso. */
export async function setLocation(on) {
  if (!on) {
    choice = 'no'; here = null; at = 0;
    write(KEY, choice);
    onMove();
    return true;
  }
  if (!await ask({ maximumAge: FRESH, timeout: 15000 })) return false;
  choice = 'si';
  write(KEY, choice);
  onMove();
  return true;
}
/** Orden de las paradas favoritas: 'cerca' o 'mio'. Por cercanía hace falta la ubicación: devuelve false si el navegador no la da. */
export async function setOrder(value) {
  order = value;
  write(ORDER, value);
  const ok = value === 'mio' || useLocation() || await setLocation(true);
  onMove();
  return ok;
}
permission();
