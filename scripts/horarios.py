"""Convierte los GTFS de Metrovalencia, la EMT, MetroBus y Renfe Cercanías en ficheros pequeños por parada.

Uso: python3 scripts/horarios.py [metro=fichero.zip] [bus=fichero.zip] [amb=fichero.zip] [tren=fichero.zip]
Sin argumentos los descarga todos. Si uno falla, conserva sus ficheros anteriores,
actualiza los otros y termina con error: DOWN si solo es que no responde (contraste.py).
"""
import collections, csv, datetime, hashlib, http.client, io, json, pathlib, re, shutil, sys, time, urllib.request, zipfile

from contraste import DOWN
from especiales import special
from trazo import pack, thin

ROOT = pathlib.Path(__file__).resolve().parent.parent
OPENDATA = 'https://opendata.vlci.valencia.es/dataset/ab058cf8-ad3e-4d9c-ac89-0c6367ecf351/resource/c81b69e6-c082-44dc-acc6-66fc417b4e66/download/google_transit.zip'
# red: (dirección, mínimo de paradas para darlo por bueno)
FEEDS = {
    'metro': ('https://www.metrovalencia.es/google_transit_feed/google_transit.zip', 100),
    'bus': (OPENDATA, 800),
    'amb': ('https://gateway.softoursistemas.com/auth/public/gtfs/atmv-publico/active', 800),  # MetroBus
    'tren': ('https://ssl.renfe.com/ftransit/Fichero_CER_FOMENTO/fomento_transit.zip', 50),
}
CORE = '40'  # núcleo de València en los códigos de Renfe, que publica toda España junta
WEEK = 'monday tuesday wednesday thursday friday saturday sunday'.split()


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')), 'utf-8')


def day(text):
    return datetime.datetime.strptime(text.strip(), '%Y%m%d').date()


def renfe(data):
    """Lo de València en un GTFS aparte: el de Renfe trae toda España (más de 10 millones de horas) y rellena los campos con espacios.

    Los tramos que hace un autobús en vez del tren se llaman «C3 bus», para que se sepa antes de ir a la estación.
    """
    z = zipfile.ZipFile(io.BytesIO(data))

    def rows(name):
        with z.open(name) as f:
            lines = ([c.strip() for c in row] for row in csv.reader(io.TextIOWrapper(f, 'utf-8-sig')))
            head = next(lines)
            yield from (dict(zip(head, row)) for row in lines)

    routes = {r['route_id']: r for r in rows('routes.txt') if r['route_id'].startswith(CORE)}
    for r in routes.values():
        if r['route_type'] == '3':
            r['route_short_name'] += ' bus'
    trips = {t['trip_id']: t for t in rows('trips.txt') if t['route_id'] in routes}
    services = {t['service_id'] for t in trips.values()}
    times = []
    with z.open('stop_times.txt') as f:
        head = [c.strip() for c in f.readline().decode('utf-8-sig').split(',')]
        trip = head.index('trip_id')
        known = {t.encode() for t in trips}
        for row in f:  # sin montar cada fila: casi ninguna es de aquí
            if row.split(b',', trip + 1)[trip].strip() in known:
                times.append(dict(zip(head, (c.strip() for c in row.decode().split(',')))))
    used = {t['stop_id'] for t in times}
    for t in trips.values():  # el autobús no va por la vía: sin trazado, sus paradas se unen en línea recta
        if routes[t['route_id']]['route_type'] == '3':
            t['shape_id'] = ''
    drawn = {t.get('shape_id') for t in trips.values()}
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as small:
        for name, table in (('routes.txt', list(routes.values())), ('trips.txt', list(trips.values())), ('stop_times.txt', times),
                            ('calendar.txt', [c for c in rows('calendar.txt') if c['service_id'] in services]), ('stops.txt', [s for s in rows('stops.txt') if s['stop_id'] in used]), ('shapes.txt', [s for s in rows('shapes.txt') if s['shape_id'] in drawn])):
            if not table:
                raise ValueError(f'Renfe: nada de València en {name}')
            text = io.StringIO()
            w = csv.DictWriter(text, table[0])
            w.writeheader()
            w.writerows(table)
            small.writestr(name, text.getvalue())
    return out.getvalue()


