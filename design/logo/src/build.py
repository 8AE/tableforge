import io, struct, sys, os
sys.path.insert(0,'.')
from svgs import *
import svgs as S, geom as G
import cairosvg
from PIL import Image, ImageFilter
OUT="../final"; os.makedirs(OUT,exist_ok=True)
CX,CY=512,500
RSC=1.2      # reduced glyph scale on a plate
FS=1.0       # full glyph scale on a plate (glyph ~700 x 490 of 1024)
GH_FULL=G.GH_FULL_BOT-G.GH_FULL_TOP; GH_RED=G.GH_RED_BOT-G.GH_RED_TOP

def render(s,size):
    return Image.open(io.BytesIO(cairosvg.svg2png(bytestring=s.encode(),output_width=size,output_height=size))).convert("RGBA")
def w(name,s): open(f"{OUT}/{name}","w").write(s)

# ================= PRIMARY: black #111111 on white #FFFFFF, hairline rim #D0D4DA =================
master_full  = svg(rimplate(0,0,1024,225,WHITE,RIM_L)+glyph_full(CX,CY,FS))
master_red   = svg(rimplate(0,0,1024,225,WHITE,RIM_L)+glyph_reduced(CX,CY,RSC))
p=1024*0.06; pw=1024-2*p
linux_svg    = svg(rimplate(p,p,pw,pw*0.22,WHITE,RIM_L,rw=8*pw/1024)+glyph_full(512,512-12*pw/1024,pw/1024*FS))
favicon_light= svg(rimplate(0,0,1024,225,WHITE,RIM_L)+glyph_reduced(CX,CY+8,RSC),w=64,h=64)
w("master-full.svg",master_full); w("master-reduced.svg",master_red); w("icon-linux.svg",linux_svg); w("favicon-light.svg",favicon_light)

# ================= DARK: white on #111111, rim #2A2A2A =================
def mac_body(full,color,fill,rim,rw=4):
    gl=(glyph_full(512,512-12*.805,0.805*FS,color=color) if full else glyph_reduced(512,512,0.805*RSC,color=color))
    return (plate(100,100,824,185,fill)+
            f'<rect x="{100+rw/2}" y="{100+rw/2}" width="{824-rw}" height="{824-rw}" rx="{185-rw/2}" fill="none" stroke="{rim}" stroke-width="{rw}"/>'+gl)
icon_dark    = svg(mac_body(True,WHITE,DARK,RIM_D,rw=6))   # rim 1.5x
favicon_dark = svg(rimplate(0,0,1024,225,DARK,RIM_D)+glyph_reduced(CX,CY+8,RSC,color=WHITE),w=64,h=64)
w("icon-dark.svg",icon_dark); w("favicon-dark.svg",favicon_dark)

# favicon.svg: switches with prefers-color-scheme
SENT="#010203"
sw_style=(f"<style>.p{{fill:{WHITE}}}.r{{fill:none;stroke:{RIM_L};stroke-width:8}}.g{{fill:{INK}}}.s{{stroke:{INK}}}"
          f"@media (prefers-color-scheme:dark){{.p{{fill:{DARK}}}.r{{stroke:{RIM_D}}}.g{{fill:{WHITE}}}.s{{stroke:{WHITE}}}}}</style>")
favicon = svg(sw_style+'<rect class="p" width="1024" height="1024" rx="225"/><rect class="r" x="4" y="4" width="1016" height="1016" rx="221"/>'
              +classify(glyph_reduced(CX,CY+8,RSC,color=SENT),SENT),w=64,h=64)
w("favicon.svg",favicon)

# logo marks (glyph only, reduced shape, tight viewBox)
hh=GH_RED/2; vb=f"-258 {-hh-6:.0f} 530 {2*hh+12:.0f}"
def mark(color,style=""):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="530" height="{2*hh+12:.0f}"{style}>{glyph_reduced(0,0,1.0,color=color)}</svg>'
w("logo-mark.svg",mark("currentColor",f' style="color:{INK}"')); w("logo-mark-white.svg",mark(WHITE))

