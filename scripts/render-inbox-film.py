"""Draw a continuous order conversation for the marketing sites. PIL, numpy, imageio-ffmpeg."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from functools import lru_cache
from pathlib import Path
import numpy as np
import imageio_ffmpeg as ff
import math, subprocess, tempfile, wave
out=Path('apps/web/public/demos')
green='#006949'; ink='#0e3028'; pale='#dcf8d8'; muted='#526962'; lime='#dcff78'
@lru_cache(None)
def font(n,b):
    file=Path('/System/Library/Fonts/Supplemental/Arial'+(' Bold' if b else '')+'.ttf')
    return ImageFont.truetype(str(file) if file.exists() else ('DejaVuSans-Bold.ttf' if b else 'DejaVuSans.ttf'),n)
def txt(x,y,s,n=20,c=ink,b=False):
    d.text((int(x),int(y)),s,fill=c,font=font(n,b))
def box(x,y,w,h,color='white',radius=15,border=None):
    d.rounded_rectangle((x,y,x+w,y+h),radius,fill=color,outline=border)
def dot(x,y,r,c):d.ellipse((x-r,y-r,x+r,y+r),fill=c)
def ease(a,b):
    u=max(0,min(1,(t-a)/(b-a)))
    return u*u*(3-2*u)
def appear(a,x,y,w,h,c):
    s=ease(a,a+.46)
    if not s:return False
    box(x,y+(1-s)*24,w*s,h,c,18)
    return s>.88
def typein(x,y,s,a,span=1.4,n=19,c=ink):
    q=s[:int(len(s)*ease(a,a+span))]
    txt(x,y,q+('|' if a<t<a+span else ''),n,c)
def shadow(x,y,w,h):
    for i in range(15,0,-1):
        box(x-i,y-i+10,w+2*i,h+2*i,(14,50,35,4),26+i)
def parcel(x,y,k=1):
    def p(points,col):d.polygon([(x+a*k,y+b*k) for a,b in points],fill=col)
    p([(0,12),(22,0),(44,12),(22,25)],'#fddf98')
    p([(0,12),(22,25),(22,52),(0,39)],'#cb7944')
    p([(22,25),(44,12),(44,39),(22,52)],'#efa958')
    p([(10,7),(16,3),(38,16),(38,27),(32,30),(32,19)],'#fff0c0')
Y,X=np.mgrid[0:720,0:1280]
glow=np.exp(-((X-950)**2+(Y-190)**2)/205000)
base=Image.fromarray(np.stack([209+35*glow,231+16*glow,227-61*glow],2).astype('uint8'))
logo=Image.open('apps/web/public/brand/nexadly-mark.png').convert('RGBA')
logo.thumbnail((46,46))
fps=30; seconds=24
def draw(frame):
    global d,t
    t=frame/fps
    im=base.copy();d=ImageDraw.Draw(im,'RGBA')
    for i in range(11):
        x=int((i*131+14*t)%1480)-100
        dot(x,round(370+276*math.sin(.47*t+i*1.1)),30+i*4,(255,255,255,35))
    # Travelling camera, phone on left and agent workspace on right.
    wide=ease(1.5,4.6); panel=ease(7.3,8.4)-ease(13.2,14.3)
    x=round(445-380*wide+11*math.sin(.59*t)); y=round(48+7*math.cos(.94*t))
    shadow(x,y,330,623);box(x,y,330,623,ink,44);box(x+9,y+9,312,605,'#f9faf2',37)
    box(x+108,y+18,114,20,ink,10)
    dot(x+44,y+81,21,green);txt(x+36,y+69,'N',22,'white',True)
    txt(x+78,y+56,'North Studio',21,ink,True);txt(x+78,y+85,'Business chat',14,muted)
    d.line((x+11,y+117,x+318,y+117),fill='#dce4dc')
    box(x+24,y+143,278,79,'white',15,'#e2ebde');parcel(x+40,y+155)
    txt(x+100,y+159,'Order #2048',19,ink,True);txt(x+100,y+185,'Canvas tote  /  Olive',16,muted)
    q='Has my tote shipped?'
    if t<2.25:typein(x+36,y+553,q,.25,1.8,17)
    elif appear(2.25,x+82,y+242,221,53,pale):txt(x+97,y+258,q,18)
    if appear(5.25,x+24,y+312,236,76,'white'):
        txt(x+39,y+326,'I’ll check order #2048.',18);txt(x+39,y+353,'One moment, please.',18)
    if appear(17,x+24,y+404,259,75,'white'):
        txt(x+39,y+418,'Yes! It left this morning.',18);txt(x+39,y+445,'Delivery is due Friday.',18)
    if appear(19.5,x+125,y+489,179,42,pale):txt(x+138,y+498,'Perfect, thanks!',18)
    if t>=2.25:txt(x+36,y+553,'Message',16,muted)
    dot(x+274,y+563,21,green);txt(x+267,y+551,'›',20,'white',True)
    box(x+109,y+595,112,5,ink,3)
    if t<3:
        xx=round(833+500*ease(1.2,2.6))
        txt(xx,248,'One order.',45,ink,True);txt(xx,300,'One question.',45,green,True)
        txt(xx,380,'Follow it through WhatsApp.',22)
    a=round(1320-873*ease(2.0,4.1)+8*math.sin(t*.62));b=round(96+9*math.sin(t*.73))
    shadow(a,b,775,519);box(a,b,775,519,'white',24)
    im.paste(logo,(a+21,b+13),logo);txt(a+77,b+20,'Nexadly',26,ink,True)
    txt(a+560,b+28,'SAMPLE WORKSPACE',14,muted,True)
    box(a+14,b+72,205,429,'#eff5f4',16)
    txt(a+32,b+92,'Inbox',25,ink,True)
    for i,(person,msg) in enumerate([('Mira','Order #2048'),('Aarav','Size guide'),('Rhea','Store hours'),('Dev','Returns')]):
        yy=b+146+82*i
        if i==0:box(a+24,yy-6,185,72,'white',12)
        dot(a+52,yy+25,19,['#baeecb','#ffcf9f','#c8cef4','#e3eab9'][i]);txt(a+45,yy+15,person[0],17,ink,True)
        txt(a+82,yy+4,person,18,ink,True);txt(a+82,yy+30,msg,15,muted)
    txt(a+248,b+87,'Mira',23,ink,True)
    box(a+531,b+82,215,42,green if 7.7<t<14 else '#edf6ef')
    txt(a+550,b+92,'View order  #2048',18,'white' if 7.7<t<14 else green,True)
    if appear(4,a+246,b+151,255,52,'#eff4f1'):txt(a+264,b+167,q,19)
    if appear(4.8,a+343,b+220,402,66,pale):
        txt(a+366,b+230,'Order assistant',13,green,True);txt(a+366,b+251,'I’ll check order #2048. One moment, please.',17)
    if t>5.8:
        box(a+295,b+304,397,33,'#eff4f1')
        txt(a+319,b+311,'Order enquiry   /   Assigned to customer care',16,muted)
    box(a+240,b+432,505,59,'#f4f7f4')
    if t<16.55:typein(a+254,b+451,'Yes! It left this morning. Delivery is due Friday.',14.25,2.15,17)
    elif appear(16.55,a+309,b+355,435,57,green):txt(a+322,b+373,'Yes! It left this morning. Delivery is due Friday.',19,'white')
    dot(a+715,b+462,21,green);txt(a+708,b+448,'›',23,'white',True)
    if panel>0:
        px=a+round(790-440*panel);py=b+134
        shadow(px,py,404,351);box(px,py,404,351,ink,20);parcel(px+31,py+30,1.2)
        txt(px+107,py+32,'Order #2048',26,'white',True);txt(px+108,py+70,'Canvas tote  /  Olive',18,lime)
        d.line((px+54,py+130,px+54,py+295),fill='#587868',width=3)
        d.line((px+54,py+130,px+54,py+130+int(165*ease(8.3,11.7))),fill=lime,width=4)
        for i,step in enumerate(['Order confirmed','Dispatched today','Expected Friday']):
            yy=py+130+i*82
            dot(px+54,yy,10,lime if t>8.3+1.6*i else '#587868');txt(px+86,yy-14,step,23,'white',True)
    moves=[(0,625,479),(5.9,625,479),(7.6,660,110),(10,635,324),(12.8,637,415),(14.2,358,468),(15.8,396,471),(16.5,711,462),(18.1,762,503)]
    for (s,x0,y0),(e,x1,y1) in zip(moves,moves[1:]):
        if s<=t<e:
            u=ease(s,e);xx=a+x0+(x1-x0)*u;yy=b+y0+(y1-y0)*u
            for start in (7.6,16.5):
                if start<t<start+.45:dot(xx,yy,round(38*ease(start,start+.45)),(50,207,131,92))
            d.polygon([(xx,yy),(xx+8,yy+34),(xx+14,yy+23),(xx+26,yy+37),(xx+32,yy+31),(xx+21,yy+18),(xx+34,yy+16)],fill='#14272c',outline='white')
    if t>20:
        end=round(740-740*ease(20,21.25))
        box(0,end,1280,720,ink,0)
        im.paste(logo,(110,end+140),logo);txt(173,end+142,'Nexadly',34,'white',True)
        txt(110,end+241,'From order to answer.',76,'white',True)
        txt(110,end+335,'One shared inbox.',76,lime,True)
        typein(114,end+504,'whatsapp.nexadly.com',21,1.55,29,'white')
    zoom=1+.19*ease(6.2,9.4)-.19*ease(11.25,15.1)
    return im.resize((1280,720),Image.Resampling.BICUBIC,box=(1240*(1-1/zoom),362*(1-1/zoom),1240+40/zoom,362+358/zoom))
# Original plucked chord sequence, bass and soft ticks.
with tempfile.TemporaryDirectory() as tmp:
    wav=Path(tmp)/'sound.wav';sr=44100;mix=np.zeros(sr*seconds)
    for i in range(96):
        root=[50,45,47,43][(i//8)%4];pitch=root+[0,12,19,26,12,19,24,19][i%8]
        f=440*2**((pitch-69)/12);j=i*sr//4;u=np.arange(min(sr*2,len(mix)-j))/sr
        mix[j:j+len(u)]+=(np.sin(6.283*f*u)+.21*np.sin(12.566*f*u))*np.exp(-u*4)*(1-np.exp(-u*90))*(.32 if i%4==0 else .11)
        if i%2==0:mix[j:j+len(u)]+=.28*np.sin(6.283*(54*u+3*(1-np.exp(-u*42))))*np.exp(-u*18)
    mix[-sr:]*=np.linspace(1,0,sr)
    with wave.open(str(wav),'wb') as w:
        w.setparams((1,2,sr,0,'NONE','NONE'));w.writeframes((np.clip(mix,-1,1)*30000).astype('<i2').tobytes())
    proc=subprocess.Popen([ff.get_ffmpeg_exe(),'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1280x720','-r',str(fps),'-i','-','-i',str(wav),'-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart','-c:a','aac',str(out/'nexadly-saas-tour.mp4')],stdin=subprocess.PIPE)
    for i in range(seconds*fps):
        img=draw(i)
        if i==18*fps:img.save(out/'nexadly-saas-tour-poster.jpg',quality=94)
        proc.stdin.write(img.tobytes())
    proc.stdin.close()
    if proc.wait():raise RuntimeError('Video encoding failed')
