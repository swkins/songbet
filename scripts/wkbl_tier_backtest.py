# WKBL 구간 티어 근거 (2026-12-25, supabase/kr_tiers.sql) — 칸마다 마핸 M·플핸 P·정배 승 F·역배 승 D 비교, ROI = 기준점 추정 -5%·그대로·+5%, 당김 = 100경기분 -4% 쪽으로
import math
from collections import defaultdict
exec(open('scripts/kr_rule_backtest.py').read().split("for lg, games in G.items()")[0])
def bk(b): return b if b<=6.5 else 7.5 if b<=8.5 else 9.5 if b<=10.5 else 11.5
def pay(o,b,m,fo,do): return {'P':1.9 if m<b else 0,'M':1.9 if m>b else 0,'F':fo if m>0 else 0,'D':do if m<0 else 0}[o]-1
D=defaultdict(lambda: defaultdict(list))
for k in (.95,1,1.05):
  for h,a,hs,as_,s in G['WKBL']:
    p=(1/h)/(1/h+1/a); f=1 if p>=.5 else -1; b=max(1.5,math.floor(C*k*(L(inv(max(p,1-p))) if p!=.5 else 1))+.5)
    D[(f,bk(b))][k].append((b,(hs-as_)*f,min(h,a),max(h,a),int(s)))
for c in sorted(D,key=lambda c:(-c[0],c[1])):
  print('홈정배' if c[0]==1 else '원정정배',c[1])
  for o in 'MPFD':
    rs=[]
    for k in (.95,1,1.05):
        v=[pay(o,*x[:4]) for x in D[c][k]]; rs.append(100*sum(v)/len(v) if v else 0)
    v=D[c][1]; pv=[(pay(o,*x[:4]),x[4]) for x in v]; n=len(v); w=sum(x>0 for x,_ in pv)
    ss=sorted({y for _,y in pv}); pos=sum(sum(x for x,y in pv if y==s)>0 for s in ss)
    od=sum({'F':x[2],'D':x[3]}.get(o,1.9) for x in v)/n
    side={'M':'홈' if c[0]==1 else '원정','P':'원정' if c[0]==1 else '홈','F':('홈' if c[0]==1 else '원정')+' 승','D':('원정' if c[0]==1 else '홈')+' 승'}[o]
    avg=sum(rs)/3; print(f"   {o} {side:6s} {w}/{n} {100*w/n:.0f}% 배당{od:.2f} ROI {[round(x) for x in rs]} 평균{avg:+.1f} 시즌{pos}/{len(ss)} 당김{(n*avg-400)/(n+100):+.1f}")
