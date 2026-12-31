# NBA 배당 흐름(오픈→마감 기준점 이동) 따라가기 — 오픈·중간·마감에 걸었을 때 (2026-12-31 사용자 질문)
# 실행: python3 scripts/nba_flow_mid_backtest.py <nba_archive_10Y.json>   배당 1.91, 본전 52.4%
# 주의: 마감까지의 방향을 미리 알고 거는 셈이라 중간 성적은 부풀려져 있다 (실제로는 거는 시각 뒤에 되돌아오는 경기가 절반)
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_b2b_spot_backtest as M, datetime as dt, collections
R=[]
for g in M.games:
    o,c=g['os_'],g['cs']
    if o is None or c is None or abs(o-c)>12 or abs(o)>=30 or abs(c)>=30 or g['s']==2020 or dt.date(2020,7,1)<=g['d']<=dt.date(2020,10,30): continue
    R.append((g['s'],g['hs']-g['as_'],o,c))
def L(nm,f,at):
    v=[]
    for s,m,o,c in R:
        mv=c-o
        if not mv or not f(mv,o): continue
        sg=1 if mv<0 else -1; ln={'open':o,'mid':(o+c)/2,'close':c}[at]; x=(m+ln)*sg
        if x: v.append((s,x>0))
    n=len(v)
    if n<30: return
    p=100*sum(x for _,x in v)/n; a=[x for s,x in v if s<=2015]; b=[x for s,x in v if s>2015]
    print(f'{nm:<22}{at:<6}{n:>6} {p:5.1f}% {1.91*p-100:+5.1f} 앞 {100*sum(a)/len(a):.1f} 뒤 {100*sum(b)/len(b):.1f}')
Q=[('전체',lambda m,o:1),('0.5',lambda m,o:abs(m)==.5),('1',lambda m,o:abs(m)==1),('1.5~2',lambda m,o:1.5<=abs(m)<=2),('2.5↑',lambda m,o:abs(m)>=2.5),
('역배 쪽 1↑',lambda m,o:abs(m)>=1 and m*o<0),('정배 쪽 1↑',lambda m,o:abs(m)>=1 and m*o>0),('홈 쪽 1↑',lambda m,o:m<=-1),('원정 쪽 1↑',lambda m,o:m>=1)]
for nm,f in Q:
    for at in ('open','mid','close'): L(nm,f,at)
