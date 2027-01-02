# CBA 배당 흐름(Bet365 처음 → 마감)별 홈/원정 성적 (2027-01-02 사용자 질문 — 홈 과열이 아니면 홈, 원정 배당이 떨어지면 패스·원정?)
# 자료 scripts/cba_b365_flow.txt: 'YYMMDD,홈점수,원정점수,처음홈,처음원정,마감홈,마감원정;…' (365Scores 5911). 기준점 = 마감 승패 배당으로 추정(퍼짐 12.8), 핸디 1.90 가정(본전 52.6%), 승 = 마감 배당.
import math, os
from statistics import NormalDist
N = NormalDist(); here = os.path.dirname(os.path.abspath(__file__))
q = lambda h, a: (1/h)/(1/h+1/a)
def load(C=12.8, shift=0.0):
    R = []
    for x in open(here+'/cba_b365_flow.txt').read().strip().split(';'):
        d, *v = x.split(','); hs, as_, oh, oa, ch, ca = map(float, v)
        po, pc = q(oh, oa), q(ch, ca)
        ln = max(-25, min(25, C*N.inv_cdf(min(max(pc, .02), .98)))) * (1+shift)
        b = math.floor(abs(ln))+.5; b = max(b, 1.5); sg = 1 if pc >= .5 else -1
        R.append(dict(s=int(d[:2])+2000+(int(d[2:4]) >= 9), d=d, mv=(pc-po)*100, po=po, pc=pc, b=sg*b, m=hs-as_, ch=ch, ca=ca, hc=(hs-as_) > sg*b))
    return R
def st(nm, rs, side):
    n = len(rs)
    if not n: return
    w = sum(r['hc'] == (side == 'h') for r in rs)
    ml = sum((r['ch'] if side == 'h' else r['ca'])*((r['m'] > 0) == (side == 'h')) for r in rs)/n*100-100
    z = (w/n-.5)/(.5/n**.5)
    by = ' '.join(f"{sum((r['hc']==(side=='h')) for r in rs if r['s']==s)}/{sum(r['s']==s for r in rs)}" for s in (2025, 2026, 2027))
    print(f"{nm:<34}{'홈' if side=='h' else '원정'} {w:>3}/{n:<4}{w/n*100:5.1f}% {w/n*190-100:+6.1f}% z{z:+.1f} | 승 {ml:+6.1f}% | {by}")
if __name__ == '__main__':
    R = load(); print(len(R)); st('전체', R, 'h')
    for lo, hi in ((-99,-12),(-12,-8),(-8,-5),(-5,-3),(-3,-1),(-1,1),(1,3),(3,5),(5,8),(8,12),(12,99)): st(f'홈 승률 {lo}~{hi}%p', [r for r in R if lo <= r['mv'] < hi], 'h')
    print('-- 원정 쪽 움직임 (원정 배당 하락)')
    for t in (2,3,4,5,6,8,10):
        rs = [r for r in R if r['mv'] <= -t]; st(f'원정 쪽 {t}%p↑', rs, 'h'); st(f'원정 쪽 {t}%p↑', rs, 'a')
    for nm, f in (('홈정배로 시작', lambda r: r['po'] >= .5), ('원정정배로 시작', lambda r: r['po'] < .5), ('마감 홈정배', lambda r: r['pc'] >= .5), ('마감 원정정배', lambda r: r['pc'] < .5), ('홈정배→원정정배 뒤집힘', lambda r: r['po'] >= .5 > r['pc'])):
        st(f'원정 쪽 3%p↑ · {nm}', [r for r in R if r['mv'] <= -3 and f(r)], 'h')
    print('-- 홈 기본 구간 -3~8 을 홈 배당(마감)별')
    for lo, hi in ((1,1.15),(1.15,1.3),(1.3,1.5),(1.5,1.8),(1.8,2.3),(2.3,3.5),(3.5,99)): st(f'홈 배당 {lo}~{hi}', [r for r in R if -3 < r['mv'] < 8 and lo <= r['ch'] < hi], 'h')
    print('-- 룰 비교')
    for nm, C, sh in (('기본',12.8,0),('기준점 -7%',12.8,-.07),('기준점 +7%',12.8,.07)):
        R = load(C, sh); print(nm)
        H = [r for r in R if r['mv'] < 8]; A = [r for r in R if r['mv'] >= 8]; X = [r for r in R if r['mv'] <= -3]; M = [r for r in R if -3 < r['mv'] < 8]
        st(' 과열만 원정 쪽', A, 'a'); st(' 그 밖 전부 홈(지금 룰)', H, 'h'); st(' 원정 하락 3%p↑ 뺀 홈', M, 'h'); st(' 원정 하락 3%p↑', X, 'h'); st(' 원정 하락 3%p↑', X, 'a')
        for nm2, pick in (('지금 룰', lambda r: 'a' if r['mv'] >= 8 else 'h'), ('원정하락 패스', lambda r: 'a' if r['mv'] >= 8 else None if r['mv'] <= -3 else 'h'), ('원정하락 원정', lambda r: 'a' if r['mv'] >= 8 or r['mv'] <= -3 else 'h'), ('과열·원정하락 패스', lambda r: 'h' if -3 < r['mv'] < 8 else None), ('늘 홈', lambda r: 'h')):
            p = [(r, pick(r)) for r in R if pick(r)]; w = sum(r['hc'] == (k == 'h') for r, k in p)
            print(f"   {nm2:<12}{w}/{len(p)} {w/len(p)*100:.1f}% {w/len(p)*190-100:+.1f}%", ' '.join(f"{sum(r['hc']==(k=='h') for r,k in p if r['s']==s)/sum(r['s']==s for r,k in p)*190-100:+.0f}" for s in (2025,2026,2027)))
