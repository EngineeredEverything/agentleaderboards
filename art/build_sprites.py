#!/usr/bin/env python3
"""Cut the Woven Atlas character art out of its linen background for the hero.

Reads <src>/<cast>-<pose>.png (from the art branch's art/poses), writes
art/climbers/<cast>-<pose>.webp at one fixed scale (20% of the source, so every
pose keeps the same body size) with a transparent background, and
art/climbers/manifest.json with each sprite's size and foot position.
Usage: python3 art/build_sprites.py <src_dir>
       python3 art/build_sprites.py --tidy   re-crop the existing sprites to the
                                              figure (drops stray linen specks that
                                              widen the box and lift the feet)
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cutout import cutout
from PIL import Image

# Characters whose own outfit is the colour of the linen: skip interior-hole
# removal so the outfit isn't punched through.
NO_HOLES = {'scout'}

def tidy(im):
    """Crop a sprite to its figure, without stray specks, and find its foot point
    the way cutout() does (median x of the bottom 8% of opaque pixels)."""
    from build_scene import keep_main
    im = keep_main(im.convert('RGBA'), 0.02)
    a = im.getchannel('A').load(); w, h = im.size
    xs = sorted(x for y in range(int(h * 0.92), h) for x in range(w) if a[x, y] > 128)
    return im, round(xs[len(xs) // 2] / w, 3) if xs else 0.5


def tidy_all():
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'climbers')
    mpath = os.path.join(out, 'manifest.json')
    manifest = json.load(open(mpath))
    for key, info in sorted(manifest.items()):
        path = os.path.join(out, key + '.webp')
        im = Image.open(path)
        clean, foot_x = tidy(im)
        if clean.size == im.size:
            continue
        clean.save(path, 'WEBP', quality=86, method=6)
        print(key, im.size, '->', clean.size, 'foot_x', info['foot_x'], '->', foot_x)
        manifest[key] = {'w': clean.width, 'h': clean.height, 'foot_x': foot_x}
    with open(mpath, 'w') as fh:
        json.dump(manifest, fh, indent=1, sort_keys=True)


def main(src):
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'climbers')
    os.makedirs(out, exist_ok=True)
    manifest = {}
    for f in sorted(os.listdir(src)):
        if not f.endswith('.png'):
            continue
        key = f[:-4]
        cast = key.rsplit('-', 1)[0]
        tmp = os.path.join(out, key + '.png')
        info = cutout(os.path.join(src, f), tmp, holes=cast not in NO_HOLES)
        im, foot_x = tidy(Image.open(tmp))
        im.save(os.path.join(out, key + '.webp'), 'WEBP', quality=86, method=6)
        os.remove(tmp)
        manifest[key] = {'w': im.width, 'h': im.height, 'foot_x': foot_x}
        print(key, info)
    with open(os.path.join(out, 'manifest.json'), 'w') as fh:
        json.dump(manifest, fh, indent=1, sort_keys=True)

if __name__ == '__main__':
    tidy_all() if sys.argv[1] == '--tidy' else main(sys.argv[1])
