"""Original Nexa Flow SaaS walkthrough using illustrative records, not live account footage."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np, math, pathlib, subprocess
import imageio_ffmpeg
OUT=pathlib.Path('apps/web/public/demos'); OUT.mkdir(parents=True,exist_ok=True)
F='/System/Library/Fonts/Supplemental/Arial.ttf'; B='/System/Library/Fonts/Supplemental/Arial Bold.ttf'
def font(n,b=False):return ImageFont.truetype(B if b else F,n)
def text(d,xy,s,n=16,c='#3c5c49',b=False):d.text(xy,s,font=font(n,b),fill=c)
def rect(d,box,c='#ffffff',r=12,outline=None):d.rounded_rectangle(box,r,fill=c,outline=outline)
def label(d,x,y,s,fill='#e5f8e9',color='#19734a'):rect(d,(x,y,x+len(s)*7+25,y+28),fill,10);text(d,(x+10,y+6),s,12,color,True)
SCENES=[('THE NEXA FLOW WORKSPACE','Better conversations.\nMore possibilities.','A useful next step starts with context.','inbox'),('ONE SHARED INBOX','A customer asks.\nYour team connects.','Assign, review and reply in one place.','inbox'),('CONTACTS & CONSENT','Know the audience.\nKeep the context.','Organise details before reaching out.','contacts'),('TEMPLATES','A message worth\nopening.','Preview the words and variables first.','template'),('NO-CODE AUTOMATION','Build the journey.\nKeep people close.','Connect replies, branches and a handoff.','flow'),('CAMPAIGN REVIEW','The right message.\nA deliberate send.','Audience, template, timing, then review.','campaign'),('COMMERCE & REPORTS','An order enquiry.\nA clearer answer.','Review store context and provider outcomes.','commerce'),('MADE FOR YOUR TEAM','See what comes next.\nWith Nexa Flow.','Explore the guided tour. Start your workspace.','report')]
def screen(kind):
 im=Image.new('RGBA',(960,590),'white');d=ImageDraw.Draw(im)
 rect(d,(0,0,959,589),'#ffffff',20, '#d8e9dd');rect(d,(0,0,959,55),'#f8fcf8',15)
 rect(d,(18,12,49,43),'#0d7b49',8);text(d,(27,17),'N',19,'white',True);text(d,(62,20),'Nexa Flow',17,'#143d26',True);text(d,(710,23),'SAMPLE WORKSPACE',11,'#72917c',True)
 rect(d,(0,56,145,589),'#153f2d',0)
 for i,s in enumerate(['Overview','Inbox','Contacts','Templates','Chatbots','Campaigns','Commerce','Reports']):
  y=82+i*46
  if s.lower().startswith({'flow':'chatbots','template':'templates','campaign':'campaigns','report':'reports','contacts':'contacts','commerce':'commerce'}.get(kind,'inbox')):rect(d,(10,y-5,136,y+28),'#315f47',8)
  text(d,(24,y),s,14,'#d9eee0',i==1)
 x=174
 title={'inbox':'Team inbox','contacts':'Contacts and segments','template':'Template composer','flow':'Customer enquiry flow','campaign':'Review campaign','commerce':'Order context','report':'Delivery report'}[kind]
 text(d,(x,79),title,25,'#163f26',True);label(d,749,78,'Preview')
 if kind=='inbox':
  rect(d,(x,130,408,552),'#f4f8f3',12)
  for i,(name,msg) in enumerate([('Sample customer','Can you help with my order?'),('Appointment enquiry','Is Saturday available?'),('Product question','Which size should I choose?'),('Website visitor','I would like to know more.')]):
   y=149+i*90;rect(d,(x+10,y,397,y+77),'#e2f4e2' if i==0 else 'white',10);text(d,(x+22,y+13),name,13,'#2c5034',True);text(d,(x+22,y+39),msg,10,'#6b826e')
  text(d,(438,141),'Order enquiry',17,'#1f4b2d',True);text(d,(438,171),'Assigned to support',12,'#6c856e')
  rect(d,(437,215,816,270),'#f0f4ef',12);text(d,(455,233),'Hi! Could you help me with an order?',15)
  rect(d,(491,299,918,387),'#e0f5df',12);text(d,(511,317),'Of course. Let me check the order',15);text(d,(511,343),'details linked to your account.',15)
  label(d,440,425,'Context available to the team');rect(d,(438,495,917,542),'#f8faf7',10, '#dbe9dc');text(d,(453,511),'Write a reply...',13,'#849586')
 elif kind=='contacts':
  for i,s in enumerate(['All contacts','Recorded consent','Order enquiry']):label(d,x+i*190,130,s)
  text(d,(x,203),'NAME',12,'#75907a',True);text(d,(430,203),'INTEREST',12,'#75907a',True);text(d,(713,203),'CONSENT',12,'#75907a',True)
  for i,(name,interest) in enumerate([('Sample customer A','Order support'),('Sample customer B','Appointment'),('Sample customer C','Product update'),('Sample customer D','Service enquiry')]):
   y=240+i*70;d.line((x,y+50,923,y+50),fill='#e6eee5');text(d,(x,y),name,16,'#35573c',True);text(d,(430,y),interest,14);label(d,705,y-4,'Recorded opt-in')
 elif kind=='template':
  text(d,(x,140),'MESSAGE DETAILS',12,'#71927a',True)
  for i,(k,v) in enumerate([('Name','order_update'),('Category','Utility'),('Language','English'),('Header','Optional media')]):
   y=176+i*75;text(d,(x,y),k,12);rect(d,(x,y+24,488,y+58),'#f4f8f2',8);text(d,(x+12,y+34),v,13,'#42674b')
  rect(d,(535,136,919,520),'#eaf1e6',19);text(d,(557,160),'PHONE PREVIEW',12,'#64826d',True);rect(d,(556,216,898,365),'white',14);text(d,(578,240),'Hello {{1}},',17,'#244f31',True);text(d,(578,275),'your order {{2}} has an update.',15);text(d,(578,315),'View the latest details below.',15);rect(d,(557,380,898,422),'#fff',10);text(d,(673,394),'View order',14,'#17864b',True);label(d,557,463,'Draft - not submitted')
 elif kind=='flow':
  for i,(xx,yy,title,body) in enumerate([(x+5,150,'Start','Customer message'),(x+240,150,'Reply buttons','Order / Booking'),(x+485,150,'Team handoff','Assign support'),(x+240,370,'Order context','Review store details')]):
   rect(d,(xx,yy,xx+211,yy+115),'#f5faf3',15,'#cce2cd');rect(d,(xx+12,yy+12,xx+38,yy+38),'#187d49',8);text(d,(xx+20,yy+17),str(i+1),12,'white',True);text(d,(xx+13,yy+52),title,16,'#244f32',True);text(d,(xx+13,yy+81),body,12)
  for a,b in [((x+216,205),(x+240,205)),((x+451,205),(x+485,205)),((x+345,265),(x+345,370))]:d.line((*a,*b),fill='#71b487',width=3)
  label(d,x+5,505,'Inactive sample draft')
 elif kind=='campaign':
  for i,(head,body) in enumerate([('Audience','Contacts with recorded WhatsApp opt-in'),('Message','Approved template with reviewed variables'),('Schedule','Selected time and workspace settings'),('Final review','Check the audience and content before dispatch')]):
   y=139+i*94;rect(d,(x,y,923,y+78),'#f3f9f1',12,'#d8e8d5');rect(d,(x+16,y+20,x+48,y+52),'#16824b',10);text(d,(x+26,y+27),str(i+1),13,'white',True);text(d,(x+66,y+14),head,16,'#244e2d',True);text(d,(x+66,y+44),body,14)
  label(d,688,530,'Draft - no messages sent')
 elif kind=='commerce':
  label(d,x,135,'Shopify / WooCommerce');rect(d,(x,190,485,516),'#f4f8f1',14);text(d,(x+20,215),'SAMPLE ORDER',12,'#78917a',True);text(d,(x+20,251),'Order enquiry',21,'#234d2e',True)
  for i,s in enumerate(['Customer context','Store connection','Order and delivery details','Review before replying']):text(d,(x+20,315+i*39),s,14)
  rect(d,(520,190,922,390),'#e9f8e6',14);text(d,(544,218),'The conversation stays together.',19,'#234d2e',True);text(d,(544,263),'Check the customer and store match,',15);text(d,(544,294),'then share the relevant order update.',15);label(d,530,436,'Connected setup required')
 else:
  for i,s in enumerate(['Sent','Delivered','Read']):rect(d,(x+i*251,136,x+i*251+231,215),'#eef8ec',12);text(d,(x+18+i*251,153),s,14,'#41664a',True);text(d,(x+18+i*251,180),'Provider-reported',12,'#78917b')
  d.line((x+10,475,914,475),fill='#d7e7d5',width=2)
  for i,h in enumerate([92,135,110,180,150,210,173,225,190,240]):rect(d,(x+30+i*68,475-h,x+66+i*68,475),'#2b9e5c' if i%2 else '#91d49c',5)
  text(d,(x,520),'Illustrative chart - not customer performance data',12,'#6c866f')
 return im
CARDS=[screen(s[3]) for s in SCENES]
W,H,FPS,DURATION=1280,720,24,48
bg=Image.new('RGBA',(W,H),'#f3fbf2');bd=ImageDraw.Draw(bg);bd.ellipse((700,-200,1500,700),fill='#d8f3df');bg=bg.filter(ImageFilter.GaussianBlur(55))
def frame(t):
 idx=min(7,int(t/6));local=t-idx*6;s=SCENES[idx];im=bg.copy();d=ImageDraw.Draw(im)
 text(d,(60,55),'NEXA FLOW  /  BY NEXADLY',15,'#215536',True);text(d,(60,155),s[0],11,'#267a49',True)
 for j,line in enumerate(s[1].split('\n')):text(d,(60,202+j*48),line,33,'#163c25',True)
 # Deliberate short lines keep the editorial column distinct from the UI plane.
 words=s[2].split();line='';lines=[]
 for word in words:
  if len(line+' '+word)>32:lines.append(line);line=word
  else:line=(line+' '+word).strip()
 lines.append(line)
 for j,line in enumerate(lines):text(d,(60,325+j*25),line,16,'#5b7962')
 label(d,60,437,f'0{idx+1} / 08')
 # Gentle zoom/pan shows the actual sample interface without a generic title-only clip.
 scale=.79+.025*min(1,local/5);card=CARDS[idx].resize((int(960*scale),int(590*scale)),Image.Resampling.LANCZOS)
 x=463-int(10*math.sin(local*.5));y=142-int(6*math.sin(local*.7));shadow=Image.new('RGBA',(W,H));sd=ImageDraw.Draw(shadow);rect(sd,(x+8,y+18,x+card.width+8,y+card.height+18),(28,68,38,32),20);shadow=shadow.filter(ImageFilter.GaussianBlur(18));im.alpha_composite(shadow);im.alpha_composite(card,(x,y))
 d=ImageDraw.Draw(im);cx=x+int(card.width*.69);cy=y+int(card.height*(.32+.25*min(1,local/4)));pulse=(local%2)/2
 if local>1:d.ellipse((cx-8-pulse*12,cy-8-pulse*12,cx+8+pulse*12,cy+8+pulse*12),outline='#59ac75',width=2);d.polygon([(cx,cy),(cx+4,cy+23),(cx+11,cy+16),(cx+23,cy+14)],fill='#173725')
 text(d,(60,654),'Original product tour  |  Illustrative workspace  |  No live customer actions',12,'#5c7d64')
 for i in range(8):rect(d,(60+i*147,689,191+i*147,693),'#147c45' if i<=idx else '#c9e2cc',2)
 fade=min(1,local/.28,(6-local)/.28)
 if fade<1:im=Image.blend(bg,im,max(0,fade))
 return im.convert('RGB')
ff=imageio_ffmpeg.get_ffmpeg_exe();tmp=OUT/'nexadly-saas-tour-silent.mp4';writer=imageio_ffmpeg.write_frames(str(tmp),(W,H),fps=FPS,codec='libx264',quality=8,pix_fmt_out='yuv420p',macro_block_size=1,ffmpeg_log_level='error');writer.send(None)
frame(8).save(OUT/'nexadly-saas-tour-poster.jpg',quality=92)
for n in range(DURATION*FPS):
 writer.send(np.asarray(frame(n/FPS)))
 if n%(FPS*6)==0:print(f'Rendered chapter {n//(FPS*6)+1}/8',flush=True)
writer.close();subprocess.run([ff,'-y','-loglevel','error','-i',str(tmp),'-stream_loop','-1','-i','outputs/nexadly-experience-20261220/original-score.wav','-c:v','copy','-c:a','aac','-b:a','128k','-t',str(DURATION),'-af','afade=t=out:st=46:d=2','-movflags','+faststart',str(OUT/'nexadly-saas-tour.mp4')],check=True);tmp.unlink();print('Completed original 48-second SaaS tour',flush=True)