# ---- raster helpers ----
def linux(size):     return render(linux_svg,size)
WS=0.66*1024/GH_FULL          # Windows: glyph in the centre 66%
def win_plate(size): return render(svg(rimplate(0,0,1024,0,WHITE,RIM_L)+glyph_full(CX,CY,WS)),size)
def plateless(size,full):
    H=GH_FULL if full else GH_RED
    sc=0.92*1024/H
    o=1024/(size*sc)
    g=(glyph_full(512,512,sc,color=INK,outline=o,ocolor=WHITE) if full else glyph_reduced(512,512,sc,color=INK,outline=o,ocolor=WHITE))
    return render(svg(g),size)
def _shadowed(body_svg,size):
    im=render(body_svg,size)
    if size>=128:
        a=render(svg(plate(100,100,824,185,"#000")),size).split()[3]
        sh=Image.new("RGBA",(size,size),(0,0,0,0)); sh.putalpha(a.point(lambda v:int(v*0.30)))
        off=int(round(10*size/1024))
        sh2=Image.new("RGBA",(size,size),(0,0,0,0)); sh2.paste(sh,(0,off))
        sh2.putalpha(sh2.split()[3].filter(ImageFilter.GaussianBlur(14*size/1024)))
        im=Image.alpha_composite(sh2,im)
    return im
def mac(size):      return _shadowed(svg(mac_body(size>=128,INK,WHITE,RIM_L)),size)
def mac_dark(size): return _shadowed(svg(mac_body(size>=128,WHITE,DARK,RIM_D,rw=(6 if size>=128 else 4))),size)

# ---- PNGs ----
linux(1024).save(f"{OUT}/icon.png"); linux(512).save(f"{OUT}/icon-512.png")
render(svg(plate(0,0,1024,0,WHITE)+glyph_full(CX,CY,WS)),1024).convert("RGB").save(f"{OUT}/icon-source.png")
mac(1024).save(f"{OUT}/icon-mac-1024.png"); mac_dark(1024).save(f"{OUT}/icon-mac-dark-1024.png")
render(favicon_light,32).save(f"{OUT}/favicon-32.png"); render(favicon_light,16).save(f"{OUT}/favicon-16.png")
render(svg(plate(0,0,1024,0,WHITE)+glyph_full(CX,CY,WS)),180).convert("RGB").save(f"{OUT}/apple-touch-icon.png")

# ---- icns ----
def icns(path,fn):
    types=[(b'icp4',16),(b'icp5',32),(b'icp6',64),(b'ic07',128),(b'ic08',256),(b'ic09',512),(b'ic10',1024),
           (b'ic11',32),(b'ic12',64),(b'ic13',256),(b'ic14',512)]
    cache={}; chunks=b''
    for t,s in types:
        if s not in cache:
            b=io.BytesIO(); fn(s).save(b,"PNG",optimize=True); cache[s]=b.getvalue()
        chunks+=t+struct.pack(">I",8+len(cache[s]))+cache[s]
    open(path,"wb").write(b'icns'+struct.pack(">I",8+len(chunks))+chunks)
icns(f"{OUT}/icon.icns",mac); icns(f"{OUT}/icon-dark.icns",mac_dark)

# ---- ico: white rounded plate with hairline rim at every size; reduced <=64, full >=128 ----
def ico(path):
    sizes=[16,24,32,48,64,128,256]
    imgs=[(s,render(master_red if s<=64 else master_full,s)) for s in sizes]
    data=[]
    for s,im in imgs:
        b=io.BytesIO(); im.save(b,"PNG"); data.append(b.getvalue())
    hdr=struct.pack("<HHH",0,1,len(imgs)); off=6+16*len(imgs); ent=b''
    for (s,_),d in zip(imgs,data):
        ent+=struct.pack("<BBBBHHII",0 if s>=256 else s,0 if s>=256 else s,0,0,1,32,len(d),off); off+=len(d)
    open(path,"wb").write(hdr+ent+b''.join(data))
ico(f"{OUT}/icon.ico")
print("ok")
