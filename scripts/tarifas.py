"""Avisa si cambian las reglas de zonas o las tarifas en la web de Metrovalencia.

Uso: python3 scripts/tarifas.py            compara con scripts/tarifas.json; si algo cambia, dice qué y termina con error
     python3 scripts/tarifas.py --guardar  da por revisada la versión publicada (después de comprobar zones.js, tarjetas.js y los textos de app.js)
"""
import hashlib, html, http.client, json, pathlib, re, sys, time, urllib.request

from contraste import DOWN

WEB = 'https://www.metrovalencia.es/es/'
COPY = pathlib.Path(__file__).with_name('tarifas.json')
# página: (principio, final) de cada parte que interesa
PARTS = {
    'preguntas-frecuentes/': [('¿Qué combinación zonal necesito?', '¿Qué necesito para viajar en Metrovalencia?'),
                              ('¿Qué ventajas tiene la tarjeta única SUMA?', 'SUMA: ¿Tengo que comprar una nueva tarjeta?'),
                              ('¿Cuánto tiempo dura el transbordo gratuito?', 'Por ejemplo')],
    'nuestras-tarifas/': [('Tarifas y ámbito zonal de los Títulos de coordinación', 'Es el soporte habitual'),
                          ('Títulos válidos para viajar en la red de metro y tranvía', 'Es el soporte habitual')],
    'nuestras-tarifas-temporales/': [('Nuestras tarifas temporales', 'Emisión del título Móbilis30')],
}


def text(page):
    for wait in (20, 60, 120, None):  # la web rechaza a veces conexiones muy seguidas
        try:
            s = urllib.request.urlopen(WEB + page, timeout=60).read().decode('utf-8')
            break
        except (OSError, http.client.HTTPException) as e:
            if getattr(e, 'code', None) in (404, 410):
                raise  # no es una caída: la página ya no está ahí
            if wait is None:
                print(f'{WEB}{page} no responde: {e}', file=sys.stderr)
                sys.exit(DOWN)
            time.sleep(wait)
    s = re.sub(r'(?s)<(script|style)\b.*?</\1>', ' ', s)
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s)))


def current():
    """Huella de cada parte. No se guarda el texto, que es de Metrovalencia."""
    out = {}
    for page, parts in PARTS.items():
        s = text(page)
        for a, b in parts:
            i = s.find(a)
            j = s.find(b, i + 1)
            if i < 0 or j < 0:
                raise SystemExit(f'La página {WEB}{page} ha cambiado de forma: no se encuentra «{a if i < 0 else b}».')
            out[f'{page} · {a}'] = hashlib.sha256(s[i:j].strip().encode()).hexdigest()[:16]
    return out


now = current()
if '--guardar' in sys.argv:
    COPY.write_text(json.dumps(now, ensure_ascii=False, indent=1) + '\n', 'utf-8')
else:
    seen = json.loads(COPY.read_text('utf-8'))
    changed = [k for k in {**seen, **now} if seen.get(k) != now.get(k)]
    if changed:
        raise SystemExit('Han cambiado las reglas de zonas o las tarifas de Metrovalencia:\n' + '\n'.join(f'- {WEB}{k}' for k in changed)
                         + '\nRevisa zones.js, tarjetas.js y los textos de app.js, y después ejecuta scripts/tarifas.py --guardar.')
