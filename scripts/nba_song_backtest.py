# 송모델(농구 V2 식)을 NBA에 대 보기 — python3 scripts/nba_song_backtest.py <nba_archive_10Y.json>
#  배당 승률 logit + 0.018×경기력 차(최근 4경기 4:3:2:1, 점수차 − 마감 기준점) − 0.19×백투백 − 0.3×시즌 접전 운. 3점 운은 옛 자료에 없어 뺌, 외국인 결장은 NBA에 해당 없음
#  승 배당이 기준점과 크게 안 맞는(입력 오류로 보이는) 경기는 뺌
#  시장 승률 = 마감 기준점 → 정규분포(퍼짐 13.5)가 아니라 마감 승 배당(마진 뺌). 핸디는 오픈·중간·마감 기준점 모두, 1.91
import sys; sys.path.insert(0,'scripts'); import numpy as np
from nba_backtest import load; from collections import defaultdict
G=load(sys.argv[1]); H=defaultdict(list); R=[]; W=[4,3,2,1]
def cl(h): v=[1 if q[0]>0 else -1 for q in h if abs(q[0])<=5]; return sum(v)/(len(v)+4)
def fm(h): h=h[-4:][::-1]; w=W[:len(h)]; return sum(a*(q[0]-q[1]) for a,q in zip(w,h))/sum(w)
def dec(m): return 1+(m/100 if m>0 else 100/-m)
for g in G:
    s=g['season']; m=g['hs']-g['as_']; A,B=H[s,g['h']],H[s,g['a']]; b=lambda h:int((g['d']-h[-1][2]).days==1)
    if min(len(A),len(B))>=3 and g.get('mlh') and g.get('mla'):
        h,a=dec(g['mlh']),dec(g['mla'])
        if h>1 and a>1 and 1<1/h+1/a<1.15 and abs(np.log(h/a)-.155*g['spc'])<.6: R.append((s,m,g['spo'],g['spc'],h,a,fm(A)-fm(B),b(A)-b(B),cl(A)-cl(B)))
    A.append((m,-g['spc'],g['d'])); B.append((-m,g['spc'],g['d']))
R=np.array(R,float); s,m,so,sc,h,a=R[:,:6].T; X=R[:,6:]; y=m>0; p=a/(h+a); z0=np.log(p/(1-p))
sg=lambda z:1/(1+np.exp(-z)); ll=lambda q,k:-np.mean(np.where(y[k],np.log(q[k]),np.log(1-q[k])))
def fit(k,c):
    b=np.zeros(len(c)); D=X[:,c]
    for _ in range(30): q=sg(z0[k]+D[k]@b); b+=np.linalg.solve((D[k]*(q*(1-q))[:,None]).T@D[k],D[k].T@(y[k]-q))
    q=sg(z0[k]+D[k]@b); return b,b/np.sqrt(np.diag(np.linalg.inv((D[k]*(q*(1-q))[:,None]).T@D[k])))
al=np.ones(len(y),bool); print(len(y),'경기')
b,z=fit(al,[0,1,2]); print('NBA로 맞춘 계수',b.round(3),'z',z.round(1))
def show(nm,cf,k=al):
    pm=sg(z0+X@np.array(cf)); d=pm-p; hm=d>0; od=np.where(hm,h,a); w=np.where(hm,y,~y)
    o=f'{nm}: 로그손실 배당 {ll(p,k):.4f} 모델 {ll(pm,k):.4f}\n'
    for t,lo,hi in(('전부',0,1),('강 6↑',.06,1),('중 2~6',.02,.06),('미세',0,.02)):
        c=k&(abs(d)>=lo)&(abs(d)<hi); o+=f'  {t:7s}'
        if not c.any(): o+=' 0건\n'; continue
        for n,l in(('오픈',so),('중간',(so+sc)/2),('마감',sc)):
            r=np.where(hm,m+l,-m-l); q=c&(r!=0); o+=f' {n} {(r[q]>0).sum()}/{q.sum()} {100*(r[q]>0).mean():.1f}%'
        q=c&(od>=1.3); o+=f' | 승 1.30↑ {w[q].sum()}/{q.sum()} {100*np.mean(np.where(w[q],od[q],0)-1):+.1f}%\n'
    print(o)
K=[.018,-.19,-.3]; show('KBL 계수 그대로',K)
show(' 앞(~2016)',K,s<=s.min()+5); show(' 뒤',K,s>s.min()+5)
for n,c in(('경기력만',[.018,0,0]),('백투백만',[0,-.19,0]),('접전 운만',[0,0,-.3]),('경기력 반대',[-.018,0,0])): show(n,c)
f=fit(s<=s.min()+5,[0,1,2])[0]; print('앞 시즌으로 맞춘 계수',f.round(3)); show('앞 시즌 계수 → 뒤 시즌',f,s>s.min()+5)
