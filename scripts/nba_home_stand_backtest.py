# 홈 연전 몇 경기째 × 홈 핸디 크기별 적중률 (2027-01-02) — python3 scripts/nba_home_stand_backtest.py <nba_archive_10Y.json>, 2011-21 중간 기준점·1.91
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_star_backtest as T
S=T.S;R=T.R;X=S.X
loc=lambda r:X(r)['loc']
W=lambda nm,f:T.show(nm,[r for r in R if r['hm'] and f(r)])
B=[('home dog',lambda c:c>0),('fav .5-3.5',lambda c:-4<c<0),('fav 4-6.5',lambda c:-7<c<=-4),('fav 7-8.5',lambda c:-9<c<=-7),('fav 9-10.5',lambda c:-11<c<=-9),('fav 11+',lambda c:c<=-11),('ALL home',lambda c:True),('ALL <7',lambda c:c>-7),('ALL 7+',lambda c:c<=-7)]
for nm,g in B:
    print('--',nm)
    for k,h in (('1',lambda n:n==1),('2',lambda n:n==2),('3',lambda n:n==3),('4',lambda n:n==4),('5+',lambda n:n>=5),('3+',lambda n:n>=3)):
        W(f'  game {k}',lambda r:g(r['c']) and h(loc(r)))
