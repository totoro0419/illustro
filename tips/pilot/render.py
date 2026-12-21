from PIL import Image,ImageDraw,ImageFont
from functools import lru_cache
import math,subprocess,sys,os
from concurrent.futures import ProcessPoolExecutor
ink='#242444';blue='#515bd9';w='white';aqua='#64ece3';bg='#f8f6f1'
@lru_cache(None)
def font(s):return ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',s)
@lru_cache(None)
def pic(n,width=0,box=None):
 m=Image.open('art/'+n+'.png').convert('RGBA')
 if box:m=m.crop(box)
 if width and m.width!=width:m=m.resize((width,round(width*m.height/m.width)),Image.Resampling.LANCZOS)
 return m
def img(m,x=0,y=0):
 if isinstance(m,str):m=pic(m)
 im.paste(m,(round(x),round(y)),m)
def txt(x,y,s,size=28,col=ink):d.text((x,y),s,font=font(size),fill=col,anchor='mm',language='ja')
def box(x,y,W,H,c,r=20):d.rounded_rectangle((x,y,x+W,y+H),r,c)
def pill(x,y,s,c=ink,col=w,size=26):
 W=font(size).getlength(s)+46;box(x-W/2,y-26,W,52,c,26);txt(x,y-2,s,size,col)
def q(t,start,dur):
 z=min(1,max(0,(t-start)/dur));return z*z*(3-2*z)
def finger(x,y,prog=0):
 m=Image.new('RGBA',(240,240));a=ImageDraw.Draw(m)
 a.ellipse((29,31,211,213),(255,255,255,84),(25,25,50,135),21);a.ellipse((34,34,206,206),outline=w,width=10)
 a.ellipse((103,103,137,137),w,ink,3)
 if prog:a.arc((12,12,228,228),-90,-90+360*prog,aqua,12)
 img(m.resize((72,72),Image.Resampling.LANCZOS),x-36,y-36)
def tap(t,s,x,y):
 if s<=t<s+.46:finger(x,y,q(t,s,.38))
