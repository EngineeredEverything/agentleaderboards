#!/usr/bin/env python3
"""Cut the six-frame walk-cycle sheets into transparent frames.

Reads art/walk/<id>-sheet.png (1536 x 656 renders on ivory linen, six frames of
one slow uphill walk cycle in a row, from art/walk.js) and writes

  art/walk/<id>-walk-<n>.webp      1x, n = 1..6
  art/walk/<id>-walk-<n>@2x.webp   2x
  art/walk/manifest.json           size and foot anchor per frame

Usage: python3 art/build_walk.py [art/walk] [id ...]
       With one or more ids, only those sheets are cut and the rest of the
       manifest is kept as it is (for a redrawn sheet).

The background cut is the one art/build_machines.py uses, for the same reason:
the linen is found on a blurred copy so the weave reads as one colour, then
grown back into the true background so the boundary lands on the navy outline
stitch rather than a blur-width outside it.

Frames are separated per pixel, not by slicing the sheet into six equal parts
and not by cropping to a column range: a staff or a cane often reaches past its
figure's share of the width, so a column cut lops it off and a column crop
drags a piece of the neighbour in with it. The figure mask is eroded until the
thin bridges between figures break, the six largest components of the eroded
mask are taken as the six bodies, and every other pixel is grown out from
those six seeds through the UNERODED mask. Growing through the uneroded mask
is what keeps a cane with its own figure: the erosion snaps the cane off at
the wrist, but in the uneroded mask it is still joined to that hand, so the
seed reaches it before any other. Each frame keeps only its own pixels. If the
six bodies do not land in six different frames, or one still spans more than
1.3 nominal frames, that sheet falls back to cutting at the thinnest column
near each nominal boundary.

Scale: ONE factor per character, from the median frame height, so the figure
does not pulse through the cycle. It is chosen to put the walking figure at the
same 1x height as that character's existing <id>-climbing sprite, so a renderer
can swap a climbing sprite for a walk frame without resizing anything.

Anchors, measured per frame from the alpha (never assumed). foot_y, foot_x and
foot_w are the ones art/build_machines.py measures:
  foot_y  lowest row of the solid body, as a fraction of the height
  foot_x  midpoint of solid pixels in the bottom 2% of the body's rows
  foot_w  their span, as a fraction of the width
  body_x  x centroid of the solid body, as a fraction of the width

Place a frame by body_x and foot_y, not by foot_x. In a walk cycle the lowest
row belongs to the lead foot in one frame and the rear foot in the next, so
foot_x swings by half a stride (0.17 to 0.40 and back, on the belayer) and a
figure aligned on it slides back and forth on the spot. body_x is the torso,
which advances evenly. foot_x and foot_w are still worth having: they say where
the weight is, which is where a contact shadow goes.
"""
import json, os, re, sys
import numpy as np
from PIL import Image, ImageFilter

FRAMES = 6
MIN_HOLE = {'epicycle': 6000}   # the ivory Epicycle reads as linen; only big gaps are cut
MIN_HOLE_DEFAULT = 120          # half-resolution pixels: about 22 x 22 of the source
ART = os.path.dirname(os.path.abspath(__file__))


def shift_or(m):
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


def is_linen(px, bg_med, bg_hi, lw):
    """Is this enclosed pocket background linen rather than part of the figure?

    Two ways to pass. Open linen: its median and its bright end both match the
    border's. Shaded linen (the gap between two legs, under an arm): the same
    colour, only darker, which the plain test rejects. Either way it must be
    flat and unhatched; every painted surface in this style carries engraved
    hatching or stitch texture, and linen does not.
    """
    med = np.median(px, axis=0)
    hi = np.percentile(px, 90, axis=0)
    lum = px @ lw
    dots = float((lum < 150).mean())
    if dots >= 0.02 or float(lum.std()) >= 11:
        return False
    if np.sqrt(((med - bg_med) ** 2).sum()) < 12 and np.sqrt(((hi - bg_hi) ** 2).sum()) < 12:
        return True
    k = float(med @ lw) / float(bg_med @ lw)
    return 0.72 <= k <= 1.08 and np.sqrt(((med - bg_med * k) ** 2).sum()) < 10


