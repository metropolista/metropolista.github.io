// Apuntes de medir.js, para Vercel: cada envío se guarda como comentario en una incidencia del repositorio privado del buzón.
// Usa BUZON_REPO y BUZON_TOKEN, como api/comentarios.mjs. Solo entra quien tiene la clave del enlace: aquí está su huella.
import { createHash, timingSafeEqual } from 'node:crypto';

const APP = 'https://metropolista.github.io';
const KEY = Buffer.from('f7a52909b612e88540309b810587d69634980e38d31fa54f40ceb624d2ab26e6', 'hex');
const ISSUE = 2; // incidencia donde se guardan

export const valid = (body) => typeof body?.clave === 'string' && timingSafeEqual(createHash('sha256').update(body.clave).digest(), KEY)
  && typeof body.datos === 'string' && body.datos.length <= 60000 && /^H4sI[A-Za-z\d+/]+={0,2}$/.test(body.datos);

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', APP);
  res.setHeader('Access-Control-Allow-Methods', 'POST');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Solo envíos' });
  let ok = false;
  try { ok = valid(req.body); } catch { /* Vercel lanza un error si el JSON no vale */ }
  if (!ok) return res.status(403).json({ error: 'No admitido' });
  const { BUZON_REPO: repo, BUZON_TOKEN: token } = process.env;
  if (!repo || !token || !ISSUE) return res.status(503).json({ error: 'Sin configurar' });
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/issues/${ISSUE}/comments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'metropolista' },
      body: JSON.stringify({ body: req.body.datos }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`GitHub: HTTP ${r.status}`);
    return res.status(201).json({ ok: true });
  } catch (e) {
    console.error(e.message);
    return res.status(502).json({ error: 'No se ha podido guardar' });
  }
}
