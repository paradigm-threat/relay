from pathlib import Path
import json, math, shutil, zipfile, io, html
from PIL import Image, ImageDraw, ImageFont
import cairosvg
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import xml.etree.ElementTree as ET
R=Path(__file__).resolve().parent.parent; R.mkdir(exist_ok=True)
LIGHT='#F1F5F9'; DARK='#0B1220'; SKY='#7DD3FC'; BLUE='#0369A1'; TILE='#152638'; WHITE='#FFFFFF'
# All marks authored on a 100-unit grid; geometry is vector path data, not raster tracing.
def s(d,w=10): return {'d':d,'stroke':w}
def f(d): return {'d':d,'stroke':0}
def circ(x,y,r): return f(f'M{x-r} {y}a{r} {r} 0 1 0 {2*r} 0a{r} {r} 0 1 0 {-2*r} 0Z')
M=[
('M01','Relay C','Angular C and forward relay; refined heritage.',[s('M73 24H47L25 50l22 26h26',11),s('M60 38l12 12-12 12',10)]),
('M02','Open orbit','A rounded C with an open communication port.',[s('M73 29A32 32 0 1 0 73 71',12),circ(78,50,7)]),
('M03','Split C','Two modular brackets form a C-shaped channel.',[s('M70 22H40L19 43',12),s('M19 57l21 21h30',12)]),
('M04','Solid cut','Bold circular silhouette with a machined opening.',[f('M82 29A38 38 0 1 0 82 71L65 61A18 18 0 1 1 65 39Z')]),
('M05','Corner C','Square-cut C suggests a stable workspace.',[f('M79 16H35L16 35V65L35 84H79V68H42L32 58V42L42 32H79Z')]),
('M06','Twin relay','Linked directional forms; a distributed bus.',[s('M18 38l17-17h24l12 12',10),s('M82 62L65 79H41L29 67',10),s('M32 50h36M57 39l11 11-11 11',9)]),
('M07','Branch port','Three routes meet at a single system node.',[s('M26 25v50M26 50h20l27-25M46 50l27 25',10),circ(73,25,7),circ(73,75,7)]),
('M08','Tree C','A branching stem emerges from a C chassis.',[s('M73 22H42L19 50l23 28h31',9),s('M47 63V42m0 11 16-16m-16 11-10-10',8)]),
('M09','Node triad','Three joined endpoints; local and fleet paths.',[s('M27 68l23-37 23 37',9),circ(27,68,10),circ(50,31,10),circ(73,68,10)]),
('M10','Signal hinge','Two coupled corners suggest a client hook.',[s('M20 54V23h31M80 46v31H49',12),s('M37 63l26-26',12)]),
('M11','Home frame','A calm home silhouette without literal hardware.',[s('M20 47l30-26 30 26v32H58V59H42v20H20Z',9)]),
('M12','Workspace port','A window frame with a purposeful open corner.',[s('M80 39V22H20V78H80V70M20 39h60',10),s('M60 54h21',10)]),
('M13','Window tile','A compact split-pane OS symbol.',[s('M20 21H80V79H20Z M20 39h60 M43 39v40',9)]),
('M14','Console gate','A prompt and baseline, without a speech bubble.',[s('M23 26l25 24-25 24M54 74h23',12)]),
('M15','Mesh aperture','A hexagonal open frame and central endpoint.',[s('M75 35L50 20 25 35V65L50 80 75 65',10),circ(50,50,9)]),
('M16','Folded route','A single continuous geometric route.',[s('M75 22H37L22 37v26l15 15h38V57H49V43h26',10)]),
('M17','Letter c','Typographic single-letter favicon concept.',[]),
('M18','Wordmark only','ClevOS name; lockup rather than icon.',[]),
('M19','Relay lockup','Heritage symbol and name for wide chrome.',[]),
('M20','Mesh stack','Stacked symbol and name for compact signage.',[]),
]
fontfile='/usr/share/fonts/opentype/inter/InterDisplay-SemiBold.otf'; font=TTFont(fontfile); gs=font.getGlyphSet(); cm=font.getBestCmap(); units=font['head'].unitsPerEm
# Convert wordmark to paths once; no font dependency in exports.
def lettering(txt,size=70,tracking=-1.7):
    scale=size/units; pen=SVGPathPen(gs); x=0
    for c in txt:
        g=cm[ord(c)]; gs[g].draw(TransformPen(pen,(scale,0,0,-scale,x,0))); x+=font['hmtx'][g][0]*scale+tracking
    return pen.getCommands(), x-tracking
