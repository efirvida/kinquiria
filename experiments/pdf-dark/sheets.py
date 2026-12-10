"""Contact sheets: for each fixture, original | A (pageColors) | B (per-operation map) | C (A + images/forms redrawn) | Cw (C + white card under forms)."""
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
names = ["text","coloured-text","links","links-boxed","table","math","photo","plot","plot-transparent","tikz","tikz-shading","box","paper"]
modes = ["original","A","B","Bw","C","Cw"]
def sheet(group, file, scale=0.34):
    rows=[]
    for n in group:
        ims=[Image.open(f"{out}/{n}.{m}.png").convert("RGB") for m in modes]
        w,h=ims[0].size; w2,h2=int(w*scale),int(h*scale)
        row=Image.new("RGB",(w2*6+48,h2+16),(128,128,128)); d=ImageDraw.Draw(row)
        for i,im in enumerate(ims):
            row.paste(im.resize((w2,h2),Image.LANCZOS),(i*(w2+8),16)); d.text((i*(w2+8)+2,2),f"{n}: {modes[i]}",fill=(255,255,0))
        rows.append(row)
    W=max(r.width for r in rows); H=sum(r.height for r in rows)+4*len(rows)
    s=Image.new("RGB",(W,H),(128,128,128)); y=0
    for r in rows: s.paste(r,(0,y)); y+=r.height+4
    s.save(f"{out}/{file}")
sheet(["text","coloured-text","links","links-boxed","table","math"],"sheet-1-text-links-table-math.png")
sheet(["photo","plot","plot-transparent","tikz","tikz-shading","box"],"sheet-2-photo-plot-tikz-box.png")
sheet(["paper"],"sheet-3-paper.png",0.45)
sheet(["dense-p2","dense-p3"],"sheet-4-dense-pages.png",0.3)