def frame(i,t):
 global im,d
 im=Image.new('RGB',(960,600),w if i<6 else bg);d=ImageDraw.Draw(im)
 if i==2:
  img('poster');txt(780,64,'指描画 OFF',23,blue)
  u=t%3.6;second=t>=3.6;x,y=(315,352) if second else (269,135)
  if u<1.12:
   pill(780,271,'絵を長押し');txt(780,340,'顔' if second else '髪',30)
   if u>.36:finger(x,y,q(u,.39,.66))
  else:
   img(pic('pickFace' if second else 'pickHair',354,(0,18,339,320 if second else 366)),603,106)
   yy=348 if second else 395
   tap(u,2.03,820,yy)
   if u>2.42:pill(780,526,('顔' if second else '髪')+' を選択',blue)
 elif i==3:
  img('poster')
  j=q(t,.35,1.05);x=149+155*j;y=180-80*math.sin(j*1.48)
  if j:
   if j<1:
    mask=pic('white',600).crop((125,80,round(x+4),202));img(mask,125,80);finger(x,y)
   else:
    area=(175,77,943,845)
    cols=[pic(z,600,area) for z in ('stroke','blue','thin','style')]
    img(Image.blend(Image.blend(cols[0],cols[1],q(t,2.41,.27)),cols[3],q(t,3.53,.65)))
  if t<1.56:pill(780,280,'一筆描く')
  else:
   name='stroke' if t<2.47 else 'blue' if t<3.89 else 'thin'
   img(pic(name,320,(1110,61,1396,315)),620,10)
   img(pic(name,320,(1110,581,1396,795)),620,299)
   tap(t,2.12,835,133)
   if 3.23<t<4.27:finger(870-91*q(t,3.4,.65),379)
   tap(t,4.65,799,437);tap(t,5.75,792,496)
   if t>6.12:pill(780,555,'取り出した一筆',blue,size=23)
 elif i in (6,59):
  fill=i==6
  for n in range(3):
   X=320*n;u=t-.4-n*1.95
   if fill:
    box(X+7,66,306,463,w,28)
    img(pic('fill'+str(n) if u>[.52,1.19,1.47][n] else 'blank',302),X+9,141)
    if n==0:tap(u,.15,160,214)
    if n and .03<u<=[0,1.19,1.47][n]:
     j=q(u,.03,1.15 if n==1 else 1.43)
     pts=[(X+72+176*k/72,243) if n==1 else (X+160+139*math.sin(math.tau*k/72),292-139*math.cos(math.tau*k/72)) for k in range(round(72*j)+1)]
     d.line(pts,'#f7b535' if n==1 else '#ff4081',4);finger(*pts[-1])
    word=['タップ','横切り','囲い'][n]
   else:
    poster=pic('poster',490)
    m=pic('blend'+str(n),490);r=round(q(u,.32,1.06)*490)
    img(poster.crop((86,0,404,490)),X+1,0)
    if r:img(m.crop((86,0,404,r)),X+1,0)
    if 0<r<490:d.line((X+1,r,X+318,r),w,3)
    word=['乗算','加算（発光）','オーバーレイ'][n]
   pill(X+160,478 if fill else 546,word,blue if 0<u<1.95 or t>6.18 else ink)
 elif i==110:
  im.paste('#29244d',(0,0,960,600))
  if t<6.35:
   for n in range(2):
    x=240+480*n;u=q(t,1+n*1.39,.75)
    a=pic('icon',468);b=pic('fx'+str(n),468)
    img(a,x-234,48)
    if u: 
     box(x-234,48,468,round(468*u),'#29244d',0);img(b.crop((0,0,468,round(468*u))),x-234,48)
    txt(x,60,['ぼかし → 縁取り','縁取り → ぼかし'][n],30,w)
    if u==1:pill(x,533,['縁がくっきり','縁もぼける'][n],aqua,ink)
   d.line((480,45,480,555),'#5d5880',2)
  else:
   n=min(2,int((t-6.35)/1.55))
   img(pic(['weak','mask','fx1'][n],535),15,32)
   txt(725,201,'縁取り → ぼかし',27,w)
   pill(725,298,['ぼかしの強さ 30%','右半分だけぼかす','マスクを解除'][n],aqua,ink,24)
   txt(725,384,['','強さ 100%','全体に適用'][n],23,w)
   if n==1:d.line((282,54,282,545),w,2)
 else:
  v=84-24*q(t,1.23,1.25)-42*q(t,3.4,1.45)+42*q(t,5.72,1.18)
  l=math.floor(v/3)*3
  if t<7.65:img(Image.blend(pic('lens'+str(l)),pic('lens'+str(l+3)),(v-l)/3))
  else:img('triangle')
  y=round(6*v);x=round(265+287*q(v,18,42)-285*q(v,60,24))
  for dx in [-1,1]:
   for dy in [-1,1]:
    d.line([(x+dx*70,y+dy*25),(x+dx*70,y+dy*45),(x+dx*47,y+dy*45)],w,4)
  pill(787,53,('焦点  '+str(round(v))+'%') if t<6.55 else '絞り  '+('六角形' if t<7.65 else '三角形'))
 return im
lengths={2:7.2,3:7.5,6:7.4,59:7.4,110:11,123:9}
def write(i):
 path='TIP-%03d'%i
 N=round(lengths[i]*30)
 cmd='ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 960x600 -r 30 -i - -an -c:v libx264 -threads 2 -preset veryfast -crf 17 -pix_fmt yuv420p -movflags +faststart'.split()
 if i==123:cmd[cmd.index('17')]='21';cmd[cmd.index('veryfast')]='medium'
 p=subprocess.Popen(cmd+[path+'.mp4'],stdin=subprocess.PIPE)
 first=frame(i,0)
 for n in range(N):
  m=frame(i,n/30)
  if n>N-11:m=Image.blend(m,first,q(n,N-11,10))
  if n==N-30:m.save(path+'.webp',quality=91)
  p.stdin.write(m.tobytes())
 p.stdin.close();assert p.wait()==0
if __name__=='__main__':
 with ProcessPoolExecutor(3) as pool:list(pool.map(write,map(int,sys.argv[1:]) if sys.argv[1:] else lengths))
