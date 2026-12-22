#!/usr/bin/env python3
"""Cut the Woven Atlas character art out of its linen background for the hero.

Reads <src>/<cast>-<pose>.png (from the art branch's art/poses), writes
art/climbers/<cast>-<pose>.webp at one fixed scale (20% of the source, so every
pose keeps the same body size) with a transparent background, and
art/climbers/manifest.json with each sprite's size and foot position.
Usage: python3 art/build_sprites.py <src_dir>
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cutout import cutout
from PIL import Image

# Characters whose own outfit is the colour of the linen: skip interior-hole
# removal so the outfit isn't punched through.
NO_HOLES = {'scout'}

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
        Image.open(tmp).save(os.path.join(out, key + '.webp'), 'WEBP', quality=86, method=6)
        os.remove(tmp)
        manifest[key] = {'w': info['w'], 'h': info['h'], 'foot_x': info['foot_x']}
        print(key, info)
    with open(os.path.join(out, 'manifest.json'), 'w') as fh:
        json.dump(manifest, fh, indent=1, sort_keys=True)

if __name__ == '__main__':
    main(sys.argv[1])