def train(trip):
    """Número del tren dentro de su código («4065V24334C6»): es el que trae el directo de Renfe."""
    m = re.fullmatch(r'\d{4}[A-Z](\d+)(?:C\d+|ER\d+)', trip)
    if not m:
        raise ValueError(f'código de tren desconocido: {trip}')
    return m[1]


def convert(net, data, min_stops):
    z = zipfile.ZipFile(io.BytesIO(data))

    def rows(name):
        with z.open(name) as f:
            yield from csv.DictReader(io.TextIOWrapper(f, 'utf-8-sig'), skipinitialspace=True)

    active = collections.defaultdict(set)
    if 'calendar.txt' in z.namelist():
        for c in rows('calendar.txt'):
            d, end = day(c['start_date']), day(c['end_date'])
            while d <= end:
                if c[WEEK[d.weekday()]].strip() == '1':
                    active[d].add(c['service_id'])
                d += datetime.timedelta(1)
    if 'calendar_dates.txt' in z.namelist():
        for c in rows('calendar_dates.txt'):
            (active[day(c['date'])].add if c['exception_type'].strip() == '1' else active[day(c['date'])].discard)(c['service_id'])

    line = {r['route_id']: r['route_short_name'].strip() for r in rows('routes.txt')}
    trips = {t['trip_id']: t for t in rows('trips.txt')}
    today = datetime.date.today()
    first = today - datetime.timedelta(today.weekday() + 7)  # por semanas, para no cambiar ficheros a diario
    stop_rows = {s['stop_id']: s for s in rows('stops.txt')}
    name = {i: s['stop_name'].strip() for i, s in stop_rows.items()}

    calls = collections.defaultdict(list)
    limits = collections.defaultdict(list)  # MetroBus: paradas en las que solo se baja (1) o solo se sube (2)
    for s in rows('stop_times.txt'):
        h, m, _s = map(int, s['departure_time'].split(':'))
        calls[s['trip_id']].append((int(s['stop_sequence']), s['stop_id'], h * 60 + m))
        if net == 'amb':
            limits[s['trip_id']].append((int(s['stop_sequence']), (s['pickup_type'] == '1') + 2 * (s['drop_off_type'] == '1')))
    limits = {trip: [x for _, x in sorted(list_)] for trip, list_ in limits.items()}
    guess, news = complete(active, trips, calls, line) if net == 'amb' else {}, []
    by_service = collections.defaultdict(lambda: collections.defaultdict(set))
    for trip, stops in calls.items():
        stops.sort()
        t = trips[trip]
        end = name[stops[-1][1]] if net == 'metro' else t['trip_headsign'].strip() or name[stops[-1][1]]
        if net == 'amb':  # en muchas de la ciudad solo se baja: salen sin líneas, pero sirven para llegar
            for _, stop, _at in stops:
                by_service[stop]
        for n, (_, stop, at) in enumerate(stops[:-1]):  # en la última parada nadie sube
            if net == 'amb' and limits[trip][n] & 1:
                continue
            by_service[stop][t['service_id']].add((line[t['route_id']], end, at))
    days = {d: frozenset(s) for d, s in active.items() if s and d >= first}

    if today not in days or len(by_service) < min_stops:
        raise ValueError(f'GTFS sospechoso: {len(days)} días, {len(by_service)} paradas, hoy {"sí" if today in days else "no"} incluido')

    # Cada tipo de día se llama con una huella de sus viajes: no depende del orden ni de la semana, y un
    # fichero de otra versión no encaja en vez de dar las horas de otro día.
    content = collections.defaultdict(list)
    for trip, stops in calls.items():
        t = trips[trip]
        content[t['service_id']].append((line[t['route_id']], t['trip_headsign'].strip(), [s[1:] for s in stops], *([train(trip)] if net == 'tren' else [limits[trip], t['direction_id']] if net == 'amb' else [])))
    kinds = {}
    for s in dict.fromkeys(days[d] for d in sorted(days)):
        runs = sorted(json.dumps(r, ensure_ascii=False) for service in s for r in content[service])
        kinds[s] = 'd' + hashlib.sha256('\n'.join(runs).encode()).hexdigest()[:10]
    if len(set(kinds.values())) < len({tuple(sorted(json.dumps(r) for x in s for r in content[x])) for s in kinds}):
        raise ValueError('dos tipos de día con la misma huella')
    out = ROOT / 'horarios' / net
    if net == 'amb' and (out / 'paradas.json').exists():
        before = {l for s in json.loads((out / 'paradas.json').read_text('utf-8')) for l in s[2]}
        known = json.loads((out / 'dias.json').read_text('utf-8')).get('guess', {})
        news = sorted((before - {l for s in by_service.values() for t in s.values() for l, _, _ in t}) | (guess.keys() - known.keys()))
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    dump(out / 'dias.json', {'days': {str(d): kinds[days[d]] for d in sorted(days)}, **({'guess': guess} if guess else {})})
    for stop, services in by_service.items():
        dest, lists, seen, by_day = {}, [], {}, {}
        for kind, i in kinds.items():
            groups = collections.defaultdict(list)
            for l, d, at in sorted(set().union(*(services.get(s, ()) for s in kind))):
                groups[l, d].append(at)
            # [línea, destino, primer minuto, diferencias...]
            packed = [[l, dest.setdefault(d, len(dest)), *(b - a for a, b in zip([0, *t], t))] for (l, d), t in groups.items()]
            k = json.dumps(packed)
            if k not in seen:
                seen[k] = len(lists)
                lists.append(packed)
            by_day[i] = seen[k]
        dump(out / f'{stop}.json', {'dest': list(dest), 'lists': lists, 'byDay': by_day})
    if net == 'metro':
        network(calls, trips, line)
    # [código, nombre, líneas, latitud, longitud] y, en el metro, la zona tarifaria: A, B, 'A B' (solape) o + (aeropuerto).
    # En Cercanías, si se puede subir en silla de ruedas: 1, sí; 2, no.
    zone = {i: (s.get('zone_id') or '').strip() for i, s in stop_rows.items()}
    if net == 'metro' and not {zone[i] for i in by_service} <= {'A', 'B', 'A B', '+'}:
        raise ValueError(f'zonas desconocidas: {sorted({zone[i] for i in by_service})}')
    extra = {'metro': zone, 'tren': {i: (s.get('wheelchair_boarding') or '').strip() for i, s in stop_rows.items()}}.get(net)
    shown = dict(name)
    if net == 'tren':  # Xàtiva y Sagunt son también estaciones de metro de València
        metro = {s[1] for s in json.loads((ROOT / 'horarios' / 'metro' / 'paradas.json').read_text('utf-8'))}
        shown = {i: f'{n} (Cercanías)' if n in metro else n for i, n in name.items()}
    dump(out / 'paradas.json', [[i, shown[i], sorted({l for t in s.values() for l, _, _ in t}, key=lambda l: (not l.isdigit(), l.zfill(4))),
                                 round(float(stop_rows[i]['stop_lat']), 6), round(float(stop_rows[i]['stop_lon']), 6), *([extra[i]] if extra else [])] for i, s in sorted(by_service.items())])
    if net == 'tren':  # trenes que Renfe no da por accesibles, por su número, y cuántos lo son en cada línea: todos, algunos o ninguno
        ok = collections.defaultdict(set)
        for trip in calls:
            ok[line[trips[trip]['route_id']]].add(trips[trip]['wheelchair_accessible'].strip() == '1')
        dump(out / 'adaptados.json', {'no': sorted({train(t) for t in calls if trips[t]['wheelchair_accessible'].strip() != '1'}),
                                      'lines': {l: 'todos' if x == {True} else 'algunos' if True in x else 'ninguno' for l, x in sorted(ok.items())}})
    tracks(out, {(line[trips[t]['route_id']], trips[t]['shape_id']) for t in calls if (trips[t].get('shape_id') or '').strip()}, rows('shapes.txt') if 'shapes.txt' in z.namelist() else ())
    journeys(out, kinds, calls, trips, line, name, net, limits)
    if net in ('metro', 'bus'):
        special(out)
    print(f'{net}: {len(days)} días ({min(days)} a {max(days)}), {len(kinds)} tipos de día, {len(by_service)} paradas')
    if max(days) < today + datetime.timedelta(4):
        raise ValueError(f'el horario publicado acaba el {max(days)}')
    if news:  # los horarios ya están guardados: avisa una sola vez, para mirarlo
        raise ValueError(f'líneas que se han quedado sin horario: {", ".join(news)}')


