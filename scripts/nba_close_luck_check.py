# KBL에서 나온 '시즌 접전 운'이 NBA(2011-21, 중간 기준점)에서도 통하나 — python3 scripts/nba_close_luck_check.py <nba_archive_10Y.json>
import sys; sys.path.insert(0,'scripts'); import numpy as np
from nba_backtest import load; from collections import defaultdict
G=load(sys.argv[1]); H=defaultdict(list); R=[]
W4=[4,3,2,1]
wm=lambda v:sum(a*b for a,b in zip(W4,v[::-1]))/sum(W4[:len(v)])
for g in G:
    s=g['season']; m=g['hs']-g['as_']; e=-(g['spo']+g['spc'])/2; A,B=H[s,g['h']],H[s,g['a']]
    if min(len(A),len(B))>=5: R.append((s,m,e,list(A),list(B),g['d']))
    A.append((m,e,g['d'])); B.append((-m,-e,g['d']))
def cl(H,t,k,n=99): v=[1 if q[0]>0 else -1 for q in H[-n:] if abs(q[0])<=t]; return sum(v)/(len(v)+k) if v else 0.
y=np.array([r[1]-r[2] for r in R]); y0=y-y.mean()
def t(nm,f):
    x=np.array([f(r[3])-f(r[4]) for r in R]); b=(x@y0)/(x@x); z=b/np.sqrt(((y0-b*x)**2).mean()/(x@x)); o=[]
    for q in(0,.5,.8):
        c=(x!=0)&(abs(x)>=np.quantile(abs(x),q))&(y!=0); w=(-x*y>0)[c]; o.append(f'{w.sum()}/{c.sum()} {100*w.mean():.1f}%')
    print(f'{nm:20s} 계수 {b:+.3f} z {z:+.1f} 반대쪽(중간 기준점)',' · '.join(o))
print(len(R)); 
for c in(3,5,8):t(f'접전 {c}점 시즌',lambda H:cl(H,c,0))
t('접전 5점 당김4',lambda H:cl(H,5,4)); t('접전 5점 최근10',lambda H:cl(H,5,0,10)); t('경기력 최근4',lambda H:wm([q[0]-q[1] for q in H])); t('경기력 시즌',lambda H:np.mean([q[0]-q[1] for q in H]))
