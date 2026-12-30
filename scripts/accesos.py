"""Accesibilidad de las estaciones: genera accesos.json.

- Web de Metrovalencia: qué estaciones tienen plataforma entre andén y tren.
- OpenStreetMap: dónde están en la calle las bocas y los ascensores (Metrovalencia no lo publica).
Si una fuente no responde se conserva el fichero anterior, y solo es un error si lleva MAX_AGE días sin contrastarse.
Lo que no consta en la fuente se queda sin dato: nunca se supone que algo es accesible.
"""
import collections, datetime, html, json, math, pathlib, re, sys, time, unicodedata, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = 'https://www.metrovalencia.es/es/accesibilidad/'
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'] * 2  # a ratos no responden
STREET = 'https://www.cartociudad.es/geocoder/api/geocoder/reverseGeocode?'
BOX = '39.05,-0.66,39.70,-0.30'
NEAR = 300  # metros hasta el acceso; si en el mapa no consta que sea de la estación, 100
ALIAS = {'aragon': 'arago', 'rosas': 'roses'}  # la web escribe así Aragó y Roses
TRAM = {'4', '6', '8', '10'}


MAX_AGE = 7
OUT = ROOT / 'accesos.json'


class Down(Exception):
    """Una fuente no responde, que no es lo mismo que haber cambiado."""


def get(url, data=None, wait=30):
    req = urllib.request.Request(url, data, {'User-Agent': 'metropolista'})
    return urllib.request.urlopen(req, timeout=wait).read().decode('utf-8')


def first(urls, data=None, wait=30):
    """La primera respuesta, probando en orden."""
    for url in urls:
        try:
            return get(url, data, wait)
        except OSError as e:
            print(url, e, file=sys.stderr)
            time.sleep(5)
    raise Down(urls[0])


def plain(s):
    return re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFD', s.lower()).encode('ascii', 'ignore').decode())


def metres(a, b, c, d):
    return math.hypot((a - c) * 111320, (b - d) * 111320 * math.cos(math.radians(a)))


def street(lat, lon):
    """«Calle, número» más cercano, para los ascensores sin nombre en el mapa."""
    try:
        a = json.loads(get(STREET + urllib.parse.urlencode({'lat': lat, 'lon': lon})))
        kind, name = (a.get('tip_via') or '').capitalize(), (a.get('address') or '').split(' / ')[0].title()
        name = re.sub(r'^(.*) (La|El|Les|Els)$', r'\2 \1', name)
        name = re.sub(r'\b(De|Del|La|El|I|Y|Dels|Les)\b(?!$)', lambda m: m[0].lower() if m.start() else m[0], name)
        kind = {'Poligono': 'Polígono', 'Gran via': 'Gran Via'}.get(kind, kind)
        name = re.sub(r'\b[XVI]+i+\b', lambda m: m[0].upper(), name)
        return f"{kind} {name}{', ' + str(a['portalNumber']) if a.get('portalNumber') else ''}".strip()
    except (OSError, ValueError, KeyError):
        return None


def update(old):
    stops = json.loads((ROOT / 'horarios/metro/paradas.json').read_text('utf-8'))
    text = html.unescape(re.sub(r'<[^>]+>', '\n', first([WEB] * 3)))
    if 'Todas las estaciones y paradas de la red disponen de recorrido adaptado' not in text:
        raise SystemExit(f'Ha cambiado el texto de accesibilidad de {WEB}')
    part = text[text.index('disponen de plataforma son:'):text.index('Para las estaciones que no disponen de rampa')]
    names = {plain(x) for x in part.split('\n')[1:] if x.strip()}
    names = {ALIAS.get(n, n) for n in names}
    lost = names - {plain(s[1]) for s in stops}
    query = f'[out:json][timeout:80];(node["railway"="subway_entrance"]({BOX});node["highway"="elevator"]({BOX});way["highway"="elevator"]({BOX}););out center tags;'
    found = json.loads(sys.stdin.read() if '--stdin' in sys.argv else first(OVERPASS, urllib.parse.urlencode({'data': query}).encode(), 90))['elements']
    if len(found) < 100:
        raise SystemExit('OpenStreetMap ha devuelto muy pocos accesos')
    doors = collections.defaultdict(list)
    known = {(d[0], d[1]): d[3] for v in old.values() if isinstance(v, dict) for d in v['doors']}
    for e in found:
        at, t = e.get('center', e), e.get('tags', {})
        lift = t.get('highway') == 'elevator'
        if t.get('access') in ('private', 'no') or t.get('building'):
            continue
        # Solo los que llegan a la calle: los que unen dos plantas subterráneas no sirven para entrar.
        if lift and t.get('railway') != 'subway_entrance' and 'level' in t and '0' not in t['level'].split(';'):
            continue
        sure = t.get('railway') == 'subway_entrance' or 'Ferrocarrils' in t.get('operator', '') or bool(t.get('name'))
        dist, s = min((metres(at['lat'], at['lon'], s[3], s[4]), s) for s in stops)
        if dist > (NEAR if sure else 100):
            continue
        name = t.get('name', '')
        if plain(name) in ('', plain(s[1])) or name.startswith('Ascensor de l'):
            name = street(at['lat'], at['lon']) if lift or t.get('wheelchair') == 'yes' else ''
            # Si CartoCiudad no responde, el nombre que ya tenía.
            name = known.get((round(at['lat'], 6), round(at['lon'], 6)), '') if name is None else name and f'Junto a {name}'
        name = re.sub(r'^Ascensor ', '', name)
        # lift: con ascensor; maybe: ascensor sin confirmar; ramp: acceso adaptado sin ascensor; stairs: sin acceso adaptado; '': no consta
        kind = ('lift' if sure else 'maybe') if lift else {'yes': 'ramp', 'designated': 'ramp', 'no': 'stairs'}.get(t.get('wheelchair'), '')
        doors[s[0]].append([round(at['lat'], 6), round(at['lon'], 6), kind, name])
    out = {}
    for s in stops:
        kind = 'tram' if set(s[2]) <= TRAM else 'yes' if plain(s[1]) in names else '' if lost and plain(s[1]).startswith(tuple(l[:8] for l in lost)) else 'no'
        out[s[0]] = {'platform': kind, 'doors': sorted(doors[s[0]])}
    # La fecha se renueva cada dos días si no cambia nada más, para no publicar a diario.
    same = {k: v for k, v in old.items() if k != 'contrastado'} == out
    out['contrastado'] = old['contrastado'] if same and age(old) < 2 else str(datetime.date.today())
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf-8')
    rows = [v for v in out.values() if isinstance(v, dict)]
    print(len(rows), 'estaciones;', sum(any(d[2] == 'lift' for d in v['doors']) for v in rows), 'con ascensor situado;',
          sum(bool(v['doors']) for v in rows), 'con algún acceso; nombres sin casar:', lost, collections.Counter(v['platform'] for v in rows))


def age(old):
    """Días desde el último contraste."""
    return (datetime.date.today() - datetime.date.fromisoformat(old.get('contrastado', '2000-01-01'))).days


def main():
    old = json.loads(OUT.read_text('utf-8')) if OUT.exists() else {}
    try:
        update(old)
    except Down as e:
        print(f'{e} no responde; se conserva accesos.json, contrastado hace {age(old)} días')
        if age(old) >= MAX_AGE:
            raise SystemExit(f'Van {age(old)} días sin poder contrastar la accesibilidad')


main()
