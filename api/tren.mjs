// Intermediario para Vercel: trenes de Cercanías València en marcha y avisos, del directo de Renfe (GTFS-RT, CC BY 4.0),
// que no se puede consultar desde otra página y trae toda España.
import { dayDiff, valenciaNow } from '../timetable.js';

const SOURCE = 'https://gtfsrt.renfe.com';
const CORE = '40'; // núcleo de València en los códigos de Renfe

const day = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
/** Número del tren dentro de su código («4065V24334C6»); vacío si no es de València. */
const number = (id) => String(id ?? '').match(new RegExp(`^${CORE}\\d\\d[A-Z](\\d+)(?:C\\d+|ER\\d+)$`))?.[1] ?? '';

/**
 * [{ num, date, stop, at, cancelled, platform: { stop, name } }]. `stop`: la próxima parada; `at`: cuándo llega, en minutos desde las 00:00
 * de `date`, el día de servicio. Renfe solo da la próxima parada y solo de los trenes que ya han salido o están a punto.
 */
export function parseTrains(updates, positions) {
  if (!Array.isArray(updates?.entity)) throw new Error('Formato desconocido');
  const platforms = new Map();
  for (const { vehicle: v } of positions?.entity ?? []) {
    const num = number(v?.trip?.tripId);
    const name = v?.vehicle?.label?.match(/-PLATF\.\((\w{1,4})\)/)?.[1];
    if (num && name && v.stopId) platforms.set(num, { stop: String(v.stopId), name });
  }
  return updates.entity.flatMap(({ tripUpdate: u }) => {
    const num = number(u?.trip?.tripId);
    if (!num || !/^\d{8}$/.test(u.trip.startDate)) return [];
    const date = day(u.trip.startDate);
    if (u.trip.scheduleRelationship === 'CANCELED') return [{ num, date, cancelled: true }];
    const next = u.stopTimeUpdate?.[0];
    const seconds = Number(next?.arrival?.time ?? next?.departure?.time);
    if (!next?.stopId || !seconds) return [];
    const then = valenciaNow(new Date(seconds * 1000));
    return [{ num, date, stop: String(next.stopId), at: dayDiff(then.date, date) * 1440 + then.minute, platform: platforms.get(num) }];
  });
}

const OLD = 30 * 86400; // lo que lleva más de un mes avisado ya está en el horario
/** [{ lines, text: { es, ca }, url }]. Renfe manda los dos textos marcados como castellano, siempre en ese orden. */
export function parseNotices(alerts, now = Date.now() / 1000) {
  if (!Array.isArray(alerts?.entity)) throw new Error('Formato desconocido');
  return alerts.entity.flatMap(({ alert: a }) => {
    const lines = [...new Set((a?.informedEntity ?? []).map((x) => x.routeId ?? '').filter((r) => r.startsWith(CORE)).map((r) => r.match(/C\d+$/)?.[0]).filter(Boolean))].sort();
    const periods = a?.activePeriod ?? [];
    const current = !periods.length || periods.some((p) => Number(p.start ?? 0) <= now && Number(p.end ?? Infinity) >= now && now - Number(p.start ?? now) < OLD);
    const texts = (a?.descriptionText?.translation ?? []).map((t) => String(t.text ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!lines.length || !current || !texts.length) return [];
    const url = texts[0].match(/https:\/\/(?:www|grupo)\.renfe\.com\/[^\s]+/)?.[0] ?? '';
    return [{ lines, text: { es: texts[0], ca: texts[1] ?? texts[0] }, url }];
  });
}

/**
 * [{ stop, name, closed, toward, track }]: ascensores averiados y, con `closed`, estaciones a las que Renfe no garantiza el acceso.
 * A veces solo da la línea: entonces `stop` va vacío y queda el nombre. Siguen valiendo por antiguos que sean, hasta que Renfe los quita.
 */
export function parseAccess(alerts, now = Date.now() / 1000) {
  if (!Array.isArray(alerts?.entity)) throw new Error('Formato desconocido');
  return alerts.entity.flatMap(({ alert: a }) => {
    const ids = a?.informedEntity ?? [];
    const stop = ids.map((x) => String(x.stopId ?? '')).find((s) => /^6[4-9]\d{3}$/.test(s)) ?? '';
    if (!stop && !ids.some((x) => x.routeId?.startsWith(CORE))) return [];
    if ((a.activePeriod ?? []).length && !a.activePeriod.some((p) => Number(p.start ?? 0) <= now && Number(p.end ?? Infinity) >= now)) return [];
    const text = String(a.descriptionText?.translation?.[0]?.text ?? '').replace(/\s+/g, ' ');
    const closed = /no garantiza (?:la )?accesibilidad|no es accesible|estación inaccesible/i.test(text);
    if (!closed && !(/ascensor/i.test(text) && /fuera de servicio|averiad|avería/i.test(text))) return [];
    const name = text.match(/estación de (.+?)(?: para |,| se encuentra| no es )/i)?.[1].trim() ?? '';
    if (!stop && !name) return [];
    const [, toward = '', track = ''] = text.match(/sentido (.+?) de vías? ([\d-]+)/i) ?? [];
    return [{ stop, name, closed, toward, track }];
  });
}

const ask = async (name) => {
  const r = await fetch(`${SOURCE}/${name}.json`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://metropolista.github.io');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Solo lectura' });
  // Sin las vías o los avisos, lo demás sigue sirviendo.
  const [updates, positions, alerts] = await Promise.allSettled(['trip_updates', 'vehicle_positions', 'alerts'].map(ask));
  try {
    if (updates.status === 'rejected') throw updates.reason;
    const trains = parseTrains(updates.value, positions.value);
    let notices = null;
    try { notices = parseNotices(alerts.value); } catch (e) { console.error(alerts.reason ?? e); }
    let access = null;
    try { access = parseAccess(alerts.value); } catch { /* ya se ha anotado arriba */ }
    // Compartido entre visitas: como mucho una consulta cada 20 segundos, lo que tarda Renfe en cambiarlo.
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=20');
    return res.status(200).json({ trains, notices, access });
  } catch (e) {
    console.error(e);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Renfe no responde' });
  }
}