wd,ww=lettering('ClevOS',70); cd,cw=lettering('c',108,0)
M[-2]=(M[-2][0],M[-2][1],M[-2][2],[f(cd)])
def svg(inner,w=100,h=100): return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{inner}</svg>'
def rect(w,h,color,r=0): return f'<rect width="{w}" height="{h}" rx="{r}" fill="{color}"/>'
def geometry(mid,color):
    if mid=='M17': return f'<path d="{cd}" fill="{color}" transform="translate({(100-cw)/2:.3f} 77)"/>'
    if mid=='M18':
        k=86/ww; return f'<path d="{wd}" fill="{color}" transform="translate(7 60) scale({k})"/>'
    if mid=='M19':
        return f'<g transform="translate(1 32) scale(.36)">{geometry("M01",color)}</g><path d="{wd}" fill="{color}" transform="translate(39 57) scale({59/ww})"/>'
    if mid=='M20':
        return f'<g transform="translate(23 8) scale(.54)">{geometry("M15",color)}</g><path d="{wd}" fill="{color}" transform="translate(9 79) scale({82/ww})"/>'
    paths=next(x[3] for x in M if x[0]==mid)
    return ''.join(f'<path d="{p["d"]}" '+(f'fill="none" stroke="{color}" stroke-width="{p["stroke"]}" stroke-linecap="round" stroke-linejoin="round"' if p['stroke'] else f'fill="{color}"')+'/>' for p in paths)
def mark(mid,color,bg=None,scale=1,r=0):
    return svg((rect(100,100,bg,r) if bg else '')+f'<g transform="translate({50*(1-scale)} {50*(1-scale)}) scale({scale})">{geometry(mid,color)}</g>')
def lock(mid,theme,stack=False,background=False):
    fg,tx,bg=(BLUE,DARK,LIGHT) if theme=='light' else (SKY,LIGHT,DARK)
    if stack:
        w,h=340,250; inner=(rect(w,h,bg) if background else '')+f'<g transform="translate(120 25)">{geometry(mid,fg)}</g><path d="{wd}" fill="{tx}" transform="translate({(w-ww)/2:.3f} 205)"/>'
    else:
        w,h=round(125+ww+18),110; inner=(rect(w,h,bg) if background else '')+f'<g transform="translate(5 5)">{geometry(mid,fg)}</g><path d="{wd}" fill="{tx}" transform="translate(116 77)"/>'
    return svg(inner,w,h)
def put(p,t): p=R/p; p.parent.mkdir(parents=True,exist_ok=True); p.write_text(t,encoding='utf-8'); return p
def png(p,src,w,h=None):
    p=R/p;p.parent.mkdir(parents=True,exist_ok=True);cairosvg.svg2png(bytestring=src.encode(),write_to=str(p),output_width=w,output_height=h or w);return p
def im(src,w,h=None): return Image.open(io.BytesIO(cairosvg.svg2png(bytestring=src.encode(),output_width=w,output_height=h or w))).convert('RGBA')
finals={'A':('M01','Relay C'),'B':('M15','Mesh aperture'),'C':('M12','Workspace port')}
for mid,n,desc,ps in M:
    for theme,fg,bg in [('light',BLUE,LIGHT),('dark',SKY,DARK)]:
        put(Path('exploration/vectors')/f'{mid}-{theme}.svg',mark(mid,fg)); put(Path('exploration/swatches')/f'{mid}-{theme}.svg',mark(mid,fg,bg))
# Two deliberately wrong boundary samples, in separate reject folder.
rejects=[('R01','Reject: generic chat','Bubble implies a chat-only product.',svg(rect(100,100,'#FFFFFF',15)+'<path d="M24 23H76Q85 23 85 32V63Q85 72 76 72H48L29 86V72H24Q15 72 15 63V32Q15 23 24 23Z" fill="#64748B"/><path d="M34 42h32M34 54h22" stroke="white" stroke-width="6" stroke-linecap="round"/>')),('R02','Reject: neon gradient','Purple glow conflicts with the slate/sky identity.',svg('<defs><linearGradient id="g"><stop stop-color="#A855F7"/><stop offset="1" stop-color="#4338CA"/></linearGradient></defs>'+rect(100,100,'#FFFFFF',15)+'<circle cx="50" cy="50" r="39" fill="#DDD6FE"/><circle cx="50" cy="50" r="31" fill="url(#g)"/><path d="M50 28l6 16 16 6-16 6-6 16-6-16-16-6 16-6Z" fill="white"/>'))]
for mid,n,d,v in rejects: put(Path('exploration/rejects')/f'{mid}.svg',v)
# preserve original exact mark as reference
# Original v2 reference files are preserved in reference/.
# Production exports for all three independently selectable candidates.
ns='http://schemas.android.com/apk/res/android'; ET.register_namespace('android',ns)
def ax(**kv): return {'{'+ns+'}'+k:str(v) for k,v in kv.items()}
def adapt_scale(mid): return {'M01':.84,'M15':.80,'M12':.75}[mid]
def adapt_transform(mid):
    k=adapt_scale(mid); t=(108-100*k)/2; return f'translate({t} {t}) scale({k})'