def complete(active, trips, calls, line):
    """MetroBus publica a veces líneas sin viajes desde un día, aunque sigan circulando (enero de 2027: 27 líneas).

    Esos días se rellenan con los de antes: los del día en que el resto de líneas hacía el servicio más parecido, que es lo que
    dice si es laborable, lectivo o festivo. Cambia `active` y los servicios de `trips`, que pasan a ser de una sola línea.
    Devuelve { línea: [primer día rellenado, mes del que sale] }, para decir en la app que está sin confirmar.
    """
    runs = collections.defaultdict(set)  # servicio y línea: viajes
    parts = collections.defaultdict(set)
    for trip, stops in calls.items():
        t, first = trips[trip], min(stops)
        l = line[t['route_id']]
        parts[t['service_id']].add((t['service_id'], l))
        t['service_id'] = (t['service_id'], l)
        runs[t['service_id']].add((l, first[1], first[2]))
    for d, services in active.items():
        active[d] = {p for s in services for p in parts.get(s, ())}
    dates = sorted(d for d, s in active.items() if s)
    ran = collections.defaultdict(list)
    for d in dates:
        for l in {l for _, l in active[d]}:
            ran[l].append(d)
    gone = {l: max(r) for l, r in ran.items() if (dates[-1] - max(r)).days >= GAP}
    if not gone:
        return {}
    rest = {d: set().union(*(runs[p] for p in active[d] if p[1] not in gone)) for d in dates}
    start = next(d for d in dates if d > max(gone.values()))  # no todas circulan a diario: cuenta la última en parar
    model = [d for d in dates if d < start and (d.month, d.day) not in ((12, 24), (12, 25), (12, 31))]  # días con horario propio
    for d in [d for d in dates if d >= start]:
        like = max(model, key=lambda m: (len(rest[d] & rest[m]) / len(rest[d] | rest[m]), m.weekday() == d.weekday(), -m.toordinal()))  # a igualdad, el más lejos de Navidad
        active[d] |= {p for p in active[like] if p[1] in gone}
        print(f'  {d} como el {like}')
    return {l: [str(start), f'{max(ran[l]):%Y-%m}'] for l in sorted(gone)}


