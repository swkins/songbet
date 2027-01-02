# KBL 기준점 룰(V4) 별을 배당 흐름으로 조절했을 때 (2027-01-02 사용자 요청, src/lib/krLine.ts) — 자료·기준은 kbl_flow_backtest.py와 같음. 실행: 저장소 맨 위에서 python3 scripts/kr_line_flow_backtest.py
import sys,io,contextlib
sys.argv=['scripts/kbl_flow_backtest.py','scripts/kbl_b365_flow.txt']
with contextlib.redirect_stdout(io.StringIO()): exec(open('scripts/kbl_flow_backtest.py').read().replace('__file__',"'scripts/kbl_flow_backtest.py'"))
V4=lambda r:r['fav'] if r['b']<=(4.5 if r['fav']==1 else 2.5) else -r['fav']
for t in (0,2,4,6,10):
    z=[r for r in R if abs(r['mv'])>=t and r['mv']!=0]; st(f'흐름 따라 {t}%p↑',z,F); st(f'  같은 경기 지금 룰',z,V4)
    st('  룰=흐름: 룰',[r for r in z if V4(r)==F(r)],V4); st('  룰≠흐름: 룰',[r for r in z if V4(r)!=F(r)],V4)
st('흐름 2%p 미만: 룰',[r for r in R if abs(r['mv'])<2],V4)
print('--- 별 조절')
S={1:{3.5,4.5,5.5,6.5},-1:{1.5,3.5,4.5,6.5,7.5,8.5}}
def star(r,t=2):
    b=3 if r['b'] in S[r['fav']] else 1; 
    if abs(r['mv'])<t: return b
    return max(1,b+(1 if V4(r)==F(r) else -1))
for t in(2,4):
    for s in(4,3,2,1): st(f'기준 {t}%p ★{s}',[r for r in R if star(r,t)==s],V4)
for b0 in(3,1):
    Z=[r for r in R if (3 if r['b'] in S[r['fav']] else 1)==b0]
    for n,c in(('같은 방향',lambda r:abs(r['mv'])>=2 and V4(r)==F(r)),('흐름 없음',lambda r:abs(r['mv'])<2),('반대 방향',lambda r:abs(r['mv'])>=2 and V4(r)!=F(r))): st(f'기본 ★{b0} {n}',[r for r in Z if c(r)],V4)