def cut_sheet(path, key):
    """Return (rgb float array, alpha float array, opened body mask) for a whole sheet."""
    im = Image.open(path).convert('RGB')
    raw = np.asarray(im).astype(np.float32)
    blur = np.asarray(im.filter(ImageFilter.GaussianBlur(2.5))).astype(np.float32)
    border_blur = np.concatenate([blur[4, :], blur[-5, :], blur[:, 4], blur[:, -5]])
    bg = np.median(border_blur, axis=0)
    dist_blur = np.sqrt(((blur - bg) ** 2).sum(-1))
    dist_raw = np.sqrt(((raw - bg) ** 2).sum(-1))
    lw = np.array([0.2126, 0.7152, 0.0722], np.float32)
    luma = raw @ lw
    wall = shift_or(shift_or(luma < 150))
    border_raw = np.concatenate([raw[4, :], raw[-5, :], raw[:, 4], raw[:, -5]])
    bg_med, bg_hi = np.median(border_raw, axis=0), np.percentile(border_raw, 90, axis=0)
    lum_hi = float(np.percentile(border_raw @ lw, 97))
    lum_blur = blur @ lw
    like = (dist_blur < 30) & ~wall & (lum_blur < lum_hi + 2)
    small = like[::2, ::2]
    lab = components(small)
    edge_labels = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bgm = np.isin(lab, list(edge_labels))
    holes = 0
    min_hole = MIN_HOLE.get(key.split('-')[0], MIN_HOLE_DEFAULT)
    raw_small = raw[::2, ::2]
    for l in np.unique(lab):
        if l == 0 or l in edge_labels: continue
        sel = lab == l
        if int(sel.sum()) < min_hole: continue
        if is_linen(raw_small[sel], bg_med, bg_hi, lw):
            bgm |= sel; holes += 1
    # Second pass, on a looser mask. A pocket in shadow (between two legs, under
    # an arm) is too far from the border's linen colour to reach the first pass
    # at all, so enclosed regions are gathered again at a distance that admits
    # shaded linen, and is_linen decides. The hatching and flatness tests are
    # what keep it off the figure.
    loose = components(((dist_blur < 85) & ~wall)[::2, ::2])
    loose_edges = set(np.unique(np.concatenate([loose[0], loose[-1], loose[:, 0], loose[:, -1]]))) - {0}
    for l in np.unique(loose):
        if l == 0 or l in loose_edges: continue
        sel = (loose == l) & ~bgm
        if int(sel.sum()) < min_hole: continue
        if is_linen(raw_small[sel], bg_med, bg_hi, lw):
            bgm |= sel; holes += 1
    bgm = np.repeat(np.repeat(bgm, 2, 0), 2, 1)[:raw.shape[0], :raw.shape[1]]
    for _ in range(3):
        grow = shift_or(bgm) & (dist_raw < 34) & (luma < lum_hi + 4)
        if (grow == bgm).all(): break
        bgm = grow
    fig = ~bgm
    er = fig.copy()
    er[1:] &= fig[:-1]; er[:-1] &= fig[1:]; er[:, 1:] &= fig[:, :-1]; er[:, :-1] &= fig[:, 1:]
    alpha_im = Image.fromarray((er * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))
    solid = alpha_im.point(lambda v: 255 if v > 128 else 0)
    opened = np.asarray(solid.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MaxFilter(9))) > 128
    keep = np.asarray(solid.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(25))) > 0
    alpha = np.asarray(alpha_im).astype(np.float32) * keep
    return raw, alpha, opened, holes


def erode(m, n):
    """n rounds of 4-neighbour erosion of a boolean mask."""
    for _ in range(n):
        o = m.copy()
        o[1:] &= m[:-1]; o[:-1] &= m[1:]; o[:, 1:] &= m[:, :-1]; o[:, :-1] &= m[:, 1:]
        m = o
    return m


