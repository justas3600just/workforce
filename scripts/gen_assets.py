#!/usr/bin/env python3
"""Generuoja WORKFORCE PWA ikonas ir iOS paleidimo ekranus (splash).
Naudoja rsvg-convert ir ImageMagick `convert`. Paleidimas: python3 scripts/gen_assets.py
"""
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS = os.path.join(ROOT, "app", "icons")
SPLASH = os.path.join(ROOT, "app", "splash")
INK = "#18212E"
HIVIS = "#FFC629"
os.makedirs(ICONS, exist_ok=True)
os.makedirs(SPLASH, exist_ok=True)


def glyph(scale=1.0, cx=256, cy=256):
    """Ženklas: „W“ iš dviejų įspėjamųjų ševronų."""
    s = scale
    pts = [(-136, -86), (-66, 94), (0, -36), (66, 94), (136, -86)]
    p = " ".join(f"{cx + x * s:.1f},{cy + y * s:.1f}" for x, y in pts)
    return (
        f'<polyline points="{p}" fill="none" stroke="{HIVIS}" stroke-width="{58 * s:.1f}" '
        f'stroke-linejoin="miter" stroke-miterlimit="4" stroke-linecap="square"/>'
    )


def svg_icon(kind):
    if kind == "any":  # su apvaliais kampais (naršyklių skirtukai, Windows, macOS)
        bg = f'<rect width="512" height="512" rx="112" fill="{INK}"/>'
        g = glyph(0.92, cy=236)
    elif kind == "maskable":  # pilnas fonas, ženklas saugioje zonoje (r=40%)
        bg = f'<rect width="512" height="512" fill="{INK}"/>'
        g = glyph(0.70, cy=240)
    else:  # apple: pilnas fonas, iOS pats suapvalina
        bg = f'<rect width="512" height="512" fill="{INK}"/>'
        g = glyph(0.86, cy=238)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">{bg}{g}</svg>'


def render(svg_text, out, w, h=None):
    h = h or w
    tmp = out + ".svg"
    with open(tmp, "w") as f:
        f.write(svg_text)
    subprocess.run(["rsvg-convert", "-w", str(w), "-h", str(h), tmp, "-o", out], check=True)
    os.remove(tmp)


# Šaltinis SVG (naudojamas kaip favicon.svg)
with open(os.path.join(ICONS, "icon.svg"), "w") as f:
    f.write(svg_icon("any"))

for size in [16, 32, 48, 72, 96, 128, 144, 152, 192, 256, 384, 512]:
    render(svg_icon("any"), os.path.join(ICONS, f"icon-{size}.png"), size)
for size in [192, 512]:
    render(svg_icon("maskable"), os.path.join(ICONS, f"maskable-{size}.png"), size)
for size in [120, 152, 167, 180]:
    render(svg_icon("apple"), os.path.join(ICONS, f"apple-touch-icon-{size}.png"), size)
render(svg_icon("apple"), os.path.join(ROOT, "app", "apple-touch-icon.png"), 180)

subprocess.run(["convert"] + [os.path.join(ICONS, f"icon-{s}.png") for s in (16, 32, 48)]
               + [os.path.join(ROOT, "app", "favicon.ico")], check=True)

# Nuorodų (shortcuts) ikonos 96x96
SHORTCUTS = {
    "qr": '<g fill="none" stroke="{c}" stroke-width="7"><rect x="22" y="22" width="20" height="20"/>'
          '<rect x="54" y="22" width="20" height="20"/><rect x="22" y="54" width="20" height="20"/></g>'
          '<g fill="{c}"><rect x="56" y="56" width="8" height="8"/><rect x="66" y="66" width="8" height="8"/>'
          '<rect x="56" y="70" width="6" height="6"/><rect x="70" y="54" width="6" height="6"/></g>',
    "history": '<circle cx="48" cy="48" r="27" fill="none" stroke="{c}" stroke-width="7"/>'
               '<polyline points="48,32 48,49 60,57" fill="none" stroke="{c}" stroke-width="7" stroke-linecap="square"/>',
    "documents": '<path d="M30 18h26l12 12v48H30z" fill="none" stroke="{c}" stroke-width="7" stroke-linejoin="miter"/>'
                 '<path d="M40 50h18M40 62h18" stroke="{c}" stroke-width="6"/>',
}
for name, body in SHORTCUTS.items():
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="20" fill="{INK}"/>'
           + body.format(c=HIVIS) + "</svg>")
    render(svg, os.path.join(ICONS, f"shortcut-{name}.png"), 96)

# iOS paleidimo ekranai (portretas): (CSS plotis, aukštis, pixel ratio)
DEVICES = [
    (440, 956, 3), (402, 874, 3), (420, 912, 3), (430, 932, 3), (393, 852, 3), (428, 926, 3),
    (390, 844, 3), (375, 812, 3), (414, 896, 3), (414, 896, 2), (414, 736, 3), (375, 667, 2),
    (320, 568, 2), (768, 1024, 2), (810, 1080, 2), (820, 1180, 2), (834, 1194, 2), (1024, 1366, 2),
]
splash_links = []
for w, h, r in DEVICES:
    pw, ph = w * r, h * r
    mark = pw * 0.30
    sc = mark / 272
    cx, cy = pw / 2, ph * 0.43
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{pw}" height="{ph}" viewBox="0 0 {pw} {ph}">'
        f'<rect width="{pw}" height="{ph}" fill="{INK}"/>'
        f'{glyph(sc, cx, cy)}'
        f'<text x="{cx}" y="{cy + 300 * sc}" fill="#FFFFFF" font-family="Anton" font-size="{pw * 0.105:.0f}" '
        f'letter-spacing="{pw * 0.012:.0f}" text-anchor="middle">WORKFORCE</text>'
        f'<text x="{cx}" y="{ph - 60 * r}" fill="#8792A2" font-family="Open Sans" font-size="{13 * r}" '
        f'text-anchor="middle">Darbo laiko ir dokumentų apskaita</text></svg>'
    )
    name = f"splash-{pw}x{ph}.png"
    render(svg, os.path.join(SPLASH, name), pw, ph)
    splash_links.append(
        f'<link rel="apple-touch-startup-image" href="/splash/{name}" media="(device-width: {w}px) and '
        f'(device-height: {h}px) and (-webkit-device-pixel-ratio: {r}) and (orientation: portrait)">'
    )

with open(os.path.join(SPLASH, "links.html"), "w") as f:
    f.write("\n".join(splash_links) + "\n")
print(f"OK: ikonos -> {ICONS}, {len(DEVICES)} splash ekranai -> {SPLASH}")

# Android pranešimų „badge“ ikona: balta, permatomas fonas
badge = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
         + glyph(1.15, cy=240).replace(HIVIS, "#FFFFFF") + "</svg>")
render(badge, os.path.join(ICONS, "badge-96.png"), 96)
