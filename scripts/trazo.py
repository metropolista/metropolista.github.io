"""Líneas en el mapa con pocos números: puntos [latitud, longitud] en enteros de 0,00001 grados."""
import math

KEEP = 2  # metros que se puede apartar una línea al simplificarla
KX = math.cos(math.radians(39.5))


def pack(points):
    """El primer punto y, después, las diferencias con el anterior."""
    return [*points[0], *(v for a, b in zip(points, points[1:]) for v in (b[0] - a[0], b[1] - a[1]))]


def thin(points, fixed):
    """Quita los puntos que apenas cambian el dibujo; los cruces (`fixed`) se quedan siempre."""
    out, start = [points[0]], 0
    while start < len(points) - 1:
        end = next(k for k in range(start + 1, len(points)) if points[k] in fixed or k == len(points) - 1)
        stack = [(start, end)]
        keep = {end}
        while stack:
            a, b = stack.pop()
            far, at = 0, None
            for k in range(a + 1, b):
                d = off(points[a], points[b], points[k])
                if d > far:
                    far, at = d, k
            if far > KEEP:
                keep.add(at)
                stack += [(a, at), (at, b)]
        out += [points[k] for k in sorted(keep)]
        start = end
    return out


def off(a, b, p):
    dx, dy, x, y = (b[1] - a[1]) * KX, b[0] - a[0], (p[1] - a[1]) * KX, p[0] - a[0]
    n = dx * dx + dy * dy
    f = min(1, max(0, (x * dx + y * dy) / n)) if n else 0
    return math.hypot(x - f * dx, y - f * dy) * 1.112