def journeys(out, kinds, calls, trips, line, name, net, limits):
    """Todos los viajes de cada tipo de día, para combinar metro y bus.

    { stops: [ids], dest: [nombres], routes: [[línea, destino, [paradas], [recorridos], [viajes]], ...] }
    recorrido: minutos entre paradas; viaje: hora de salida (diferencia con la anterior), recorrido.
    En Cercanías cada ruta lleva además los números de sus trenes, en el mismo orden que los viajes.
    En MetroBus, lo que se puede hacer en cada parada: 0, subir y bajar; 1, solo bajar; 2, solo subir; 3, nada. Y el sentido (0 o 1), para reconocer el viaje en el directo.
    """
    by_service = collections.defaultdict(list)
    for trip in calls:
        by_service[trips[trip]['service_id']].append(trip)
    for kind, i in kinds.items():
        stops, dest, routes = {}, {}, collections.defaultdict(set)
        for service in sorted(kind):  # orden fijo, para no cambiar ficheros sin motivo
            for trip in by_service.get(service, ()):
                run = calls[trip]
                end = name[run[-1][1]] if net == 'metro' else trips[trip]['trip_headsign'].strip() or name[run[-1][1]]
                ids = tuple(stops.setdefault(s, len(stops)) for _, s, _ in run)
                times = [t for _, _, t in run]
                routes[line[trips[trip]['route_id']], dest.setdefault(end, len(dest)), ids, tuple(limits.get(trip, ())), int(trips[trip]['direction_id']) if net == 'amb' else 0].add((times[0], tuple(b - a for a, b in zip(times, times[1:])), *([train(trip)] if net == 'tren' else [])))
        packed = []
        for (l, d, ids, limit, way), runs in sorted(routes.items()):
            shapes, list_, before = {}, [], 0
            for start, hops, *_ in sorted(runs):
                list_ += [start - before, shapes.setdefault(hops, len(shapes))]
                before = start
            packed.append([l, d, ids, list(shapes), list_, *([[r[2] for r in sorted(runs)]] if net == 'tren' else [limit, way] if net == 'amb' else [])])
        dump(out / f'viajes-{i}.json', {'stops': list(stops), 'dest': list(dest), 'routes': packed})


