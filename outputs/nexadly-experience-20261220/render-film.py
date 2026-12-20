"""Original offline 3D card motion study. No reference-site artwork, footage or music."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np, math, pathlib, subprocess, wave
import imageio_ffmpeg
OUT=pathlib.Path('apps/web/public/demos');OUT.mkdir(parents=True,exist_ok=True)
FONT='/System/Library/Fonts/Supplemental/Arial.ttf'
BOLD='/System/Library/Fonts/Supplemental/Arial Bold.ttf'
def font(n,b=False):return ImageFont.truetype(BOLD if b else FONT,n)
SCENES=[
 ('NEXADLY','Good tools.\nClearer next steps.','A connected product family',['Conversations','Commerce','Operations'],'Product motion study'),
 ('NEXA FLOW','Every conversation.\nMore context.','One shared team inbox',['Customer message','Context and assignment','Human reply'],'Illustrative workflow'),
 ('COMMERCE','From a question\nto the right order.','Shopify + WooCommerce',['Connect your store','Match the customer','Review the order update'],'Connected setup required'),
 ('SALONS & SPAS','Make space\nfor your customers.','ChairManage + customer conversations',['Appointment enquiry','Service and stylist','Team confirmation'],'Integration concept preview'),
 ('RESTAURANTS & CAFES','Keep service\nmoving together.','Enquiries, orders and team handoffs',['Menu question','Reservation request','Team follow-through'],'Integration concept preview'),
 ('THE NEXADLY FAMILY','Focused products.\nOne bigger picture.','Tools for your next stage',['Nexa Flow · CallVani','Adgrowly · ChairManage','SwiftUPI'],'Each product has its own workspace'),
 ('YOUR NEXT STEP','Build what\ncomes next.','nexadly.com',['Explore the products','Choose your workflow','Talk to the team'],'Nexadly Technologies Private Limited'),
]
DURATION=28;FPS=24

def card(scene):
 im=Image.new('RGBA',(800,480),'#ffffff');d=ImageDraw.Draw(im)
 d.rounded_rectangle((1,1,798,478),24,fill='#ffffff',outline='#dbe5da',width=2)
 d.rounded_rectangle((28,24,65,61),10,fill='#254c35');d.text((39,31),'N',font=font(22,True),fill='#d8edbf')
 d.text((80,34),'Nexa Flow by Nexadly',font=font(18,True),fill='#183426');d.text((622,36),'DEMO',font=font(12,True),fill='#71816f')
 d.line((0,83,800,83),fill='#e6ebe3',width=2)
 d.rounded_rectangle((26,108,252,444),16,fill='#f4f7f0')
 for i,label in enumerate(scene[3]):
  y=133+i*92;d.ellipse((43,y,68,y+25),fill='#e0ebd5');d.text((51,y+4),str(i+1),font=font(13,True),fill='#345a3d')
  words=label.split();lines=[];line=''
  for word in words:
   if len(line+' '+word)>20:lines.append(line);line=word
   else:line=(line+' '+word).strip()
  lines.append(line)
  for j,l in enumerate(lines):d.text((80,y+j*20),l,font=font(14,True),fill='#425a44')
 d.text((285,116),'THE CUSTOMER JOURNEY',font=font(12,True),fill='#7d9278')
 d.text((285,151),scene[2],font=font(21,True),fill='#1c3727')
 d.rounded_rectangle((285,205,645,258),13,fill='#f0f3ee');d.text((303,223),'Hi, could you help me with this?',font=font(16),fill='#4b5b4c')
 d.rounded_rectangle((338,283,757,363),15,fill='#e6f1dc');d.text((358,300),'Your team has the context.',font=font(17,True),fill='#2f5c35');d.text((358,328),'Choose the next useful action.',font=font(15),fill='#527149')
 d.ellipse((288,405,302,419),fill='#628e54');d.text((314,403),scene[4],font=font(13),fill='#677b5e')
 return im
CARDS=[card(s) for s in SCENES]
def coefficients(src,dst):
 A=[];b=[]
 for (x,y),(u,v) in zip(dst,src):
  A.extend([[x,y,1,0,0,0,-u*x,-u*y],[0,0,0,x,y,1,-v*x,-v*y]]);b.extend([u,v])
 return np.linalg.solve(np.array(A),np.array(b))
def render(t,W,H):
 idx=min(6,int(t/4));local=t-idx*4;scene=SCENES[idx];vert=H>W
 bg=np.zeros((H,W,3),dtype=np.uint8)
 yy=np.linspace(0,1,H)[:,None];a=np.array([239,245,232]);b=np.array([215,230,207]);bg[:]=((a[None,:]*(1-yy)+b[None,:]*yy)[:,None,:]).astype('uint8')
 im=Image.fromarray(bg).convert('RGBA');d=ImageDraw.Draw(im)
 margin=60 if vert else 78;top=100 if vert else 64
 d.text((margin,top),scene[0],font=font(17,True),fill='#4d6f43')
 title_size=55 if vert else 54
 y=top+52
 for line in scene[1].split('\n'):d.text((margin,y),line,font=font(title_size,True),fill='#183426');y+=66
 d.text((margin,y+14),scene[2],font=font(21),fill='#63765d')
 # A textured plane with actual 3D rotations and perspective projection.
 scale=.76 if vert else .78; cx=W/2 if vert else W*.66;cy=H*.61 if vert else H*.61
 ax=math.radians(8+math.sin(t*.5)*2);ay=math.radians(-13+math.sin(local*.9)*5)
 pts=[]
 for x,y0 in [(-400,-240),(400,-240),(400,240),(-400,240)]:
  x*=scale;y0*=scale;xx=x*math.cos(ay);z=-x*math.sin(ay);yy0=y0*math.cos(ax)-z*math.sin(ax);zz=y0*math.sin(ax)+z*math.cos(ax)
  perspective=1100/(1100+zz);pts.append((cx+xx*perspective,cy+yy0*perspective+math.sin(t*.9)*5))
 shadow=Image.new('RGBA',(W,H));sd=ImageDraw.Draw(shadow);sd.polygon([(x+9,y+24) for x,y in pts],fill=(30,65,37,50));shadow=shadow.filter(ImageFilter.GaussianBlur(18));im.alpha_composite(shadow)
 coeff=coefficients([(0,0),(800,0),(800,480),(0,480)],pts)
 warped=CARDS[idx].transform((W,H),Image.Transform.PERSPECTIVE,coeff,Image.Resampling.BICUBIC);im.alpha_composite(warped)
 d=ImageDraw.Draw(im);footerY=H-90 if vert else H-57
 d.text((margin,footerY),'NEXADLY  /  Made for the way you work.',font=font(15,True),fill='#3a5c3d')
 d.text((margin,footerY+26),'Illustrative scenes · No live actions',font=font(12),fill='#73846a')
 progress=t/DURATION;d.rounded_rectangle((margin,H-20,W-margin,H-16),2,fill='#c5d6bb');d.rounded_rectangle((margin,H-20,margin+(W-2*margin)*progress,H-16),2,fill='#3d6d40')
 # Short editorial fades between acts.
 fade=min(1,local/.35,(4-local)/.35)
 if fade<1:im=Image.blend(Image.new('RGBA',(W,H),'#e8f0e0'),im,max(0,fade))
 return im.convert('RGB')
ff=imageio_ffmpeg.get_ffmpeg_exe()
# A short original instrumental bed: soft chord tones and a restrained pulse.
sr=44100;t=np.arange(DURATION*sr)/sr;audio=np.zeros_like(t)
chords=[[130.81,164.81,196],[146.83,174.61,220],[110,130.81,164.81],[98,123.47,146.83]]
for block in range(7):
 start=block*4;mask=(t>=start)&(t<start+4);q=t[mask]-start;env=np.minimum(1,q/.3)*np.minimum(1,(4-q)/.8)
 audio[mask]=sum(np.sin(2*np.pi*f*q)*.028+np.sin(2*np.pi*f*2*q)*.006 for f in chords[block%4])*env
beat=t%(.5);audio+=np.sin(2*np.pi*(58-20*beat)*beat)*np.exp(-beat*28)*.04
audio*=np.minimum(1,t/1.5)*np.minimum(1,(DURATION-t)/1.5)
wav=OUT/'original-score.wav'
with wave.open(str(wav),'wb') as w:w.setnchannels(1);w.setsampwidth(2);w.setframerate(sr);w.writeframes((np.clip(audio,-1,1)*32767).astype('<i2').tobytes())
for W,H,name in [(1280,720,'nexadly-product-film'),(720,1280,'nexadly-product-film-vertical')]:
 tmp=OUT/(name+'-silent.mp4');writer=imageio_ffmpeg.write_frames(str(tmp),(W,H),fps=FPS,codec='libx264',quality=8,pix_fmt_out='yuv420p',macro_block_size=1,ffmpeg_log_level='error');writer.send(None)
 for frame in range(DURATION*FPS):writer.send(np.asarray(render(frame/FPS,W,H)))
 writer.close();final=OUT/(name+'.mp4');subprocess.run([ff,'-y','-loglevel','error','-i',str(tmp),'-i',str(wav),'-c:v','copy','-c:a','aac','-b:a','128k','-shortest','-movflags','+faststart',str(final)],check=True);tmp.unlink();print(final,flush=True)
render(5.2,1280,720).save(OUT/'nexadly-product-film-poster.jpg',quality=92)
