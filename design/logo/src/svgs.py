from geom import *
def svg(body,w=1024,h=1024,vb=None):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb or "0 0 1024 1024"}" width="{w}" height="{h}">{body}</svg>'
def plate(x,y,wd,rx,fill,ht=None): return f'<rect x="{x}" y="{y}" width="{wd}" height="{ht or wd}" rx="{rx}" fill="{fill}"/>'
def rimplate(x,y,wd,rx,fill,rim,rw=8):
    return plate(x,y,wd,rx,fill)+f'<rect x="{x+rw/2}" y="{y+rw/2}" width="{wd-rw}" height="{wd-rw}" rx="{max(rx-rw/2,0)}" fill="none" stroke="{rim}" stroke-width="{rw}"/>'

def glyph_full(cx,cy,sc,color=INK,outline=None,ocolor=WHITE):
    hexd,tri,lines,sw,T=die_full(); a=anvil_full(T)
    mid=(GH_FULL_TOP+GH_FULL_BOT)/2
    g=f'<g transform="translate({cx+XOFF*sc:.2f},{cy}) scale({sc}) translate(0,{-mid})">'
    j=' stroke-linejoin="miter" stroke-miterlimit="10"'
    if outline:
        o=2*outline
        g+=f'<path d="{a}" fill="{ocolor}" stroke="{ocolor}" stroke-width="{6+o}" stroke-linejoin="round"/>'
        g+=f'<path d="{hexd}" fill="none" stroke="{ocolor}" stroke-width="{sw+o}"{j}/>'
        g+=f'<path d="{tri}" fill="{ocolor}" stroke="{ocolor}" stroke-width="{sw+o}"{j}/>'
        g+=f'<path d="{lines}" fill="none" stroke="{ocolor}" stroke-width="{sw+o}"/>'
    g+=f'<path d="{a}" fill="{color}" stroke="{color}" stroke-width="6" stroke-linejoin="round"/>'
    g+=f'<path d="{hexd}" fill="none" stroke="{color}" stroke-width="{sw}"{j}/>'
    g+=f'<path d="{tri}" fill="{color}" stroke="{color}" stroke-width="{sw}"{j}/>'
    g+=f'<path d="{lines}" fill="none" stroke="{color}" stroke-width="{sw}"/>'
    return g+'</g>'

def glyph_reduced(cx,cy,sc,color=INK,outline=None,ocolor=WHITE):
    die,T=die_reduced(); a=anvil_reduced(T)
    mid=(GH_RED_TOP+GH_RED_BOT)/2
    g=f'<g transform="translate({cx+XOFF*sc*0.5:.2f},{cy}) scale({sc}) translate(0,{-mid})">'
    if outline:
        o=2*outline
        g+=f'<path d="{a}" fill="{ocolor}" stroke="{ocolor}" stroke-width="{6+o}" stroke-linejoin="round"/>'
        g+=f'<path d="{die}" fill="{ocolor}" fill-rule="evenodd" stroke="{ocolor}" stroke-width="{o}" stroke-linejoin="round"/>'
    g+=f'<path d="{a}" fill="{color}" stroke="{color}" stroke-width="6" stroke-linejoin="round"/>'
    g+=f'<path d="{die}" fill="{color}" fill-rule="evenodd"/>'
    return g+'</g>'

def classify(g,sentinel):
    return g.replace(f' fill="{sentinel}" stroke="{sentinel}"',' class="g s"').replace(f' fill="{sentinel}"',' class="g"')