def tracks(out, used, rows):
    """Por dónde va cada línea, para dibujarla, con recorridos en enteros de 0,00001 grados (un punto y diferencias).

    trazado-LÍNEA.json en el bus y el tren. En el metro, trazado.json con todos: faltan trozos en algunas líneas que están en otras.
    """
    points = collections.defaultdict(list)
    for r in rows:
        points[r['shape_id']].append((int(r['shape_pt_sequence']), round(float(r['shape_pt_lat']) * 1e5), round(float(r['shape_pt_lon']) * 1e5)))
    lines = collections.defaultdict(set)
    for l, shape in used:
        p = [x[1:] for x in sorted(points[shape])]
        if len(p) > 1:
            lines['' if out.name == 'metro' else f'-{l}'].add(tuple(thin(p, ())))
    for l, shapes in lines.items():
        dump(out / f'trazado{l}.json', [pack(s) for s in sorted(shapes)])


def network(calls, trips, line):
    """Orden de estaciones y minutos entre ellas, para calcular combinaciones."""
    runs, hops = collections.Counter(), collections.defaultdict(collections.Counter)
    for trip, stops in calls.items():
        runs[line[trips[trip]['route_id']], ' '.join(s for _, s, _ in stops)] += 1
        for (_, a, t), (_, b, u) in zip(stops, stops[1:]):
            hops[f'{a}-{b}'][u - t] += 1
    kept = []
    for l, seq in sorted(runs, key=lambda r: (-len(r[1]), r)):
        if not any(l == k and f' {seq} ' in f' {s} ' for k, s in kept):
            kept.append((l, seq))
    kept.sort(key=lambda r: (int(r[0]), r[1]))
    text = '// Generado por scripts/horarios.py con el GTFS de Metrovalencia. No editar a mano.\n// [línea, estaciones en el sentido de la marcha]\n'
    text += 'export const PATTERNS = ' + json.dumps(kept, indent=0) + ';\n'
    text += 'export const HOPS = ' + json.dumps({k: min(c, key=lambda m: (-c[m], m)) for k, c in sorted(hops.items())}, indent=0) + ';\n'
    (ROOT / 'network.js').write_text(text, 'utf-8')


GAP = 14  # días seguidos sin viajes al final del fichero para pensar que falta el horario de una línea


class Down(OSError):
    """La fuente no responde, que no es lo mismo que haber cambiado."""


def lasting(net):
    """Si los horarios guardados llegan al menos a una semana."""
    days = json.loads((ROOT / 'horarios' / net / 'dias.json').read_text('utf-8'))['days']
    return max(days) >= str(datetime.date.today() + datetime.timedelta(7))


def download(url, tries=3):
    for left in reversed(range(tries)):  # los portales oficiales se cortan a ratos
        try:
            data = urllib.request.urlopen(url, timeout=60).read()
            if not data.startswith(b'PK'):
                raise Down('no ha llegado un zip')  # una página de mantenimiento
            return data
        except (OSError, http.client.HTTPException) as e:
            if getattr(e, 'code', None) in (404, 410):
                raise  # no es una caída: el fichero ya no está ahí
            if not left:
                raise Down(e)
            time.sleep(60)


def main():
    files = dict(a.split('=', 1) for a in sys.argv[1:])
    failed = 0
    for net, (url, min_stops) in FEEDS.items():
        if files and net not in files:
            continue
        try:
            data = pathlib.Path(files[net]).read_bytes() if files else download(url)
            convert(net, renfe(data) if net == 'tren' else data, min_stops)
        except Down as e:
            print(f'{net} no responde: {e}. Se conservan sus horarios.', file=sys.stderr)
            failed = (failed or DOWN) if lasting(net) else 1
        except Exception as e:  # una red con problemas no debe impedir actualizar la otra
            failed = 1
            print(f'ERROR en {net}: {e}', file=sys.stderr)
    sys.exit(failed)


main()
