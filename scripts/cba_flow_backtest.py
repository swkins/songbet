# CBA 배당 흐름(Bet365 처음 → 마감)별 홈/원정 성적 — 실제 Bet365 마감 핸디 기준점 (2027-01-02 사용자 요청: 과열·원정 하락을 정교하게)
# 자료 scripts/cba_b365_flow.txt: 'YYMMDD,홈점수,원정점수,처음홈,처음원정,마감홈,마감원정,홈팀,원정팀,홈 기준점,총점;…' (365Scores 5911, 기준점 = oddsPreview).
# 핸디 배당 1.90 가정(본전 52.6%), 정수 기준점 적특은 뺌, 승 = 마감 배당.
import os
here = os.path.dirname(os.path.abspath(__file__)); q = lambda h, a: (1/h)/(1/h+1/a)
def load():
    R = []
    for x in open(here+'/cba_b365_flow.txt').read().strip().split(';'):
        d, hs, as_, oh, oa, ch, ca, ht, at, hl, tl = x.split(',')
        if not hl: continue
        hs, as_, oh, oa, ch, ca, hl = map(float, (hs, as_, oh, oa, ch, ca, hl)); e = hs-as_+hl
        if e == 0: continue
        R.append(dict(s=int(d[:2])+2000+(int(d[2:4]) >= 9), d=d, po=q(oh, oa), pc=q(ch, ca), mv=(q(ch, ca)-q(oh, oa))*100, hl=hl, m=hs-as_, ch=ch, ca=ca, hc=e > 0, e=e, ht=ht, at=at, tl=float(tl or 0), tot=hs+as_))
    return R
S = (2025, 2026, 2027)
def st(nm, rs, side='h'):
    n = len(rs)
    if not n: return
    w = sum(r['hc'] == (side == 'h') for r in rs); z = (w/n-.5)/(.5/n**.5)
    ml = sum((r['ch'] if side == 'h' else r['ca'])*((r['m'] > 0) == (side == 'h')) for r in rs)/n*100-100
    by = ' '.join(f"{sum((r['hc']==(side=='h')) for r in rs if r['s']==s)}/{sum(r['s']==s for r in rs)}" for s in S)
    print(f"{nm:<30}{'홈' if side=='h' else '원정'} {w:>3}/{n:<4}{w/n*100:5.1f}% {w/n*190-100:+6.1f}% z{z:+.1f} | 승 {ml:+6.1f}% | {by}")
def rule(nm, R, pick):
    p = [(r, pick(r)) for r in R if pick(r)]; n = len(p); w = sum(r['hc'] == (k == 'h') for r, k in p)
    by = ' '.join(f"{100*(1.9*sum(r['hc']==(k=='h') for r,k in p if r['s']==s)/max(1,sum(r['s']==s for r,k in p))-1):+.0f}" for s in S)
    print(f"{nm:<44}{w}/{n} {w/n*100:.1f}% {w/n*190-100:+.1f}% | {by}")
if __name__ == '__main__':
    R = load(); st('전체', R)
    for lo, hi in ((-99,-12),(-12,-8),(-8,-5),(-5,-3),(-3,-1),(-1,1),(1,3),(3,5),(5,8),(8,10),(10,12),(12,15),(15,20),(20,99)): st(f'홈 승률 {lo}~{hi}%p', [r for r in R if lo <= r['mv'] < hi])
    print('-- 지금 기준점(홈) × 흐름')
    for a, b, n in ((-99,-12.5,'홈정배 13↑'),(-12.5,-8.5,'홈정배 9~12.5'),(-8.5,-4.5,'홈정배 5~8.5'),(-4.5,0,'홈정배 ~4.5'),(0,4.5,'원정정배 ~4.5'),(4.5,8.5,'원정정배 5~8.5'),(8.5,99,'원정정배 9↑')):
        f = [r for r in R if a <= r['hl'] < b] if n != '홈정배 13↑' else [r for r in R if r['hl'] < -12.5]
        st(n, f); 
        for x, y, k in ((-99,-3,'원정쪽3↑'),(-3,8,'보통'),(8,12,'과열8~12'),(12,99,'과열12↑')): st('    '+k, [r for r in f if x <= r['mv'] < y])
    print('-- 원정 쪽 3↑ & 처음 정배')
    st('홈정배로 시작', [r for r in R if r['mv'] <= -3 and r['po'] >= .5]); st('원정정배로 시작', [r for r in R if r['mv'] <= -3 and r['po'] < .5])
    st('원정정배로 시작 & 5↑', [r for r in R if r['mv'] <= -5 and r['po'] < .5]); st('홈 과열8↑ & 원정정배로 시작', [r for r in R if r['mv'] >= 8 and r['po'] < .5]); st('홈 과열8↑ & 홈정배로 시작', [r for r in R if r['mv'] >= 8 and r['po'] >= .5])
