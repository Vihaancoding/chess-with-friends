import numpy as np, wave
sr=44100;D=22.0;n=int(sr*D);beat=.5
L=np.zeros(n);R=np.zeros(n);rng=np.random.default_rng(7)
def add(sig,t,g=1.0,pan=0.0):
    i=int(t*sr);
    if i>=n:return
    j=min(n,i+len(sig));L[i:j]+=sig[:j-i]*g*(1-pan);R[i:j]+=sig[:j-i]*g*(1+pan)
def X(d):return np.arange(int(d*sr))/sr
def nf(m):return 440*2**((m-69)/12)
def tone(f,d,a=.004,decay=.3,h=(1,.3,.12)):
    x=X(d);s=sum(w*np.sin(2*np.pi*f*(k+1)*x) for k,w in enumerate(h));return s*np.minimum(x/a,1)*np.exp(-x/decay)
def kick(g=1):
    x=X(.3);f=45+120*np.exp(-x*22);return np.sin(2*np.pi*np.cumsum(f)/sr)*np.exp(-x*10)*g
def thud(g=1,d=.5):
    x=X(d);f=38+90*np.exp(-x*14);return (np.sin(2*np.pi*np.cumsum(f)/sr)*np.exp(-x*6)+.25*rng.standard_normal(len(x))*np.exp(-x*40))*g
def smooth(a,w):
    k=np.ones(w)/w;return np.convolve(a,k,'same')
def snare():
    x=X(.18);nz=rng.standard_normal(len(x));nz=nz-smooth(nz,6);return (nz*np.exp(-x*28)*.8+np.sin(2*np.pi*190*x)*np.exp(-x*30)*.5)
def hat():
    x=X(.05);nz=np.diff(rng.standard_normal(len(x)+1));return nz*np.exp(-x*90)
def whoosh(d,peak=.75):
    x=X(d);nz=rng.standard_normal(len(x));lp=smooth(nz,60);hp=lp-smooth(lp,400)
    env=np.sin(np.pi*np.minimum(x/d,1)**1.6*peak+ (np.pi*(1-peak)))**2 if False else np.minimum(x/(d*peak),1)**2*np.minimum((d-x)/(d*(1-peak)+1e-9),1)
    return hp/np.abs(hp).max()*env
def boom(d=1.2):
    x=X(d);f=32+70*np.exp(-x*8);return (np.sin(2*np.pi*np.cumsum(f)/sr)*np.exp(-x*2.2)+.4*rng.standard_normal(len(x))*np.exp(-x*9))
# music bed from 2.5s
chords=[[57,60,64],[53,57,60],[48,52,55],[55,59,62]];bass=[33,29,36,31]
for b in range(int(D/beat)):
    t=b*beat
    if t<2.5:continue
    add(kick(.5),t);add(hat(),t+beat/2,.09,.25)
    bar=int((t-2.5)//2)%4
    add(tone(nf(bass[bar]+12),.4,.01,.3,(1,.3)),t,.2)
    if int(round((t-2.5)/beat))%2==1:add(snare(),t,.28,.05)
    ch=chords[bar]
    for k in range(2):add(tone(nf(ch[(b*2+k)%3]+12),.3,.004,.22),t+k*beat/2,.05,-.3 if k else .3)
for bar in range(10):
    for m in chords[bar%4]:
        x=X(2.0);add(np.sin(2*np.pi*nf(m)*x)*np.minimum(x/.4,1)*np.minimum((2-x)/.4,1),2.5+bar*2,.03)
# hook: thuds on the three slams, drone
x=X(2.5);add(np.sin(2*np.pi*nf(33)*x)*np.minimum(x/1.0,1)*.5,0,.18)
add(thud(.9),0,.5);add(thud(.9),.5,.5);add(boom(1.5),1.0,.75)
add(whoosh(.5,.9),2.0,.35)
# plies: rising A-minor pentatonic ticks
scale=[57,60,62,64,67,69,72,74,76,79,81,84,86,88]
for i in range(14):
    t=2.5+.25*i;add(tone(nf(scale[i]),.22,.002,.14,(1,.25)),t,.10+.004*i,-.4+.06*i)
    add(smooth(rng.standard_normal(int(.02*sr)),3)*np.exp(-X(.02)*120),t,.08)
# mate
add(boom(2.0),5.75,.95);add(tone(nf(45),1.5,.01,.8,(1,.5,.3)),5.75,.25)
for m in [57,60,64,69]:add(tone(nf(m+12),1.2,.01,.5),5.75,.08)
add(whoosh(.5,.8),6.5,.3);add(tone(nf(93),.8,.003,.4,(1,.2)),7.0,.07)
# cut hits
add(whoosh(.5,.9),7.5,.35)
for t,g in [(8.0,.7),(9.5,.45),(10.5,.7),(11.0,.95),(12.0,1.0),(15.0,.6),(16.0,.6),(17.0,.6),(18.0,.9)]:
    add(thud(g,.6),t,.7);add(tone(nf(81 if t!=12 else 69),.6,.004,.35),t,.06*g)
add(whoosh(.5,.9),11.5,.3);add(whoosh(.5,.9),14.5,.3)
# damage stinger 12.0: detuned saw swell down
x=X(1.5);saw=sum(np.sin(2*np.pi*nf(m)*x+0)*1 for m in [45,45.15,57]);add(saw*np.exp(-x*2)*.06,12.0)
add(thud(.9,.6),20.0,.7);add(tone(nf(81),.8,.004,.5),20.0,.08);add(tone(nf(88),.8,.004,.5),20.5,.06)
# outro chord
for m in [57,60,64,69,72]:add(tone(nf(m),2.0,.01,1.2),18.0,.07)
fo=np.clip((D-np.arange(n)/sr)/1.0,0,1);L*=fo;R*=fo
m=max(abs(L).max(),abs(R).max());L/=m;R/=m
st=np.stack([L,R],1)*.85;st=np.tanh(st*1.3)/np.tanh(1.3)
w=wave.open('audio2.wav','wb');w.setnchannels(2);w.setsampwidth(2);w.setframerate(sr);w.writeframes((st*32767).astype(np.int16).tobytes());w.close()
