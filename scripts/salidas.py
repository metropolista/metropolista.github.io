"""Salidas a la calle de las estaciones de metro: genera salidas.json.

- OpenStreetMap: posición y nombre de cada salida (Metrovalencia no publica la lista).
- Ajuntament de València, «FGV Bocas»: posición de las bocas, sin nombre. Sirve para contrastar.
Solo entran las estaciones con varias salidas en las que cada boca del Ajuntament tiene una de OpenStreetMap al lado.
Un nombre que falta, o que no distingue una salida de otra, se queda vacío: nunca se inventa.
Si una fuente no responde se conserva el fichero anterior y se termina con DOWN (contraste.py).
"""
import collections, json, re, sys, urllib.parse

from accesos import BOX, OVERPASS, ROOT, Down, first, metres, plain
from contraste import DOWN

CITY = 'https://geoportal.valencia.es/server/rest/services/OPENDATA/Trafico/MapServer/220/query?where=1=1&outFields=*&f=geojson'
MATCH = 20  # metros entre la misma boca en las dos fuentes
APART = 60  # metros a partir de los que dos salidas con el mismo nombre no se pueden confundir
REACH = 300  # metros hasta la estación
OUT = ROOT / 'salidas.json'


def label(name, station):
    name = re.sub(r'^(Eixida|Sortida|Salida) (a|de) ', '', name.strip())
    name = re.sub(r"^(Carrer (de |d')?|Calle (de )?|C\. ?)", 'C/ ', name)
    return '' if plain(name) == plain(station) else name


def build(stops, osm, city):
    near = lambda lat, lon: min((metres(lat, lon, s[3], s[4]), s[0]) for s in stops)
    exits = collections.defaultdict(list)
    names = {s[0]: s[1] for s in stops}
    for e in osm:
        t = e['tags']
        if t.get('access') in ('private', 'no') or t.get('highway') == 'elevator' or t.get('name', '').startswith('Ascensor'):
            continue
        dist, at = near(e['lat'], e['lon'])
        if dist <= REACH:
            exits[at].append([round(e['lat'], 6), round(e['lon'], 6), label(t.get('name', ''), names[at])])
    # Las bocas se agrupan por el nombre que les da el Ajuntament: su código de estación no es el de la app.
    groups = collections.defaultdict(list)
    for f in city:
        lon, lat = f['geometry']['coordinates'][:2]
        groups[f['properties']['denominacion']].append((lat, lon))
    doors = collections.defaultdict(list)
    for v in groups.values():
        dist, at = near(sum(x[0] for x in v) / len(v), sum(x[1] for x in v) / len(v))
        doors[at] += v
    out = {}
    for s in stops:
        mine, theirs = sorted(exits[s[0]]), doors[s[0]]
        if len(mine) < 2 or len(theirs) < 2 or any(min(metres(*d, x[0], x[1]) for x in mine) > MATCH for d in theirs):
            continue
        # «C/ Tal» no sirve si otra salida lejana se llama igual o «C/ Tal - Hospital».
        vague = {a[2] for a in mine for b in mine if a[2] and (b[2] == a[2] or b[2].startswith(a[2] + ' - ')) and metres(*a[:2], *b[:2]) > APART}
        out[s[0]] = [[a, b, '' if n in vague else n] for a, b, n in mine]
    return out


def main():
    stops = json.loads((ROOT / 'horarios/metro/paradas.json').read_text('utf-8'))
    old = json.loads(OUT.read_text('utf-8')) if OUT.exists() else {}
    query = f'[out:json][timeout:80];node["railway"="subway_entrance"]({BOX});out;'
    try:
        osm = json.loads(sys.stdin.read() if '--stdin' in sys.argv else first(OVERPASS, urllib.parse.urlencode({'data': query}).encode(), 90))['elements']
        city = json.loads(first([CITY] * 3))['features']
    except Down as e:
        print(f'{e} no responde; se conserva salidas.json')
        sys.exit(DOWN)
    out = build(stops, osm, city)
    if len(osm) < 80 or len(city) < 150 or len(out) < 0.7 * len(old):
        raise SystemExit(f'Han cambiado las fuentes de las salidas: {len(osm)} en OpenStreetMap, {len(city)} del Ajuntament, {len(out)} estaciones')
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf-8')
    print(len(out), 'estaciones con salidas contrastadas;', sum(all(x[2] for x in v) for v in out.values()), 'con todas con nombre')


if __name__ == '__main__':
    main()
