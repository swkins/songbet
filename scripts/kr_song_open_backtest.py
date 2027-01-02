# KBL 송모델: 처음 배당·중간·마감에서 경기력 좋은 쪽 핸디 성적, 경기력이 배당 움직임을 예고하나 (2027-01-02 사용자 요청) — python3 scripts/kr_song_open_backtest.py [KBL 출전시간 txt]
import sys,io,contextlib
ns={};exec(open('scripts/kr_song_backtest.py').read().split("if __name__")[0],ns)
import numpy as np,math
from collections import defaultdict
from datetime import date
# 처음 배당 붙이기: 날짜+점수로
O={}
for r in open('scripts/kbl_b365_flow.txt').read().strip().split(';'):
    d,*v=r.split(',');O.setdefault((d,int(float(v[0])),int(float(v[1]))),tuple(map(float,v[2:6])))
nm=ns['nm'];ND=ns['ND'];wm=ns['wm'];SD=12.2;H=defaultdict(list);R=[]
G=[]
for l in open('scripts/kr_line_games.txt'):
    f=l.strip().split('|')
    if f[0]=='KBL' and f[6]!='-':G.append((date.fromisoformat(f[1]),nm(f[2]),nm(f[3]),int(f[4]),int(f[5]),float(f[6]),float(f[7])))
G.sort(key=lambda g:g[0])
for d,h,a,x,y,oh,oa in G:
    s=d.year+(d.month>=9);pc=oa/(oh+oa);m=x-y;A,B=H[s,h],H[s,a];q=O.get((str(d),x,y))
    if q and min(len(A),len(B))>=3:
        po=q[1]/(q[0]+q[1]);fe=ns['feat'](A,B,d,h,a)
        R.append(dict(s=s,d=d,m=m,po=po,pc=pc,f=fe[0],b=fe[1],c=fe[2],o=fe[3],last=A[-1][0]-B[-1][0]))
    e=SD*ND.inv_cdf(pc);c=((m>0)-.5) if abs(m)<=5 else 0.;A.append((m-e,d,c,a,m,e));B.append((e-m,d,-c,h,-m,-e))
print(len(R),{s:sum(r['s']==s for r in R) for s in(2025,2026,2027)})
lg=lambda p:math.log(p/(1-p));mv=np.array([lg(r['pc'])-lg(r['po']) for r in R]);f=np.array([r['f'] for r in R])
for k in('f','last','b','c','o'):
    v=np.array([r[k] for r in R]);n=np.corrcoef(v,mv)[0,1];print(k,'움직임과 상관 %.2f (z %.1f)'%(n,n*len(R)**.5))
exec(open('scripts/kr_rule_backtest.py').read().split("K = [tuple")[0])
def ln(p):return max(1.5,math.floor(C*L(inv(max(p,1-p,.5001))))+.5)*(1 if p>=.5 else -1)
def line(r,k):
    a,b=ln(r['po']),ln(r['pc']);return {'처음':a,'중간':(a+b)/2,'마감':b}[k]
def rep(nm_,c,sd):
    print(nm_)
    for k in('처음','중간','마감'):
        o=[]
        for X in(R,R[:len(R)//2],R[len(R)//2:]):
            v=[(r['m']>line(r,k))==(sd(r)>0) for r in X if c(r) and r['m']!=line(r,k) and line(r,k)];o.append(f'{sum(v)}/{len(v)} {100*np.mean(v):.0f}% {190*np.mean(v)-100:+.0f}%' if v else '-')
        print('   ',k,' | '.join(o))
for t in(0,5,10,15):rep(f'경기력 차 {t}↑ 좋은 팀',lambda r:abs(r['f'])>=t and r['f'],lambda r:r['f'])
same=lambda r,t=.0:(lg(r['pc'])-lg(r['po']))*r['f']>t
rep('배당이 경기력 좋은 쪽으로 움직임(소노형)',lambda r:abs(r['pc']-r['po'])>=.02 and same(r),lambda r:r['f'])
rep('배당이 경기력 반대로 움직임 → 경기력 쪽(하나은행형)',lambda r:abs(r['pc']-r['po'])>=.02 and not same(r),lambda r:r['f'])
rep('안 움직임 → 경기력 쪽',lambda r:abs(r['pc']-r['po'])<.02,lambda r:r['f'])
rep('경기력 5↑ & 좋은 팀이 역배',lambda r:abs(r['f'])>=5 and (r['po']-.5)*r['f']<0,lambda r:r['f'])
rep('경기력 5↑ & 좋은 팀이 정배',lambda r:abs(r['f'])>=5 and (r['po']-.5)*r['f']>0,lambda r:r['f'])
rep('경기력 5↑ 역배 & 그쪽 안 움직임/올라감',lambda r:abs(r['f'])>=5 and (r['po']-.5)*r['f']<0 and (r['pc']-r['po'])*np.sign(r['f'])<.02,lambda r:r['f'])
# 처음 배당 기준 로지스틱
X=np.array([[r['f'],r['b'],r['c'],r['o']] for r in R]);y=np.array([int(r['m']>0) for r in R])
for n,p in(('처음','po'),('마감','pc')):
    b,se=ns['fit'](X,np.array([lg(r[p]) for r in R]),y,0);print(n,'배당 대비 계수',b.round(3),'z',(b/se).round(1))
