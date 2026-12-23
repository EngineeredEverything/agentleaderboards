#!/usr/bin/env python3
"""Post-process the Woven Atlas scene layers for the homepage hero.

Reads the raw layers (PNG on ivory linen, from art/scene.js) in <src_dir> and
writes art/scene/<layer>.webp plus art/scene/manifest.json, which pipeline/hero.js
reads to place them (see the art direction for the layer table):

  linen        opaque 512 px seamless tile (centre crop, mirrored 2x2)
  far-ranges   alpha cutout, cropped tight; anchor = bottom centre
  mountain     opaque texture, 1280 px wide (slice-cropped by the SVG)
  summit       alpha cutout, 480 px wide; anchor = centre of the platform's top,
               plus its top edge's height profile (surface)
  flag         alpha cutout, 220 px tall; anchor = foot of the pole
  ledge-1..4   the ledges sheet split on empty columns, 160 px; anchor = top centre
  foreground   alpha cutout band of rocks and grass, cropped tight, 720 px

Anchors are fractions of each image's width and height. Without a manifest
the hero draws its vector scene instead.
Usage: python3 art/build_scene.py <src_dir>
"""
import json, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cutout import cutout
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'scene')
Q = {'linen': 40, 'mountain': 48, 'far-ranges': 62, 'foreground': 62}


def save(im, name, quality=84):
    path = os.path.join(OUT, name + '.webp')
    im.save(path, 'WEBP', quality=quality, method=6)
    return os.path.getsize(path)


def keep_main(im, min_frac):
    """Drop specks of linen the flood fill left behind: every opaque island
    smaller than min_frac of the largest one. Returns the image cropped tight."""
    m = im.getchannel('A').point(lambda v: 255 if v > 64 else 0)
    px, w, h = m.load(), m.width, m.height
    comps = []
    for y in range(h):
        for x in range(w):
            if px[x, y] == 255:
                ImageDraw.floodfill(m, (x, y), 1)
                comps.append(((x, y), m.histogram()[1]))
                ImageDraw.floodfill(m, (x, y), 2)
    big = max(n for _, n in comps)
    for xy, n in comps:
        if n < big * min_frac:
            ImageDraw.floodfill(m, xy, 0)
    keep = m.point(lambda v: 255 if v == 2 else 0).filter(ImageFilter.MaxFilter(3))
    a = Image.composite(im.getchannel('A'), Image.new('L', im.size, 0), keep)
    out = im.copy(); out.putalpha(a)
    return out.crop(keep.getbbox())


def defringe(im, bg, band=7, lo=22, hi=60):
    """Near the cut edge, fade out pixels that are still linen-coloured, so no
    pale halo of the ground cloth rings a shape."""
    a = im.getchannel('A')
    edge = a.point(lambda v: 255 if v < 128 else 0).filter(ImageFilter.MaxFilter(band))
    r, g, b = [ch.point(lambda v, c=c: abs(v - c)) for ch, c in zip(im.convert('RGB').split(), bg)]
    # colour distance from the linen: the largest channel difference
    d = ImageChops.lighter(ImageChops.lighter(r, g), b)
    ramp = d.point(lambda v: 0 if v <= lo else 255 if v >= hi else int((v - lo) * 255 / (hi - lo)))
    faded = ImageChops.darker(a, ramp)
    out = im.copy(); out.putalpha(Image.composite(faded, a, edge))
    return out


def cut(src, min_feature=11, min_frac=0.02, median=False, holes=False):
    """Cutout at full resolution (no interior-hole pass: snow is near-linen white).
    median: a 3 px median on the colour first, which keeps the stitches but
    drops the fine linen noise that WebP spends most of its bytes on."""
    fd, tmp = tempfile.mkstemp(suffix='.png'); os.close(fd)
    try:
        info = cutout(src, tmp, scale=1.0, holes=holes, min_feature=min_feature)
        im = defringe(Image.open(tmp).convert('RGBA'), info['bg'])
    finally:
        os.remove(tmp)
    if median:
        rgb = im.convert('RGB').filter(ImageFilter.MedianFilter(3)); rgb.putalpha(im.getchannel('A')); im = rgb
    return keep_main(im, min_frac)


def fit(im, w=None, h=None):
    if w: h = round(im.height * w / im.width)
    else: w = round(im.width * h / im.height)
    return im.resize((w, h), Image.LANCZOS)


def solid_cols(im, thresh=40):
    a = im.getchannel('A').load()
    return [any(a[x, y] > thresh for y in range(0, im.height, 2)) for x in range(im.width)]


def top_anchor(im, band=0.06, thresh=128):
    """Centre of the topmost opaque rows: where a figure stands on the shape."""
    a = im.getchannel('A').load()
    top = next(y for y in range(im.height) if any(a[x, y] > thresh for x in range(im.width)))
    ys = range(top, min(im.height, top + max(2, int(im.height * band))))
    xs = [x for y in ys for x in range(im.width) if a[x, y] > thresh]
    return (min(xs) + max(xs)) / 2 / im.width, top / im.height


