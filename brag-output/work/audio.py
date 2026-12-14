import numpy as np, wave
sr=44100;D=22.0;n=int(sr*D);beat=0.5
L=np.zeros(n);R=np.zeros(n)
def add(sig,t,g=1.0,pan=0.0):
    i=int(t*sr);j=min(n,i+len(sig))
    if i>=n:return
    L[i:j]+=sig[:j-i]*g*(1-pan)/1;R[i:j]+=sig[:j-i]*g*(1+pan)/1
def env(l,a=.005,r=None):
    x=np.arange(l)/sr;r=r or l/sr
    return np.minimum(x/a,1)*np.exp(-x/(r*0.4))
def tone(f,d,wave_='sin',a=.005,r=None):
    l=int(d*sr);x=np.arange(l)/sr
    s=np.sin(2*np.pi*f*x)
    if wave_=='soft':s+=.25*np.sin(4*np.pi*f*x)+.1*np.sin(6*np.pi*f*x)
    return s*env(l,a,r)
def kick(): 
    l=int(.28*sr);x=np.arange(l)/sr;f=110*np.exp(-x*18)+45
    return np.sin(2*np.pi*np.cumsum(f)/sr)*np.exp(-x*11)
def hat():
    l=int(.05*sr);x=np.arange(l)/sr;rng=np.random.default_rng(3)
    s=np.diff(rng.standard_normal(l+1));return s*np.exp(-x*90)
def nf(m):return 440*2**((m-69)/12)
# A minor progression, 2 beats-bars: Am F C G (each 4 beats = 2s)
chords=[[57,60,64],[53,57,60],[48,52,55],[55,59,62]]
bass=[33,29,36,31]
for b in range(int(D/beat)):
    t=b*beat
    if t>=1.0:
        add(kick(),t,.55)           # kick on every beat from 1s
    add(hat(),t+beat/2,.10,.2)      # offbeat hat
    bar=int(t//2)%4
    add(tone(nf(bass[bar]+12),.45,'soft',.01,.45),t+ (0 if b%2==0 else 0.0),.22)  # bass pulse
    # arpeggio plucks on eighth notes, soft
    ch=chords[bar]
    for k in range(2):
        note=ch[(b*2+k)%3]+12
        add(tone(nf(note),.35,'soft',.004,.3),t+k*beat/2,.07,-.3 if k else .3)
# pads per bar
for bar in range(11):
    for m in chords[bar%4]:
        l=int(2.0*sr);x=np.arange(l)/sr
        s=np.sin(2*np.pi*nf(m)*x)*np.minimum(x/.4,1)*np.minimum((2-x)/.4,1)
        add(s,bar*2.0,.035)
# SFX on cuts, in key (A): soft chimes at cut beats, tick on chess moves
cuts=[3.0,9.0,13.0,17.0,20.0]
for c in cuts:
    add(tone(nf(81),.6,'soft',.004,.6),c,.10)
    add(tone(nf(88),.6,'soft',.004,.5),c+.02,.05)
for t in [3.6,4.1,4.6,5.1,5.6,6.1,6.7]: add(tone(nf(69),.12,'sin',.002,.12),t,.09)   # piece taps
add(tone(nf(57),.9,'soft',.004,.9),6.7+.0,.12)   # mate hit
for t in [10.15+.25*i for i in range(4)]: add(tone(nf(76),.15,'sin',.002,.15),t,.05)
# riser into 3.0 (filtered noise swell)
l=int(1.0*sr);rng=np.random.default_rng(1);x=np.arange(l)/sr
sw=np.diff(rng.standard_normal(l+1))*(x**2)*.03;add(sw,2.0,1.0)
# fade out, normalize, soft limit
fo=np.clip((D-n/sr*0-np.arange(n)/sr)/1.2,0,1);L*=fo;R*=fo
m=max(abs(L).max(),abs(R).max());L/=m;R/=m;L*=.8;R*=.8
st=np.stack([L,R],1);st=np.tanh(st*1.2)/np.tanh(1.2)
w=wave.open('audio.wav','wb');w.setnchannels(2);w.setsampwidth(2);w.setframerate(sr);w.writeframes((st*32767).astype(np.int16).tobytes());w.close()
