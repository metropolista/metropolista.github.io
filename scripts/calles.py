"""Calles por las que se puede ir andando cerca de las paradas: genera calles/, para dibujar el camino a pie en el móvil.

- OpenStreetMap: las calles, caminos y escaleras (no hay otra fuente abierta con los pasos de peatones).
Un fichero por cuadro de 0,01 grados, calles/<latitud*100>_<longitud*100>.json: [calles, escaleras]. Cada calle es una lista
de enteros de 0,00001 grados: el primer punto y las diferencias con el anterior.
Son muchas consultas: solo se contrasta si han pasado FRESH días. Si la fuente no responde se conserva lo anterior (contraste.py).
"""
import collections, datetime, json, math, sys, time, urllib.parse

from accesos import OVERPASS, ROOT, Down, first
from contraste import DOWN, RECENT, last
from trazo import KX, pack, thin

FRESH = 4  # días; con el margen de contraste.py, nunca pasa más de una semana
AROUND = 1500  # metros alrededor de una parada
BLOCK = 8  # cuadros por lado en cada consulta
OUT = ROOT / 'calles'
NO = '["highway"!~"^(motorway|motorway_link|trunk|trunk_link|cycleway|construction|proposed|raceway|bus_guideway|busway|platform|corridor|elevator|rest_area|services|abandoned|razed|no)$"]'
REST = '["foot"!~"^(no|private|use_sidepath)$"]["indoor"!="yes"]["area"!="yes"]["service"!~"^(parking_aisle|drive-through)$"]'
ACCESS = '["access"!~"^(no|private)$"]'


def wanted():
    """Cuadros que tocan un círculo alrededor de alguna parada."""
    cells = set()
    for net in ('metro', 'bus', 'amb', 'tren'):
        for s in json.loads((ROOT / f'horarios/{net}/paradas.json').read_text('utf-8')):
            y, x = s[3] * 100, s[4] * 100
            dy, dx = AROUND / 1112, AROUND / 1112 / KX
            for i in range(math.floor(y - dy), math.floor(y + dy) + 1):
                for j in range(math.floor(x - dx), math.floor(x + dx) + 1):
                    if math.hypot(max(i - y, 0, y - i - 1) / dy, max(j - x, 0, x - j - 1) / dx) <= 1:
                        cells.add((i, j))
    return cells


def ask(data, tries=4):
    """Con tantas consultas seguidas siempre falla alguna: se insiste con pausas antes de darlo por caído."""
    for left in reversed(range(tries)):
        try:
            answer = json.loads(first(OVERPASS[:2], data, 90))
            if 'remark' not in answer:  # si no, se ha quedado a medias
                return answer
            why = Down(answer['remark'])
        except (Down, ValueError) as e:
            why = e
        if left:
            time.sleep(30)
    raise Down(why)


def query(block):
    box = ','.join(f'{v / 100:.2f}' for v in (block[0] * BLOCK, block[1] * BLOCK, (block[0] + 1) * BLOCK, (block[1] + 1) * BLOCK))
    ways = f'way["highway"]{NO}{REST}{ACCESS}({box});way["highway"]["foot"~"^(yes|designated|permissive)$"]["indoor"!="yes"]["area"!="yes"]({box});'
    steps = f'way["highway"="steps"]["indoor"!="yes"]{ACCESS}({box});'
    data = urllib.parse.urlencode({'data': f'[out:json][timeout:60];({ways})->.a;{steps}out ids;.a out skel geom qt;'}).encode()
    answer = ask(data)
    steps = {e['id'] for e in answer['elements'] if 'geometry' not in e}
    return {e['id']: (e['id'] in steps, [(round(p['lat'] * 1e5), round(p['lon'] * 1e5)) for p in e['geometry'] if p]) for e in answer['elements'] if 'geometry' in e}


def build(ways, cells):
    used = collections.Counter(p for _, points in ways.values() for p in points)
    out = {c: ([], []) for c in cells}
    for _, (steps, points) in sorted(ways.items()):
        points = [p for k, p in enumerate(points) if not k or p != points[k - 1]]
        if len(points) < 2:
            continue
        points = thin(points, {p for p in points if used[p] > 1})
        runs = []  # cada tramo va en el cuadro donde empieza
        for a, b in zip(points, points[1:]):
            c = (a[0] // 1000, a[1] // 1000)
            if runs and runs[-1][0] == c:
                runs[-1][1].append(b)
            else:
                runs.append((c, [a, b]))
        for c, run in runs:
            if c in out:
                out[c][steps].append(pack(run))
    return {c: v for c, v in out.items() if v[0] or v[1]}


def main():
    seen = last('calles')
    if (datetime.date.today() - seen).days < FRESH and OUT.exists() and '--ya' not in sys.argv:
        print('Calles contrastadas el', seen)
        sys.exit(RECENT)
    cells = wanted()
    blocks = sorted({(i // BLOCK, j // BLOCK) for i, j in cells})
    ways = {}
    try:
        for k, b in enumerate(blocks):
            ways.update(query(b))
            print(f'{k + 1}/{len(blocks)}', len(ways), flush=True)
            time.sleep(2)  # es un servicio gratuito
    except Down as e:
        print(f'{e}: no responde; se conservan las calles')
        sys.exit(DOWN)
    new = build(ways, cells)
    old = {f.name for f in OUT.glob('*.json')} if OUT.exists() else set()
    if len(ways) < 20000 or len(new) < 0.9 * len(old):
        raise SystemExit(f'Han cambiado las calles de OpenStreetMap: {len(ways)} calles, {len(new)} cuadros y antes {len(old)}')
    OUT.mkdir(exist_ok=True)
    names = set()
    for (i, j), value in new.items():
        names.add(f'{i}_{j}.json')
        (OUT / f'{i}_{j}.json').write_text(json.dumps(value, separators=(',', ':')) + '\n', 'utf-8')
    for name in old - names:
        (OUT / name).unlink()
    print(len(new), 'cuadros y', len(ways), 'calles')


if __name__ == '__main__':
    main()