def vector(mid,fg):
    k=adapt_scale(mid); t=(108-100*k)/2
    root=ET.Element('vector',ax(width='108dp',height='108dp',viewportWidth=108,viewportHeight=108));g=ET.SubElement(root,'group',ax(scaleX=k,scaleY=k,translateX=t,translateY=t))
    for p in next(x[3] for x in M if x[0]==mid):
        attrs=ax(pathData=p['d'],fillColor=fg if not p['stroke'] else '#00000000')
        if p['stroke']: attrs.update(ax(strokeColor=fg,strokeWidth=p['stroke'],strokeLineCap='round',strokeLineJoin='round'))
        ET.SubElement(g,'path',attrs)
    return ET.tostring(root,encoding='unicode')
def adaptive(mono=False):
    e=ET.Element('adaptive-icon');e.set('xmlns:android',ns)
    for tag,val in [('background','@color/clevos_launcher_background'),('foreground','@drawable/clevos_launcher_foreground')]+([('monochrome','@drawable/clevos_launcher_monochrome')] if mono else []): ET.SubElement(e,tag,{'android:drawable':val})
    return ET.tostring(e,encoding='unicode')
def banner(mid,theme):
    fg,tx,bg=(BLUE,DARK,LIGHT) if theme=='light' else (SKY,LIGHT,DARK)
    # 640x360 design; both mark and wordmark contained in center 84% region.
    k=min(1.50,(640*.84-174)/ww); total=150+24+ww*k; x=(640-total)/2
    return svg(rect(640,360,bg)+f'<g transform="translate({x:.3f} 105) scale(1.5)">{geometry(mid,fg)}</g><path d="{wd}" fill="{tx}" transform="translate({x+174:.3f} 216) scale({k})"/>',640,360)
