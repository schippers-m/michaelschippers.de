"""Erzeugt das Lage-Zeichen: drei Kreise (Mathematik, Philosophie, KI),
gefüllt ist der Bereich, in dem ein Eintrag liegt. Flächen als exakte Bögen."""
import math, sys

R = 7.0
C = {"m": (8.0, 8.0), "p": (15.0, 8.0), "k": (11.5, 8.0 + 7.0 * math.sqrt(3) / 2)}
NAME = {"m": "Mathematik", "p": "Philosophie", "k": "KI"}
EPS = 1e-6

def inside(pt, c):
    x, y = pt; cx, cy = C[c]
    return (x - cx) ** 2 + (y - cy) ** 2 < R * R - EPS

def schnitt(a, b):
    (x0, y0), (x1, y1) = C[a], C[b]
    d = math.dist(C[a], C[b]); h = math.sqrt(R * R - (d / 2) ** 2)
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
    ux, uy = (x1 - x0) / d, (y1 - y0) / d
    return (mx - uy * h, my + ux * h), (mx + uy * h, my - ux * h)

def punkte(a, b):
    z = ({"m", "p", "k"} - {a, b}).pop()
    p1, p2 = schnitt(a, b)
    return (p1, p2) if inside(p1, z) else (p2, p1)  # (innen, aussen)

I = {}; O = {}
for a, b in [("m", "p"), ("p", "k"), ("k", "m")]:
    i, o = punkte(a, b)
    I[frozenset((a, b))] = i; O[frozenset((a, b))] = o

def bogen(p, q, c, drin, draussen):
    cx, cy = C[c]
    a0 = math.atan2(p[1] - cy, p[0] - cx); a1 = math.atan2(q[1] - cy, q[0] - cx)
    for sweep in (1, 0):
        d = (a1 - a0) % (2 * math.pi) if sweep else -((a0 - a1) % (2 * math.pi))
        am = a0 + d / 2
        mid = (cx + R * math.cos(am), cy + R * math.sin(am))
        if all(inside(mid, x) for x in drin if x != c) and not any(inside(mid, x) for x in draussen if x != c):
            large = 1 if abs(d) > math.pi else 0
            return f"A{R:g} {R:g} 0 {large} {sweep} {q[0]:.2f} {q[1]:.2f}"
    raise ValueError

def region(drin):
    drin = set(drin); draussen = {"m", "p", "k"} - drin
    f = frozenset
    if len(drin) == 3:
        seq = [(I[f("mp")], "p"), (I[f("pk")], "k"), (I[f("km")], "m")]
    elif len(drin) == 2:
        x, y = sorted(drin); z = draussen.pop(); draussen = {z}
        seq = [(O[f((x, y))], x), (I[f((z, x))], z), (I[f((y, z))], y)]
    else:
        x = next(iter(drin)); y, z = sorted(draussen)
        seq = [(O[f((x, y))], x), (O[f((z, x))], z), (I[f((y, z))], y)]
    d = f"M{seq[0][0][0]:.2f} {seq[0][0][1]:.2f}"
    for n, (p, c) in enumerate(seq):
        q = seq[(n + 1) % len(seq)][0]
        d += bogen(p, q, c, drin, draussen)
    return d + "Z"

def zeichen(*lagen, klasse="lage"):
    """lagen: z. B. "mk" oder "mk", "pk" für zwei getrennte Schnittmengen."""
    titel = " und ".join(" × ".join(NAME[c] for c in l) for l in lagen) if lagen else ""
    flaechen = "".join(f'<path class="lage-feld" d="{region(l)}"/>' for l in lagen)
    kreise = "".join(f'<circle class="lage-kreis" cx="{x:g}" cy="{y:.2f}" r="{R:g}"/>' for x, y in C.values())
    t = f"<title>Lage: {titel}</title>" if titel else ""
    return (f'<svg class="{klasse}" viewBox="0 0 23 22.1" width="26" height="25" aria-hidden="true">'
            f"{t}{flaechen}{kreise}</svg>")

if __name__ == "__main__":
    for l in ["m", "p", "k", "mp", "mk", "pk", "mpk"]:
        print(l, zeichen(l))


def schluessel():
    """Drei leere Zeichen, je ein Kreis hervorgehoben, mit Namen des Feldes."""
    teile = []
    for c in ["m", "p", "k"]:
        kreise = "".join(
            f'<circle class="lage-kreis{" is-fett" if k == c else ""}" cx="{x:g}" cy="{y:.2f}" r="{R:g}"/>'
            for k, (x, y) in C.items())
        svg = f'<svg class="lage" viewBox="0 0 23 22.1" width="28" height="27" aria-hidden="true">{kreise}</svg>'
        teile.append(f"<li>{svg}<span>{NAME[c]}</span></li>")
    return ('<ul class="lage-schluessel" aria-label="Lage-Zeichen: welcher Kreis für welches Feld steht">'
            + "".join(teile) + "</ul>")
