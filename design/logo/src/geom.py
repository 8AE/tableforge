"""Tableforge logo geometry v2: black-on-white. Glyph built in local units around the die centre (0,0)."""
import math
INK="#111111"; WHITE="#FFFFFF"; RIM_L="#D0D4DA"; DARK="#111111"; RIM_D="#2A2A2A"

def hexpts(R, cx=0, cy=0):   # pointy-top: top, UR, LR, bottom, LL, UL
    return [(cx+R*math.cos(math.radians(a)), cy+R*math.sin(math.radians(a))) for a in (-90,-30,30,90,150,210)]
def P(pts): return "M"+" L".join(f"{x:.2f},{y:.2f}" for x,y in pts)+"Z"
def pol(r,a): return (r*math.cos(math.radians(a)), r*math.sin(math.radians(a)))

# ---------- FULL (>= 64px): d20 drawn with thin facet strokes ----------
F=dict(R_out=235, sw=22, tri=0.50, overlap=46)
def die_full():
    f=F; sw=f['sw']; Rc=f['R_out']-0.577*sw
    V=hexpts(Rc)                       # V0 top, V1 UR, V2 LR, V3 bottom, V4 LL, V5 UL
    r=Rc*f['tri']
    A,B,C=pol(r,210),pol(r,330),pol(r,90)
    tri=P([A,B,C])
    segs=[(A,V[0]),(A,V[4]),(A,V[5]),(B,V[0]),(B,V[1]),(B,V[2]),(C,V[2]),(C,V[3]),(C,V[4])]
    lines=" ".join(f"M{a[0]:.2f},{a[1]:.2f} L{b[0]:.2f},{b[1]:.2f}" for a,b in segs)
    return P(V), tri, lines, sw, f['R_out']-f['overlap']   # outline hex, centre triangle, 9 facet lines, stroke, anvil top y

def anvil(T, heel=-215, face_end=105, step=16, tip=(274,46), under=(118,92), waist=76, heel_h=48,
          base_top=205, base_h=250, foot=150, waist_top=112, cove=-140):
    def q(x,y): return f"{x:.2f},{T+y:.2f}"
    return (f"M{q(heel,0)} L{q(face_end,0)} "
            f"Q{q(215,2)} {q(tip[0],tip[1])} "                       # horn top, tapering to the point
            f"Q{q(190,under[1]-8)} {q(under[0],under[1])} "              # horn underside sweeping back
            f"Q{q(waist+8,under[1]+6)} {q(waist,waist_top+16)} "         # into the waist
            f"L{q(waist,base_top-48)} Q{q(waist,base_top-12)} {q(waist+44,base_top)} "   # waist flares to base
            f"L{q(foot,base_h)} L{q(-foot,base_h)} L{q(-waist-44,base_top)} "
            f"Q{q(-waist,base_top-12)} {q(-waist,base_top-48)} L{q(-waist,waist_top)} "
            f"Q{q(-waist-4,heel_h+6)} {q(cove,heel_h)} L{q(heel,heel_h)} Z")
def anvil_full(T): return anvil(T)

# ---------- REDUCED (<= 48px): solid hexagon, fused triangle knock-out, chunky anvil ----------
R_RED=222
def die_reduced():
    outer=hexpts(R_RED); tri=[pol(R_RED*0.52,a) for a in (210,330,90)]
    return P(outer)+" "+P(tri), R_RED-50
def anvil_reduced(T):
    return anvil(T,heel=-238,face_end=100,step=26,tip=(262,66),under=(122,108),waist=92,heel_h=70,
                 base_top=176,base_h=214,foot=165,waist_top=118,cove=-150)
GH_FULL_TOP=-235; GH_FULL_BOT=(235-46)+250
GH_RED_TOP=-R_RED; GH_RED_BOT=(R_RED-50)+214
XOFF=-14