def neighbours(f):
    """The four shifted copies of a label image, with the wrapped edge cleared."""
    out = []
    for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
        r = np.roll(f, sh, axis=ax)
        if ax == 0:
            if sh == 1: r[0] = 0
            else: r[-1] = 0
        else:
            if sh == 1: r[:, 0] = 0
            else: r[:, -1] = 0
        out.append(r)
    return out


def frame_masks(alpha, w):
    """Six full-resolution boolean masks, one per frame, each holding only its own pixels."""
    present = alpha > 8
    step = w / FRAMES
    centres = [(i + 0.5) * step for i in range(FRAMES)]
    small = present[::2, ::2]
    seeds = None
    # Erode until the thin bridges (a cane tip touching the next figure's boot)
    # break, but never so far that a slender figure disappears.
    for rounds in (2, 3, 4, 5, 6):
        lab = components(erode(small, rounds))
        sizes = sorted(((int((lab == l).sum()), l) for l in np.unique(lab) if l), reverse=True)
        if len(sizes) < FRAMES: continue
        body = [l for _, l in sizes[:FRAMES]]
        xs = {l: np.nonzero(lab == l)[1] * 2 for l in body}
        if max((x.max() - x.min()) for x in xs.values()) > 1.3 * step: continue
        frame_of = {l: min(range(FRAMES), key=lambda k: abs(centres[k] - (xs[l].min() + xs[l].max()) / 2))
                    for l in body}
        if len(set(frame_of.values())) != FRAMES: continue
        seeds = np.zeros(small.shape, np.int16)
        for l in body: seeds[lab == l] = 1 + frame_of[l]
        break
    if seeds is None:
        return None, 'columns'
    # Grow the six bodies out through the uneroded mask: a cane reaches its own
    # hand before any other seed can reach it.
    fid = seeds
    todo = small & (fid == 0)
    for _ in range(600):
        if not todo.any(): break
        g = fid.copy()
        for r in neighbours(fid):
            g = np.where((g == 0) & todo & (r > 0), r, g)
        if (g == fid).all(): break
        fid = g; todo = small & (fid == 0)
    full = np.repeat(np.repeat(fid, 2, 0), 2, 1)[:alpha.shape[0], :alpha.shape[1]]
    # Anything the half-resolution grid missed joins its neighbour's frame.
    leftover = present & (full == 0)
    for _ in range(6):
        if not leftover.any(): break
        g = full.copy()
        for r in neighbours(full):
            g = np.where((g == 0) & leftover & (r > 0), r, g)
        full = g; leftover = present & (full == 0)
    return [(full == i + 1) for i in range(FRAMES)], 'components'


def column_masks(alpha, w):
    """Fallback: cut at the thinnest column near each nominal boundary."""
    present = alpha > 8
    step = w / FRAMES
    col = present.sum(0)
    cuts = [0]
    for i in range(1, FRAMES):
        nom = int(round(i * step)); win = int(round(step / 3))
        lo, hi = max(1, nom - win), min(w - 1, nom + win)
        cuts.append(lo + int(np.argmin(col[lo:hi])))
    cuts.append(w)
    out = []
    for i in range(FRAMES):
        m = np.zeros(alpha.shape, bool)
        m[:, cuts[i]:cuts[i + 1]] = True
        out.append(m & present)
    return out


def foot(body):
    h, w = body.shape
    rows = np.flatnonzero(body.sum(1) >= 3)
    top, low = rows[0], rows[-1]
    band = max(2, round((low - top + 1) * 0.02))
    ys, xs = np.nonzero(body[low - band + 1: low + 1])
    allx = np.nonzero(body)[1]
    return {'foot_y': round((low + 1) / h, 4), 'foot_x': round((xs.min() + xs.max() + 1) / 2 / w, 4),
            'foot_w': round((xs.max() - xs.min() + 1) / w, 4),
            'body_x': round(float(allx.mean() + 0.5) / w, 4)}


def resize(im, scale):
    w, h = im.size
    return im.convert('RGBa').resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS).convert('RGBA')