for letter,(mid,name) in finals.items():
    base=Path('finalists')/f'{letter}-{mid}'; art=base/'artwork'; web=base/'web'; andr=base/'android'/'res'; tv=base/'android-tv'/'res'
    for theme,fg,bg in [('light',BLUE,LIGHT),('dark',SKY,DARK)]:
        put(art/f'mark-{theme}.svg',mark(mid,fg)); put(art/f'tile-{theme}.svg',mark(mid,fg,bg,.91,20)); put(art/f'lockup-{theme}.svg',lock(mid,theme)); put(art/f'lockup-stacked-{theme}.svg',lock(mid,theme,True));
        for size in [48,96,192,512,1024]: png(art/f'mark-{theme}-{size}.png',mark(mid,fg),size)
        for size in [320,640]: png(base/'android-tv'/f'banner-{theme}-{size}x{size*9//16}.png',banner(mid,theme),size,size*9//16)
        put(base/'android-tv'/f'banner-{theme}.svg',banner(mid,theme))
        put(web/f'favicon-{theme}.svg',mark(mid,fg,bg,.97,16))
        for size in [16,32,48]: png(web/f'favicon-{theme}-{size}.png',mark(mid,fg,bg,.97,16),size)
    put(art/'mark-monochrome-black.svg',mark(mid,'#000000'));put(art/'mark-monochrome-white.svg',mark(mid,WHITE));
    put(art/'wordmark-light.svg',svg(f'<path d="{wd}" fill="{DARK}" transform="translate(8 65)"/>',round(ww+16),80));put(art/'wordmark-dark.svg',svg(f'<path d="{wd}" fill="{LIGHT}" transform="translate(8 65)"/>',round(ww+16),80))
    fav=im(mark(mid,SKY,DARK,.97,16),48);fav.save(R/web/'favicon.ico',sizes=[(16,16),(32,32),(48,48)])
    for size in [192,512]:
        png(web/f'icon-{size}.png',mark(mid,SKY,DARK,.90,0),size);png(web/f'maskable-{size}.png',mark(mid,SKY,DARK,.72,0),size)
    png(web/'apple-touch-icon.png',mark(mid,SKY,DARK,.90,0),180)
    put(web/'site.webmanifest',json.dumps({'name':'ClevOS','short_name':'ClevOS','icons':[{'src':f'icon-{n}.png','sizes':f'{n}x{n}','type':'image/png','purpose':'any'} for n in [192,512]]+[{'src':f'maskable-{n}.png','sizes':f'{n}x{n}','type':'image/png','purpose':'maskable'} for n in [192,512]],'theme_color':DARK,'background_color':DARK,'display':'standalone'},indent=2))
    put(web/'head.html','''<!-- Copy this directory to your public icon path and adjust URLs. -->\n<link rel="icon" href="/icons/favicon.ico" sizes="any">\n<link rel="icon" type="image/svg+xml" href="/icons/favicon-light.svg" media="(prefers-color-scheme: light)">\n<link rel="icon" type="image/svg+xml" href="/icons/favicon-dark.svg" media="(prefers-color-scheme: dark)">\n<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">\n<link rel="manifest" href="/icons/site.webmanifest">\n''')
    for size in [16,32,48]: shutil.copyfile(R/web/f'favicon-dark-{size}.png',R/web/f'favicon-{size}.png')
    shutil.copyfile(R/web/'apple-touch-icon.png',R/web/'apple-touch-180.png')
    # Adaptive master layers and safe-zone previews (108 canvas).
    for nm,fg in [('foreground',SKY),('monochrome',WHITE)]:
        a=svg(f'<g transform="{adapt_transform(mid)}">{geometry(mid,fg)}</g>',108,108);put(base/'android'/f'adaptive-{nm}.svg',a);png(base/'android'/f'adaptive-{nm}-432.png',a,432)
    put(base/'android'/'adaptive-background.svg',svg(rect(108,108,DARK),108,108));png(base/'android'/'adaptive-background-432.png',svg(rect(108,108,DARK),108,108),432)
    for nm,fg in [('foreground',SKY),('monochrome',WHITE)]: put(andr/'drawable'/f'clevos_launcher_{nm}.xml',vector(mid,fg))
    put(andr/'values'/'clevos_icon_colors.xml',f'<resources><color name="clevos_launcher_background">{DARK}</color></resources>')
    for api,mono in [(26,False),(33,True)]: put(andr/f'mipmap-anydpi-v{api}'/'ic_launcher.xml',adaptive(mono))
    for den,n,tvn in [('mdpi',48,80),('hdpi',72,120),('xhdpi',96,160),('xxhdpi',144,240),('xxxhdpi',192,320)]:
        png(andr/f'mipmap-{den}'/'ic_launcher.png',mark(mid,SKY,DARK,.86,18),n)
        png(tv/f'mipmap-{den}'/'ic_launcher_tv.png',mark(mid,SKY,DARK,.86,0),tvn)
        png(tv/f'drawable-{den}'/'clevos_banner.png',banner(mid,'dark'),tvn*2,tvn*9//8)
    for api in [26,33]: put(tv/f'mipmap-anydpi-v{api}'/'ic_launcher_tv.xml',adaptive(False))
    put(base/'android'/'manifest-snippet.xml', '<!-- Merge into existing application; not a standalone manifest. -->\n<application xmlns:android="http://schemas.android.com/apk/res/android" android:label="ClevOS" android:icon="@mipmap/ic_launcher"/>')
    put(base/'android-tv'/'manifest-snippet.xml','<!-- TV flavor overlay; merge shared android/res first. No HOME role implied. -->\n<application xmlns:android="http://schemas.android.com/apk/res/android" android:label="ClevOS" android:icon="@mipmap/ic_launcher_tv" android:banner="@drawable/clevos_banner"/>')
    play=png(base/'store'/'google-play-icon-512.png',mark(mid,SKY,DARK,.89,0),512);Image.open(play).convert('RGBA').save(play)
    # Previews: simulate viewport 72 of 108; actual OEM mask may differ.
    fg=im(svg(rect(108,108,DARK)+f'<g transform="{adapt_transform(mid)}">{geometry(mid,SKY)}</g>',108,108),432).crop((72,72,360,360));
    for shape in ['circle','squircle','rounded-square']:
        mask=Image.new('L',(288,288));d=ImageDraw.Draw(mask)
        if shape=='circle': d.ellipse((0,0,287,287),fill=255)
        elif shape=='rounded-square': d.rounded_rectangle((0,0,287,287),radius=48,fill=255)
        else:
            pts=[(144+143*math.copysign(abs(math.cos(t))**.5,math.cos(t)),144+143*math.copysign(abs(math.sin(t))**.5,math.sin(t))) for t in [i*2*math.pi/360 for i in range(360)]];d.polygon(pts,fill=255)
        out=fg.copy();out.putalpha(mask);p=R/base/'previews'/f'mask-{shape}.png';p.parent.mkdir(parents=True,exist_ok=True);out.save(p)
    put(base/'README.md',f'# {letter} / {mid} - {name}\n\nChoose this candidate as a complete family. Do not mix marks across platforms. See the root README for integration, platform specifications and review gates.\n')
# Board artwork (raster, single page; HTML companion is responsive).
F='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'; FB='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
def ft(n,b=False):return ImageFont.truetype(FB if b else F,n)
def text(d,xy,v,size=18,fill=DARK,b=False):d.text(xy,v,font=ft(size,b),fill=fill)
def wrap(d,v,maxw,size):
    lines=[];line=''
    for word in v.split():
        trial=(line+' '+word).strip()
        if d.textlength(trial,font=ft(size))>maxw and line: lines.append(line);line=word
        else:line=trial
    if line:lines.append(line)
    return lines
W=1600;H=1850;board=Image.new('RGB',(W,H),LIGHT);d=ImageDraw.Draw(board);text(d,(48,36),'ClevOS  /  mark exploration',42,DARK,True);text(d,(50,94),'20 candidates  ·  3 finalists  ·  2 rejected directions  /  slate + sky',22,'#475569');d.line((48,137,1552,137),fill='#CBD5E1',width=2)
for i,item in enumerate(M+[(r[0],r[1],r[2],[]) for r in rejects]):
    mid,n,desc,_=item;x=48+(i%4)*380;y=162+(i//4)*270; cw0=364;ch=250
    d.rounded_rectangle((x,y,x+cw0,y+ch),radius=14,fill=WHITE,outline='#CBD5E1',width=2)
    tag=next((k for k,v in finals.items() if v[0]==mid),None);text(d,(x+14,y+12),mid+'  '+n,19,DARK,True)
    if tag: d.rounded_rectangle((x+314,y+10,x+349,y+39),radius=6,fill='#E0F2FE');text(d,(x+326,y+13),tag,18,BLUE,True)
    for j,(theme,fg,bg) in enumerate([('light',BLUE,LIGHT),('dark',SKY,DARK)]):
        xx=x+14+j*170; yy=y+47;d.rounded_rectangle((xx,yy,xx+165,yy+133),radius=9,fill=bg)
        v=mark(mid,fg) if i<len(M) else rejects[i-len(M)][3]; a=im(v,130 if mid in ('M18','M19','M20') else 100);board.paste(a,(xx+(165-a.width)//2,yy+(133-a.height)//2),a)
        text(d,(xx+8,yy+108),theme,12,'#475569' if theme=='light' else '#CBD5E1')
    for l,line in enumerate(wrap(d,desc,332,16)[:2]):text(d,(x+15,y+190+l*22),line,16,'#475569')
    if i>=len(M):text(d,(x+15,y+231),'DO NOT USE',12,'#B91C1C',True)
board.save(R/'comparison-board.png')
# Finalist comparison with actual assets, native previews and tiny sizes.
W=1400;H=980;out=Image.new('RGB',(W,H),LIGHT);d=ImageDraw.Draw(out);text(d,(45,30),'ClevOS  /  finalists',42,DARK,True);text(d,(48,85),'A recommended  ·  B connected-system alternative  ·  C workspace alternative',22,'#475569')
for i,(letter,(mid,name)) in enumerate(finals.items()):
    x=48+i*445; y=140;d.rounded_rectangle((x,y,x+415,935),radius=16,fill=WHITE,outline='#CBD5E1',width=2);text(d,(x+18,y+15),letter+'  /  '+mid+'  '+name,24,DARK,True)
    if letter=='A':text(d,(x+18,y+51),'Recommended',17,BLUE,True)
    for j,theme in enumerate(['light','dark']):
        xx=x+18+j*192;yy=y+86;bg=LIGHT if j==0 else DARK;d.rounded_rectangle((xx,yy,xx+186,yy+142),radius=10,fill=bg);a=im(mark(mid,BLUE if j==0 else SKY),112);out.paste(a,(xx+37,yy+14),a)
    text(d,(x+18,y+245),'Favicon  /  actual pixels',17,'#475569',True)
    for j,n in enumerate([16,32,48]):
        xx=x+25+j*114; a=im(mark(mid,SKY,DARK,.97,16),n);out.paste(a,(xx, y+275),a);text(d,(xx,y+332),f'{n}px',16,'#475569')
    text(d,(x+18,y+370),'Adaptive masks  /  simulated',17,'#475569',True)
    for j,shape in enumerate(['circle','squircle','rounded-square']):
        a=Image.open(R/'finalists'/f'{letter}-{mid}'/'previews'/f'mask-{shape}.png').resize((92,92),Image.Resampling.LANCZOS);out.paste(a,(x+19+j*128,y+405),a)
    text(d,(x+18,y+520),'Android TV  /  16:9 banner',17,'#475569',True);a=im(banner(mid,'dark'),376,212);out.paste(a,(x+18,y+552),a)
out.save(R/'finalist-board.png')
# HTML board, single scrollable page, no remote dependencies.
cards=[]
for mid,n,desc,ps in M:
    tag=next((k for k,v in finals.items() if v[0]==mid),'');cards.append(f'<article><h2>{mid} · {html.escape(n)}'+(f' <span>Finalist {tag}</span>' if tag else '')+f'</h2><div class="swatches"><div class="light"><img alt="{n} on light" src="exploration/vectors/{mid}-light.svg"><small>Light</small></div><div class="dark"><img alt="{n} on dark" src="exploration/vectors/{mid}-dark.svg"><small>Dark</small></div></div><p>{html.escape(desc)}</p></article>')
for mid,n,desc,v in rejects: cards.append(f'<article><h2>{mid} · {n}</h2><div class="swatches"><div class="light"><img alt="Rejected mark" src="exploration/rejects/{mid}.svg"><small>Light</small></div><div class="dark"><img alt="Rejected mark" src="exploration/rejects/{mid}.svg"><small>Dark</small></div></div><p>{desc}</p></article>')
put(Path('index.html'),'''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ClevOS / icon kit</title><style> *{box-sizing:border-box}body{margin:0;background:#F1F5F9;color:#0B1220;font:16px system-ui,sans-serif}main{max-width:1480px;margin:auto;padding:32px}h1{font-size:clamp(28px,4vw,48px);margin:0}p{line-height:1.5;color:#475569}a{color:#0369A1}a:focus-visible{outline:3px solid #0369A1;outline-offset:4px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:16px}article{background:white;border:1px solid #CBD5E1;border-radius:14px;padding:14px}h2{font-size:17px;margin:0 0 12px}h2 span{color:#0369A1;font-size:13px;display:inline-block;margin-left:6px}.swatches{display:grid;grid-template-columns:1fr 1fr;gap:8px}.swatches div{display:flex;flex-direction:column;align-items:center;padding:12px;border-radius:9px}.swatches img{width:100px;height:100px;max-width:100%}.light{background:#F1F5F9;color:#475569}.dark{background:#0B1220;color:#CBD5E1}small{align-self:flex-start}article p{font-size:14px;margin-bottom:0}.final{width:100%;height:auto;border-radius:12px}footer{margin-top:32px}</style><main><h1>ClevOS / icon kit v1</h1><p>One brand, three surface profiles. 20 concepts and two deliberately rejected directions. A / M01 is recommended.</p><p><a href="comparison-board.png">Comparison board PNG</a> · <a href="finalist-board.png">Finalist board PNG</a> · <a href="README.md">Integration guide</a></p><section class="grid">'''+''.join(cards)+'''</section><h2 style="margin-top:32px;font-size:26px">Finalist comparison</h2><img class="final" src="finalist-board.png" alt="Finalists compared on light and dark, with favicons, adaptive masks and TV banners"><footer>ClevOS · CleverTree LLC · design exploration v1</footer></main></html>''')
put(Path('exploration/catalog.json'),json.dumps([{'id':mid,'name':n,'concept':desc,'finalist':next((k for k,v in finals.items() if v[0]==mid),None)} for mid,n,desc,_ in M],indent=2))
