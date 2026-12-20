"""Render animated sample workflows locally with Pillow and imageio-ffmpeg."""
from pathlib import Path
from PIL import Image, ImageFont, ImageDraw
from functools import lru_cache
import imageio_ffmpeg as ff,subprocess,math,sys,concurrent.futures
base=Path(__file__).resolve().parents[1]
products={'callvani','nexa-flow','adgrowly','swiftupi','chair-manage','lipi-now'}
concepts=set('claude-mcp ads-planner google-ads review-requests lead-sources ai-apps social meta-ads comment-to-dm'.split())
@lru_cache(None)
def font(n,b):
 p=Path('/System/Library/Fonts/Supplemental/Arial'+(' Bold' if b else '')+'.ttf')
 return ImageFont.truetype(str(p) if p.exists() else ('DejaVuSans-Bold.ttf' if b else 'DejaVuSans.ttf'),n)
def ease(x):
 x=max(0,min(1,x));return x*x*(3-2*x)
def make(line):
 slug,title,kind,*parts=line.split('|')
 rows=list(zip(parts[::2],parts[1::2]))
 out=Path(sys.argv[1]) if slug in products else base/'apps/web/public/demos/tours'
 out.mkdir(exist_ok=True,parents=True)
 ink='#13302c';soft='#e9f5ef';accent,light={'calendar':('#6737a1','#ede6ff'),'call':('#233d88','#e3ecff'),'chart':('#a44210','#ffeed4'),'form':('#3049ad','#e2eaff'),'list':('#145e70','#dcf7fc')}.get(kind,('#006c50','#d4f6df'))
 fps=24;duration=16
 proc=subprocess.Popen([ff.get_ffmpeg_exe(),'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1152x648','-r',str(fps),'-i','-','-an','-c:v','libx264','-threads','2','-crf','18','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',str(out/(slug+'.mp4'))],stdin=subprocess.PIPE)
 for frame in range(fps*duration):
  t=frame/fps;i=min(3,int(t/4));phase=t-i*4
  im=Image.new('RGB',(1152,648),'#f7f9f6');d=ImageDraw.Draw(im)
  def box(x,y,w,h,c='white',r=15,line=None):d.rounded_rectangle((x,y,x+w,y+h),r,fill=c,outline=line,width=2)
  def text(x,y,s,n=20,c=ink,b=False,w=500,anchor='lm'):
   while n>11 and font(n,b).getlength(s)>w:n-=1
   d.text((x,y),s,font=font(n,b),fill=c,anchor=anchor)
  def dot(x,y,r,c):d.ellipse((x-r,y-r,x+r,y+r),fill=c)
  def tick(x,y,c):d.line([(x-6,y),(x-2,y+4),(x+6,y-5)],fill=c,width=3)
  def line(x,y,X,Y,c,w=3):d.line((x,y,X,Y),fill=c,width=w)
  for x in range(530,1152,24):
   for y in range(4,648,24):dot(x,y,1,'#d0ded6')
  text(47,54,'Nexadly',30,ink,True);text(185,55,'/   PRODUCT GUIDES',15,accent,True)
  text(46,134,title,43,ink,True,438)
  text(47,183,'CONCEPT PREVIEW' if slug in concepts else 'ILLUSTRATIVE WALKTHROUGH',15,accent,True)
  for j,(label,value) in enumerate(rows):
   y=245+78*j
   if j==i:box(34,y-30,430,62,light,16)
   dot(72,y,17,accent if j<=i else '#dfe5e2')
   if j<i or (j==i and phase>3.25):tick(72,y,'white')
   else:text(72,y,str(j+1),17,'white' if j<=i else ink,True,35,'mm')
   text(107,y,label,22,ink if j<=i else '#62716e',j==i,340)
  for j in range(4):
   x=48+105*j;box(x,574,96,6,'#dee5df',3)
   if t>j*4:box(x,574,max(4,96*min(1,t/4-j)),6,accent,3)
  x=514; y=46+int(2*math.cos(t*1.4)+45*(1-ease(t/.65)))
  box(x+4,y+12,581,542,'#dfe9e4',29);box(x,y,581,542,'white',29,'#d7e3de')
  for k in range(3):dot(x+32+k*18,y+30,5,['#f89a7e','#f0cc71','#6ec598'][k])
  text(x+120,y+31,title,18,ink,True,302)
  box(x+446,y+15,111,31,light);text(x+502,y+30,'Preview' if slug in concepts else 'Sample',15,accent,True,102,'mm')
  line(x+2,y+60,x+579,y+60,'#e5ebe9',2)
  if kind=='call':
   for k in range(45):
    h=6+(12+21*math.sin(k/8+t*2)**2)*abs(math.sin(2*k+6*t))
    box(x+70+k*10,y+126-h,5,2*h,accent if k<8+37*t/16 else '#abbee6',2)
  elif kind=='calendar':
   for k,s in enumerate(['M','T','W','T','F','S','S']):
    a=x+65+75*k;on=k==4 and t>8
    box(a-29,y+90,58,79,accent if on else light)
    for pos,v in [(111,s),(143,str(12+k))]:text(a,y+pos,v,19,'white' if on else ink,True,42,'mm')
  elif kind=='chart':
   for k,h in enumerate([44,64,25,76,60,87,40,72,98,61,80,45]):
    h=h*ease(t*1.4-k*.08)*(.8+.2*math.sin(t+k)**2)
    box(x+44+k*42,y+179-h,29,h+1,accent if k%4==i else light,6)
  elif kind=='flow':
   for k in range(4):
    a=x+83+137*k
    if k<3:
     line(a,y+129,a+137,y+129,'#dceae2',5);line(a,y+129,a+137*ease((t-4*k-2.6)/1.4),y+129,accent,5)
    box(a-31,y+98,62,62,accent if k<=i else light,17)
    text(a,y+128,['IN','IF','GO','OK'][k],18,'white' if k<=i else ink,True,51,'mm')
  elif kind=='chat':
   dot(x+74,y+126,33,light);text(x+74,y+126,'AS',21,accent,True,52,'mm')
   text(x+125,y+114,'Asha Sharma',22,ink,True);text(x+125,y+144,'Sample conversation',16,accent)
   for k in range(3):dot(x+465+16*k,y+126-5*math.sin(t*5-k),5,accent)
  else:
   box(x+36,y+91,507,71,light,15);text(x+56,y+126,rows[i][0],22,accent,True,368)
   box(x+448,y+111,70,31,accent);text(x+482,y+127,'0%d / 04'%(i+1),14,'white',True,62,'mm')
  cx=x+512;cy=y+228+76*i
  for j,(label,v) in enumerate(rows):
   a=t-j*4
   if a<0:continue
   yy=y+198+j*76+round(19*(1-ease(a/.48)));xx=x+36+(55 if kind=='chat' and j%2 else 0)
   box(xx,yy,453 if kind=='chat' else 509,65,light if j==i else '#f5f8f6',15,accent if j==i and a>1.45 else None)
   text(xx+17,yy+17,label.upper(),12,accent,True,348)
   text(xx+17,yy+42,v[:int(len(v)*ease((a-.25)/1.5))]+('|' if .26<a<1.75 else ''),21,ink,True,384)
   if a>2.5:dot(xx+(420 if kind=='chat' else 475),yy+33,13,accent);tick(xx+(420 if kind=='chat' else 475),yy+33,'white')
  u=ease(phase/1.2);cx-=int(33*math.sin(u*math.pi));cy-=int(76*(1-u));cy+=int(7*math.sin(t*1.4))
  if 1.3<phase<2.3:
   r=4+int((phase-1.3)*25);d.ellipse((cx-r,cy-r,cx+r,cy+r),outline=accent,width=2)
  d.polygon([(cx,cy),(cx+6,29+cy),(cx+13,21+cy),(cx+23,36+cy),(cx+29,32+cy),(cx+18,17+cy),(cx+30,14+cy)],fill=ink,outline='white')
  if frame==int(10.7*fps):im.save(out/(slug+'.jpg'),quality=91,optimize=True)
  proc.stdin.write(im.tobytes())
 proc.stdin.close();assert proc.wait()==0;print(slug,flush=True)
if __name__=='__main__':
 with concurrent.futures.ProcessPoolExecutor(3) as pool:list(pool.map(make,(base/'scripts/storyboards.txt').read_text().splitlines()))