def ref_heights():
    """1x height of each character's existing climbing sprite."""
    out = {}
    for sub in ('machines', 'climbers'):
        p = os.path.join(ART, sub, 'manifest.json')
        if not os.path.exists(p): continue
        for k, v in json.load(open(p)).items():
            if isinstance(v, dict) and k.endswith('-climbing') and 'h' in v:
                out[k[:-len('-climbing')]] = v['h']
    return out


def main(src, only=()):
    src = os.path.abspath(src)
    refs = ref_heights()
    manifest = {'_': {
        'note': 'Walk cycles, cut by art/build_walk.py from the six-frame sheets art/walk/<id>-sheet.png '
                '(rendered by art/walk.js). Six frames per character, <id>-walk-1 .. <id>-walk-6, a loop: '
                'contact, low, push off, opposite contact, low, push off. w and h are the 1x frame size in px '
                '(@2x doubles both); foot_x, foot_y, foot_w and body_x are fractions of that frame, measured '
                'from its alpha. Place a frame by body_x and foot_y: foot_x is the lowest point, which '
                'in a walk cycle swaps between the lead foot and the rear foot and so swings by half a '
                'stride; body_x is the torso and advances evenly. One scale per character, from the median frame height, so the figure does not pulse; '
                'it puts the walking figure at the same 1x height as that character\'s <id>-climbing sprite. '
                'facing is as drawn; mirrored says whether the renderer must flip it to walk to the right.',
        'frames': FRAMES}}
    mpath = os.path.join(src, 'manifest.json')
    if only and os.path.exists(mpath):
        manifest = json.load(open(mpath)) | manifest
    sheets = sorted(f for f in os.listdir(src) if f.endswith('-sheet.png'))
    if only:
        sheets = [f for f in sheets if f[:-len('-sheet.png')] in only]
    for f in sheets:
        key = f[:-len('-sheet.png')]
        raw, alpha, opened, holes = cut_sheet(os.path.join(src, f), key)
        masks, how = frame_masks(alpha, raw.shape[1])
        if masks is None:
            masks = column_masks(alpha, raw.shape[1])
        crops = []
        for m in masks:
            a = alpha * m
            bbox = Image.fromarray((a > 8).astype(np.uint8) * 255).getbbox()
            if bbox is None: crops.append(None); continue
            rgba = np.dstack([raw, a]).astype(np.uint8)
            x0, y0, x1, y1 = bbox
            crops.append((Image.fromarray(rgba, 'RGBA').crop(bbox), (opened & m)[y0:y1, x0:x1]))
        heights = [c[0].size[1] for c in crops if c]
        if len(heights) != FRAMES:
            print(f'{key}: only {len(heights)} frames found ({how}); skipped'); continue
        target = refs.get(key)
        scale = (target / float(np.median(heights))) if target else (220.0 / float(np.median(heights)))
        for n, c in enumerate(crops, 1):
            im, body = c
            ft = foot(body)
            one, two = resize(im, scale), resize(im, scale * 2)
            one.save(os.path.join(src, f'{key}-walk-{n}.webp'), 'WEBP', quality=88, method=6)
            two.save(os.path.join(src, f'{key}-walk-{n}@2x.webp'), 'WEBP', quality=84, method=6)
            manifest[f'{key}-walk-{n}'] = {
                'w': one.size[0], 'h': one.size[1], **ft, 'character': key, 'frame': n,
                'facing': 'right', 'mirrored': False, 'scale': round(scale, 5)}
        print(f'{key}: {how}, holes {holes}, scale {scale:.4f}, '
              f'ref h {target}, sizes {[manifest[f"{key}-walk-{n}"]["h"] for n in range(1, FRAMES + 1)]}')
    with open(mpath, 'w') as fh:
        json.dump(manifest, fh, indent=1, sort_keys=True)
        fh.write('\n')
    print(f'\n{len(sheets)} sheets cut, {len(manifest) - 1} frames in the manifest at {mpath}')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ART, 'walk'), set(sys.argv[2:]))
