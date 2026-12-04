#!/usr/bin/env python3
"""Draw the app icons from the logo geometry (standard library only).

The logo is the title-block glyph: a 46x32 rounded rectangle (rx 8, stroke 1.5) with a
play triangle. Filled with the Electric ground, outline and triangle in Electric ink,
on a transparent square. Writes icons/*.png and icons/icon.svg. Run from the repo root:

    python3 tools/make_icons.py
"""
import math, os, struct, zlib

GROUND = (0x1B, 0x38, 0x64)
INK = (0x7A, 0xAF, 0xFF)
W, H = 46.0, 32.0            # logo viewBox
STROKE = 1.5
RX = 8.0                     # corner radius at the stroke centre
TRI = [(19, 10.5), (19, 21.5), (28.5, 16)]
SS = 4                       # supersampling per axis

# (file, canvas size in px, logo width as a share of the canvas)
OUT = [
    ("favicon-32.png", 32, 1.0),
    ("apple-touch-icon.png", 180, 0.84),
    ("icon-192.png", 192, 0.84),
    ("icon-512.png", 512, 0.84),
]


def sd_round_rect(x, y, cx, cy, hw, hh, r):
    """Signed distance to a rounded rectangle centred at cx,cy (negative inside)."""
    qx, qy = abs(x - cx) - (hw - r), abs(y - cy) - (hh - r)
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r


def seg_dist(px, py, a, b):
    ax, ay = a; bx, by = b
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def in_triangle(px, py):
    s = []
    for i in range(3):
        (ax, ay), (bx, by) = TRI[i], TRI[(i + 1) % 3]
        s.append((bx - ax) * (py - ay) - (by - ay) * (px - ax))
    return all(v >= 0 for v in s) or all(v <= 0 for v in s)


def sample(x, y):
    """Colour at a point in logo units: (rgb, alpha) or None."""
    d = sd_round_rect(x, y, W / 2, H / 2, W / 2 - STROKE / 2, H / 2 - STROKE / 2, RX)
    if d > STROKE / 2:
        return None
    # triangle with round joins: inside it or within half the stroke of an edge
    if in_triangle(x, y) or min(seg_dist(x, y, TRI[i], TRI[(i + 1) % 3]) for i in range(3)) <= STROKE / 2:
        return INK
    if d >= -STROKE / 2:
        return INK
    return GROUND


def render(size, share):
    scale = size * share / W
    ox, oy = (size - W * scale) / 2, (size - H * scale) / 2
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            r = g = b = n = 0
            for sy in range(SS):
                for sx in range(SS):
                    x = (px + (sx + 0.5) / SS - ox) / scale
                    y = (py + (sy + 0.5) / SS - oy) / scale
                    c = sample(x, y)
                    if c:
                        r += c[0]; g += c[1]; b += c[2]; n += 1
            row += bytes((r // n, g // n, b // n, round(255 * n / SS ** 2)) if n else (0, 0, 0, 0))
        rows.append(bytes(row))
    return rows


def png(path, size, rows):
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


SVG = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -7 46 46">
<rect x=".75" y=".75" width="44.5" height="30.5" rx="8" fill="#{'%02x%02x%02x' % GROUND}" stroke="#{'%02x%02x%02x' % INK}" stroke-width="1.5"/>
<path d="M19 10.5v11l9.5-5.5z" fill="#{'%02x%02x%02x' % INK}" stroke="#{'%02x%02x%02x' % INK}" stroke-width="1.5" stroke-linejoin="round"/>
</svg>
"""

if __name__ == "__main__":
    os.makedirs("icons", exist_ok=True)
    for name, size, share in OUT:
        png(os.path.join("icons", name), size, render(size, share))
        print("icons/" + name)
    with open("icons/icon.svg", "w") as f:
        f.write(SVG)
    print("icons/icon.svg")
