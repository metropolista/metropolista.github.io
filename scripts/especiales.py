"""Días en que el servicio no es el de siempre: festivos entre semana y noches con servicio hasta más tarde.

Sale de comparar cada día con los de su misma clase en el horario publicado, así que no hay ninguna fecha escrita a mano.
Lo llama horarios.py; suelto (python3 scripts/especiales.py) lo rehace con los horarios ya guardados.
horarios/<red>/especiales.json: { 'AAAA-MM-DD': { festivo: 1, noche: 1 } }, solo los días que cambian.
"""
import datetime, json, pathlib, statistics

ROOT = pathlib.Path(__file__).resolve().parent.parent
LATE = 45  # minutos después de lo habitual para decir que hay servicio hasta más tarde


def measure(path):
    """Viajes que salen antes de las 22:00, para no contar el servicio nocturno, y minuto de la última salida."""
    day = last = 0
    for *_, starts in json.loads(path.read_text('utf-8'))['routes']:
        at = 0
        for gap in starts[::2]:
            at += gap
            day += at < 22 * 60
            last = max(last, at)
    return day, last


def special(out):
    days = json.loads((out / 'dias.json').read_text('utf-8'))['days']
    seen = {kind: measure(out / f'viajes-{kind}.json') for kind in set(days.values())}
    of = {datetime.date.fromisoformat(d): seen[kind] for d, kind in days.items()}
    # De lunes a jueves, viernes, sábado y domingo: el servicio nocturno cambia entre ellos.
    group = lambda d: max(0, d.weekday() - 3)
    usual = {}
    for g in range(4):
        same = [v for d, v in of.items() if group(d) == g]
        if same:
            usual[g] = [statistics.median(x) for x in zip(*same)]
    found = {}
    for d, (trips, last) in of.items():
        g = group(d)
        what = {}
        if g < 3 and 3 in usual and abs(trips - usual[3][0]) < abs(trips - usual[g][0]):
            what['festivo'] = 1
        if last > usual[g][1] + LATE:
            what['noche'] = 1
        if what:
            found[str(d)] = what
    (out / 'especiales.json').write_text(json.dumps(found, separators=(',', ':')), 'utf-8')
    return found


if __name__ == '__main__':
    for net in ('metro', 'bus'):
        print(net, special(ROOT / 'horarios' / net))
