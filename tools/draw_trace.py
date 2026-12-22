"""Draw a level's collision shapes and the robot's path: python tools/draw_trace.py 4 [s]"""
import json, sys
from PIL import Image, ImageDraw
n = sys.argv[1]; pre = 'strace' if len(sys.argv) > 2 else 'trace'
d = json.load(open(f'.scratch/{pre}-{n}.json'))
S = 0.25
H = d['H'] + 300
im = Image.new('RGB', (int(1600 * S), int(H * S)), (240, 236, 228))
g = ImageDraw.Draw(im)
for p in d['polys']:
    pts = [(p['poly'][i] * S, p['poly'][i + 1] * S) for i in range(0, len(p['poly']), 2)]
    g.polygon(pts, fill=(180, 140, 100) if p['floor'] else (120, 160, 220) if p['kin'] else (170, 170, 170), outline=(60, 60, 60))
path = d['path']
for i, (x, y, m, gr, t) in enumerate(path):
    c = (200, 30, 30) if gr else (30, 140, 30)
    g.ellipse((x * S - 2, y * S - 2, x * S + 2, y * S + 2), fill=c)
    if i % 10 == 0:
        g.text((x * S + 4, y * S - 4), f'{t:.1f}', fill=(0, 0, 0))
# cauldron mouth track
for (x, y, m, gr, t) in path[::4]:
    g.point((m * S, d['rimY'] * S), fill=(0, 0, 255))
if path:
    x, y, m, gr, t = path[-1]
    g.ellipse((x * S - 107 * S, y * S - 107 * S, x * S + 107 * S, y * S + 107 * S), outline=(0, 0, 0))
    g.line((m * S - 179 * S, d['rimY'] * S, m * S + 179 * S, d['rimY'] * S), fill=(0, 0, 255), width=3)
g.text((5, 5), f"{'OK' if d['ok'] else 'FAIL'}", fill=(0, 0, 0))
im.save(f'.scratch/{pre}-{n}.png')
print('saved', im.size)