def main(src):
    os.makedirs(OUT, exist_ok=True)
    m = {}
    S = lambda n: os.path.join(src, n + '.png')

    # 1. linen: centre crop, 256 px, mirrored into a seamless 512 tile.
    li = Image.open(S('linen')).convert('RGB')
    c = min(li.size) // 2
    li = li.crop(((li.width - c) // 2, (li.height - c) // 2, (li.width + c) // 2, (li.height + c) // 2)).resize((256, 256), Image.LANCZOS)
    tile = Image.new('RGB', (512, 512))
    tile.paste(li, (0, 0)); tile.paste(ImageOps.mirror(li), (256, 0))
    tile.paste(ImageOps.flip(li), (0, 256)); tile.paste(ImageOps.flip(ImageOps.mirror(li)), (256, 256))
    m['linen'] = {'w': 512, 'h': 512, 'bytes': save(tile, 'linen', Q['linen'])}

    # 2. far ranges: cutout, bottom-centre anchor.
    fr = fit(cut(S('far-ranges'), min_frac=0.004, median=True), w=1280)
    m['far-ranges'] = {'w': fr.width, 'h': fr.height, 'ax': 0.5, 'ay': 1.0, 'bytes': save(fr, 'far-ranges', Q['far-ranges'])}

    # 3. mountain: opaque texture, cropped to 2:1 (both layouts slice it wider
    # than 16:9 anyway), 960 px, median first (see cut()).
    mt = Image.open(S('mountain')).convert('RGB')
    ch = mt.width // 2
    mt = mt.crop((0, (mt.height - ch) // 2, mt.width, (mt.height + ch) // 2)).filter(ImageFilter.MedianFilter(3))
    mt = fit(mt, w=960)
    m['mountain'] = {'w': mt.width, 'h': mt.height, 'bytes': save(mt, 'mountain', Q['mountain'])}

    # 4. summit: platform top centre.
    su = fit(cut(S('summit'), median=True), w=480)
    ax, ay = top_anchor(su)
    # surface: the top edge's height (fraction of the image) at 41 points across,
    # so the hero can stand the flag on the snow beside the leader.
    sa = su.getchannel('A').load()
    surface = []
    for i in range(41):
        x = min(su.width - 1, round(i * (su.width - 1) / 40))
        surface.append(round(next((y for y in range(su.height) if sa[x, y] > 128), su.height) / su.height, 3))
    m['summit'] = {'w': su.width, 'h': su.height, 'ax': round(ax, 3), 'ay': round(ay, 3), 'surface': surface, 'bytes': save(su, 'summit', 72)}

    # 5. flag: keep the thin pole (small min_feature); anchor = pole foot.
    fl = fit(cut(S('flag'), min_feature=5, min_frac=0.05), h=220)
    a = fl.getchannel('A').load()
    bottom = max(y for y in range(fl.height) if any(a[x, y] > 128 for x in range(fl.width)))
    xs = [x for y in range(max(0, bottom - 6), bottom + 1) for x in range(fl.width) if a[x, y] > 128]
    m['flag'] = {'w': fl.width, 'h': fl.height, 'ax': round((min(xs) + max(xs)) / 2 / fl.width, 3), 'ay': round((bottom + 1) / fl.height, 3), 'bytes': save(fl, 'flag')}

    # 6. ledges: split the sheet on empty columns into 4, each with a top-centre anchor.
    sheet = cut(S('ledges'))
    cols = solid_cols(sheet)
    runs, start = [], None
    for x, s in enumerate(cols + [False]):
        if s and start is None: start = x
        if not s and start is not None:
            runs.append((start, x)); start = None
    runs = [r for r in runs if r[1] - r[0] > sheet.width * 0.05]
    if len(runs) != 4:
        sys.exit(f'ledges: expected 4 pieces, found {len(runs)}')
    for i, (x0, x1) in enumerate(runs):
        piece = sheet.crop((max(0, x0 - 2), 0, min(sheet.width, x1 + 2), sheet.height))
        piece = piece.crop(piece.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox())
        piece = fit(piece, w=160)  # drawn ~48-58 units wide: still 3x
        ax, ay = top_anchor(piece, band=0.12)
        m[f'ledge-{i + 1}'] = {'w': piece.width, 'h': piece.height, 'ax': round(ax, 3), 'ay': round(ay, 3), 'bytes': save(piece, f'ledge-{i + 1}')}

    # 7. foreground band.
    # The band has no snow, so the interior-hole pass can clear the linen
    # pockets between grass blades.
    # The hero tiles it at 56-64 units tall (~300 units a tile), so 720 px is 2x.
    fg = fit(cut(S('foreground'), min_frac=0.01, median=True, holes=True), w=720)
    m['foreground'] = {'w': fg.width, 'h': fg.height, 'bytes': save(fg, 'foreground', Q['foreground'])}

    total = sum(v['bytes'] for v in m.values())
    for k, v in m.items():
        print(f"{k:11s} {v['w']}x{v['h']}  {v['bytes']:,} B")
    print(f'total {total:,} B')
    for v in m.values():
        v.pop('bytes')
    with open(os.path.join(OUT, 'manifest.json'), 'w') as fh:
        json.dump(m, fh, indent=1, sort_keys=True)


if __name__ == '__main__':
    main(sys.argv[1])
