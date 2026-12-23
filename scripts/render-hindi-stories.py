"""Render three original narrated WhatsApp walkthroughs on our existing reel artwork."""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import subprocess,tempfile,math,concurrent.futures
from functools import lru_cache
import imageio_ffmpeg as ff
dest=Path(__file__).resolve().parents[1]/'apps/web/public/demos/reels'
episodes=[
('order-lookup','tags-segments','Order tracking','ग्राहक पूछते हैं, मेरा ऑर्डर कहाँ है? चैट बॉट में ऑर्डर की जानकारी वाला विकल्प लगाइए। नंबर से सही ऑर्डर मिलने पर उसकी स्थिति दिखाइए। मिलान ना हो, तो बातचीत अपनी टीम को सौंप दीजिए।',['Where is my order?','Track my order','Order #1842  ·  Matched','Out for delivery','No match? Ask the team']),
('enquiry-form','pdf-qa','Booking forms','सैलून की बुकिंग के लिए बार बार वही सवाल? व्हाट्सऐप फॉर्म में सर्विस और पसंदीदा समय पूछिए। ग्राहक फॉर्म भरें, तो टीम जवाब देख कर खाली समय जाँचे। फिर बुकिंग पक्की करे।',['Can I book a haircut?','Open booking form','Service  ·  Haircut','Preferred time  ·  4 pm','Team checks the calendar']),
('support-route','whatsapp-calling-beta','Team handoff','ग्राहक को किसी इंसान से बात करनी है? चैट बॉट में टीम से बात करने का बटन दीजिए। बटन दबाते ही सही टीम को चैट सौंपिए। पूरी बातचीत पढ़कर एजेंट वहीं से जवाब दे सकते हैं।',['I need help with a return','Talk to the team','Route to support','Assigned to Riya','I can help with that.'])]
@lru_cache(None)
def font(sz):
 return ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',sz)
def episode(data):
 slug,poster,title,script,steps=data
 with tempfile.TemporaryDirectory() as td:
  voice=Path(td)/'hi.aiff'
  subprocess.run(['say','-v','Lekha','-r','164','-o',voice,script],check=True)
  import re
  duration=float(re.search(r'estimated duration: +([0-9.]+)',subprocess.check_output(['afinfo',voice],text=True)).group(1))+1
  fps=24;frames=round(duration*fps)
  art=Image.open(dest/(poster+'.jpg')).convert('RGB').resize((720,1280))
  base=art.copy()
  d=ImageDraw.Draw(base)
  d.rounded_rectangle((-10,495,730,1380),radius=46,fill='#f8f4e9')
  d.text((45,545),'NEXADLY   /   WHATSAPP',fill='#086849',font=font(24))
  d.text((42,593),title,fill='#123a2b',font=font(54))
  d.text((45,1200),'Sample chat    •    nexadly.com',fill='#416253',font=font(24))
  proc=subprocess.Popen([ff.get_ffmpeg_exe(),'-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','720x1280','-r','24','-i','-','-i',voice,'-af','apad','-t',str(duration),'-c:a','aac','-b:a','112k','-pix_fmt','yuv420p','-c:v','libx264','-threads','2','-crf','19','-movflags','+faststart',dest/(slug+'.mp4')],stdin=subprocess.PIPE)
  for n in range(frames):
   u=n/frames;img=base.copy();d=ImageDraw.Draw(img)
   for i,s in enumerate(steps):
    t=(u-i*.184)*duration
    if t<0: break
    y=692+98*i;right=i in (1,3,4);w=round(font(30).getlength(s))+56;x=672-w if right else 46
    if t<.44:
     for j in range(3):
      cy=y+36+5*math.sin(j*2+t*14)
      d.ellipse((x+j*25,cy,x+12+j*25,cy+12),fill='#1a7749')
     continue
    y+=round(22*(1-min(1,(t-.44)/.42))**3)
    d.rounded_rectangle((x,y,x+w,y+78),radius=23,fill=('#17543e' if i==1 else '#bceccc' if right else 'white'))
    d.text((x+28,y+21),s,font=font(30),fill='white' if i==1 else '#143b2c')
   d.rounded_rectangle((43,1252,44+round(u*630),1258),radius=3,fill='#1d8c64')
   if n==frames*2//3: img.save(dest/(slug+'.jpg'),quality=91)
   proc.stdin.write(img.tobytes())
  proc.stdin.close();assert proc.wait()==0
  print(slug,duration,flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(episode,episodes))
