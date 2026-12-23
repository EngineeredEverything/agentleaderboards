#!/usr/bin/env python3
"""Cut the machine explorers out of their linen background for the tapestry.

Reads <src>/<family>-<pose>.png (1152 x 1536 renders on ivory linen with a dark
navy outline, from the art branch's art/machines) and writes

  art/machines/<family>-<pose>.webp      1x, about 240 px for a family's nominal height
  art/machines/<family>-<pose>@2x.webp   2x, for the print export
  art/machines/manifest.json             size, foot anchor and facing per pose

Usage: python3 art/build_machines.py <src_dir>

Why not art/cutout.py: its border flood fill runs on raw pixels and its mask is
closed and blurred afterwards, which leaves a rim of linen around the navy
outline (the pale edge the brief calls a sticker outline). Here the background
is found on a blurred copy (so the linen weave reads as one colour), then
grown back pixel by pixel into the true background (so the boundary sits on
the outline, not outside it), the figure is eroded by one source pixel and
feathered by under one. Enclosed pockets of linen (between legs, inside a
staff's loop) are removed when they match the background; the ivory Epicycle's
enamel is brighter than the linen and never matches, so its body stays whole.
No dilate or appliqué filter anywhere.

Foot anchor, measured per pose from the alpha (never assumed):
  foot_y  the lowest row of the solid body, as a fraction of the height. Thin
          parts (a staff tip, the Refractor's refracted ray) are opened away
          first so they can't pass for feet.
  foot_x  the midpoint of solid pixels in the bottom 2% of the body's rows.
  foot_w  their span, as a fraction of the width (sizes the contact shadow).
Scale: one factor per family from its standing pose (never fitted per pose, so
a raised arm doesn't shrink the machine).
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter

FAMILIES = ['alidade', 'epicycle', 'refractor']
POSES = ['standing', 'climbing', 'scrambling', 'summit']
# Height of each family's standing pose relative to the Alidade's (staff
# included): the Alidade tall, the Epicycle slender, the Refractor broad and low.
NOMINAL = {'alidade': 1.0, 'epicycle': 0.95, 'refractor': 0.82}
# Smallest enclosed linen pocket (in half-resolution pixels) treated as a gap.
# The Epicycle's enamel is drawn in the linen's own tone, so its limbs pass every
# colour and texture test for linen; only its large gaps (staff to leg, between
# raised arms) are cut, and its limbs stay whole.
MIN_HOLE = {'epicycle': 6000}
THIN_SOFT = ('refractor-summit',)  # thin parts drawn at 60% (the ray)
BASE_PX = 240          # 1x pixels for a nominal height of 1.0
# Facing as drawn, checked by eye on every pose: all twelve face (or climb)
# toward the right. A left-facing pose would be listed here and mirrored by the
# renderer, which reads `facing` and `mirrored` from the manifest.
FACING = {f'{f}-{p}': 'right' for f in FAMILIES for p in POSES}


def background(rgb):
    """Median linen colour from a border strip of the blurred image."""
    b = np.concatenate([rgb[4, :], rgb[-5, :], rgb[:, 4], rgb[:, -5]])
    return np.median(b, axis=0)


def shift_or(m):
    """4-neighbour dilation of a boolean mask."""
    o = m.copy()
    o[1:] |= m[:-1]; o[:-1] |= m[1:]; o[:, 1:] |= m[:, :-1]; o[:, :-1] |= m[:, 1:]
    return o


def components(mask):
    """Label 4-connected components of a boolean mask (two-pass union-find)."""
    h, w = mask.shape
    lab = np.zeros((h, w), np.int32)
    parent = [0]
    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    nxt = 1
    for y in range(h):
        row = mask[y]; lr = lab[y]; up = lab[y - 1] if y else None
        for x in np.flatnonzero(row):
            l = lr[x - 1] if x and row[x - 1] else 0
            u = up[x] if up is not None and mask[y - 1, x] else 0
            if l and u:
                a, b = find(l), find(u)
                lr[x] = min(a, b)
                if a != b: parent[max(a, b)] = min(a, b)
            elif l or u:
                lr[x] = l or u
            else:
                parent.append(nxt); lr[x] = nxt; nxt += 1
    roots = np.array([find(i) for i in range(nxt)], np.int32)
    return roots[lab]


def cut(path):
    fam = os.path.basename(path).split('-')[0]
    im = Image.open(path).convert('RGB')
    raw = np.asarray(im).astype(np.float32)
    blur = np.asarray(im.filter(ImageFilter.GaussianBlur(2.5))).astype(np.float32)
    bg = background(blur)
    dist_blur = np.sqrt(((blur - bg) ** 2).sum(-1))
    dist_raw = np.sqrt(((raw - bg) ** 2).sum(-1))
    # The navy outline stitch is a wall: the blur can wash a thin outline into
    # the linen tone, so its raw dark pixels (and a pixel either side) are never
    # background, and the fill can't leak into shaded enamel through it.
    luma = raw @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    wall = shift_or(shift_or(luma < 150))
    border_raw = np.concatenate([raw[4, :], raw[-5, :], raw[:, 4], raw[:, -5]])
    bg_med, bg_hi = np.median(border_raw, axis=0), np.percentile(border_raw, 90, axis=0)
    # Never brighter than the linen's bright end: ivory enamel is lighter than
    # linen, so where an outline has a gap the fill still stops at the enamel.
    lw = np.array([0.2126, 0.7152, 0.0722], np.float32)
    lum_hi = float(np.percentile(border_raw @ lw, 97))
    lum_blur = blur @ lw
    like = (dist_blur < 30) & ~wall & (lum_blur < lum_hi + 2)
    # Work on a 1/2 grid for the component labelling (speed), then upsample.
    small = like[::2, ::2]
    lab = components(small)
    edge_labels = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bgm = np.isin(lab, list(edge_labels))
    holes = 0
    for l in np.unique(lab):
        if l == 0 or l in edge_labels: continue
        sel = lab == l
        n = int(sel.sum())
        if n < MIN_HOLE.get(fam, 300): continue  # a highlight or a limb, not a gap
        # Linen, not enamel: both its median and its bright end must match the
        # border's. Stippled ivory enamel can average out to the linen's tone,
        # but its bright base is lighter than any linen thread.
        px = raw[::2, ::2][sel]
        med, hi = np.median(px, axis=0), np.percentile(px, 90, axis=0)
        # And no stipple: shaded enamel is dotted with navy hatching, linen isn't.
        dots = float(((px @ np.array([0.2126, 0.7152, 0.0722])) < 150).mean())
        if np.sqrt(((med - bg_med) ** 2).sum()) < 12 and np.sqrt(((hi - bg_hi) ** 2).sum()) < 12 and dots < 0.01:
            bgm |= sel; holes += 1
    bgm = np.repeat(np.repeat(bgm, 2, 0), 2, 1)[:raw.shape[0], :raw.shape[1]]
    # Grow the background back into raw pixels that are still linen, so the
    # boundary lands on the outline stitch instead of a blur-width outside it.
    # Three steps cover the 2.5 px blur; more would leak through gaps in a thin
    # outline into shaded enamel (the Epicycle's limbs).
    for _ in range(3):
        grow = shift_or(bgm) & (dist_raw < 34) & (luma < lum_hi + 4)
        if (grow == bgm).all(): break
        bgm = grow
    fig = ~bgm
    # Erode one source pixel: anything left at the boundary is outline thread.
    er = fig.copy()
    er[1:] &= fig[:-1]; er[:-1] &= fig[1:]; er[:, 1:] &= fig[:, :-1]; er[:, :-1] &= fig[:, 1:]
    alpha = Image.fromarray((er * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))
    # Keep only blobs of a useful size (linen specks that survived).
    solid = alpha.point(lambda v: 255 if v > 128 else 0)
    opened = solid.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MaxFilter(9))
    keep = np.asarray(solid.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(25))) > 0
    a = np.asarray(alpha).astype(np.float32) * keep
    if os.path.basename(path).startswith(THIN_SOFT):
        # The Refractor's refracted ray: keep it, but quieter than the machine.
        thick = np.asarray(opened.filter(ImageFilter.MaxFilter(15))) > 0
        a = np.where(thick, a, a * 0.6)
    rgba = np.dstack([raw, a]).astype(np.uint8)
    out = Image.fromarray(rgba, 'RGBA')
    bbox = Image.fromarray((a > 8).astype(np.uint8) * 255).getbbox()
    out = out.crop(bbox)
    body = np.asarray(opened.crop(bbox)) > 128
    return out, body, holes, bg


def foot(body):
    """Foot anchor from the opened body mask: lowest solid row, centre and span of its bottom 2%."""
    h, w = body.shape
    rows = np.flatnonzero(body.sum(1) >= 3)
    top, low = rows[0], rows[-1]
    band = max(2, round((low - top + 1) * 0.02))
    ys, xs = np.nonzero(body[low - band + 1: low + 1])
    return {'foot_y': round((low + 1) / h, 4), 'foot_x': round((xs.min() + xs.max() + 1) / 2 / w, 4),
            'foot_w': round((xs.max() - xs.min() + 1) / w, 4)}


def resize(im, scale):
    w, h = im.size
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    return im.convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA')


def edge_luma(im):
    """Mean luminance of the partly transparent edge pixels (a pale value means a halo)."""
    a = np.asarray(im).astype(np.float32)
    m = (a[..., 3] > 25) & (a[..., 3] < 230)
    if not m.any(): return None
    rgb = a[..., :3][m]
    return round(float((rgb @ np.array([0.2126, 0.7152, 0.0722])).mean()), 1)


def main(src):
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'machines')
    os.makedirs(out_dir, exist_ok=True)
    cuts = {f'{f}-{p}': cut(os.path.join(src, f'{f}-{p}.png')) for f in FAMILIES for p in POSES}
    manifest = {'_': {
        'note': 'Machine explorers, cut by art/build_machines.py from art/machines/*.png on the art/batch1-lineup branch. '
                'w and h are the 1x sprite size in px (@2x doubles both); foot_x, foot_y and foot_w are fractions of '
                'the sprite measured from its alpha; unit_px is 1x pixels per nominal height (scale every sprite by the '
                'same units-per-px, so families keep their relative sizes). facing is as drawn; mirrored says whether '
                'the renderer must flip it to climb up to the right.',
        'unit_px': BASE_PX, 'nominal': NOMINAL}}
    for fam in FAMILIES:
        std = cuts[f'{fam}-standing'][0]
        scale = NOMINAL[fam] * BASE_PX / std.size[1]
        for pose in POSES:
            key = f'{fam}-{pose}'
            im, body, holes, bg = cuts[key]
            ft = foot(body)
            one, two = resize(im, scale), resize(im, scale * 2)
            one.save(os.path.join(out_dir, f'{key}.webp'), 'WEBP', quality=88, method=6)
            two.save(os.path.join(out_dir, f'{key}@2x.webp'), 'WEBP', quality=84, method=6)
            facing = FACING[key]
            manifest[key] = {'w': one.size[0], 'h': one.size[1], **ft, 'family': fam, 'pose': pose,
                             'facing': facing, 'mirrored': facing != 'right', 'scale': round(scale, 5)}
            print(key, one.size, ft, 'holes', holes, 'edge luma 1x', edge_luma(one), '2x', edge_luma(two),
                  'kB', round(os.path.getsize(os.path.join(out_dir, f'{key}.webp')) / 1024, 1),
                  round(os.path.getsize(os.path.join(out_dir, f'{key}@2x.webp')) / 1024, 1))
    with open(os.path.join(out_dir, 'manifest.json'), 'w') as fh:
        json.dump(manifest, fh, indent=1, sort_keys=True)
        fh.write('\n')


if __name__ == '__main__':
    main(sys.argv[1])
