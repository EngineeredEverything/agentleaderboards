import sys, json
from PIL import Image, ImageDraw, ImageFilter, ImageStat
S1=(255,0,255); S2=(0,255,0)
def dist(a,b): return sum((x-y)**2 for x,y in zip(a,b))**0.5
def cutout(src, dst_png, scale=0.2, thresh=38, hole_thresh=30, holes=True, min_feature=11):
    im=Image.open(src).convert('RGB'); w,h=im.size
    # background colour from a border strip
    border=[im.getpixel((x,4)) for x in range(0,w,7)]+[im.getpixel((4,y)) for y in range(0,h,7)]
    bg=tuple(sorted(c[i] for c in border)[len(border)//2] for i in range(3))
    work=im.copy()
    for xy in [(2,2),(w-3,2),(2,h-3),(w-3,h-3),(w//2,2),(w//2,h-3),(2,h//2),(w-3,h//2)]:
        if work.getpixel(xy)!=S1: ImageDraw.floodfill(work, xy, S1, thresh=thresh)
    px=work.load(); src_px=im.load()
    # interior holes: seeds that look exactly like background linen
    found=0
    for y in (range(8,h-8,12) if holes else []):
        for x in range(8,w-8,12):
            p=px[x,y]
            if p in (S1,S2) or dist(p,bg)>14: continue
            trial=work.copy(); ImageDraw.floodfill(trial,(x,y),S2,thresh=hole_thresh)
            tp=trial.load(); pts=[]; 
            # sample region stats on a coarse grid
            n=0; acc=[0,0,0]; minx=w; maxx=0; miny=h; maxy=0
            for yy in range(0,h,3):
                for xx in range(0,w,3):
                    if tp[xx,yy]==S2 and px[xx,yy]!=S2:
                        n+=1; c=src_px[xx,yy]; acc=[acc[i]+c[i] for i in range(3)]
                        minx=min(minx,xx);maxx=max(maxx,xx);miny=min(miny,yy);maxy=max(maxy,yy)
            if n<20: continue
            mean=tuple(a/n for a in acc)
            if dist(mean,bg)<9:
                work=trial; px=work.load(); found+=1
    a=Image.new('L',(w,h),255); ap=a.load()
    for y in range(h):
        for x in range(w):
            if px[x,y] in (S1,S2): ap[x,y]=0
    a=a.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    # Specks of linen texture can survive; drop anything thinner than ~11 px
    # before measuring, so the crop and the foot point follow the figure.
    # (min_feature: odd filter size; smaller keeps thin parts such as a flag pole.)
    solid=a.point(lambda v:255 if v>128 else 0).filter(ImageFilter.MinFilter(min_feature)).filter(ImageFilter.MaxFilter(min_feature))
    bbox=solid.getbbox()
    a=Image.composite(a, Image.new('L',(w,h),0), solid.filter(ImageFilter.MaxFilter(2*min_feature-1)))
    rgba=im.copy(); rgba.putalpha(a); rgba=rgba.crop(bbox); solid=solid.crop(bbox)
    aw,ah=rgba.size; sl=solid.load()
    xs=sorted(x for y in range(int(ah*0.92),ah) for x in range(aw) if sl[x,y]>128)
    fx=(xs[len(xs)//2])/aw if xs else 0.5
    out=rgba.resize((max(1,round(aw*scale)),max(1,round(ah*scale))),Image.LANCZOS); out.save(dst_png, optimize=True)
    return {'w':out.size[0],'h':out.size[1],'foot_x':round(fx,3),'holes':found,'bg':bg}
if __name__=='__main__':
    print(json.dumps(cutout(sys.argv[1],sys.argv[2])))
