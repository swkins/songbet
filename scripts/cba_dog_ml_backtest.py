# CBA V2 추천이 플핸일 때: 플핸(1.90 가정) vs 역배 일반승(Bet365 마감 배당) — 기준점별 (2027-01-02 사용자 요청: 작은 플핸은 생역배)
import re
from cba_flow_backtest import load, S, here, q
def v2(r):
    if r['mv'] >= 8: return 'a' if r['mv'] < 12 or r['hl'] <= -9 else 'h'
    return 'a' if r['po'] < .5 and r['mv'] <= -5 else 'h'
def row(nm, p):
    n = len(p)
    if not n: return
    hc = sum(r['hc'] == (k == 'h') for r, k in p); w = sum((r['m'] > 0) == (k == 'h') for r, k in p)
    o = lambda r, k: r['ch'] if k == 'h' else r['ca']
    ml = sum(o(r, k)*((r['m'] > 0) == (k == 'h')) for r, k in p)/n*100-100
    by = ' '.join(f"{100*(sum(o(r,k)*((r['m']>0)==(k=='h')) for r,k in p if r['s']==s)/max(1,sum(r['s']==s for r,_ in p))-1):+.0f}/{100*(1.9*sum(r['hc']==(k=='h') for r,k in p if r['s']==s)/max(1,sum(r['s']==s for r,_ in p))-1):+.0f}({sum(r['s']==s for r,_ in p)})" for s in S)
    print(f"{nm:<22} 플핸 {hc}/{n} {hc/n*100:.1f}% {hc/n*190-100:+.1f}% | 승 {w}/{n} {w/n*100:.1f}% 평균배당 {sum(o(r,k) for r,k in p)/n:.2f} {ml:+.1f}% | 진 채 적중 {hc-w} | 시즌 승/플핸 {by}")
R = load(); P = [(r, v2(r)) for r in R]; L = lambda r, k: r['hl'] if k == 'h' else -r['hl']
for lo, hi in ((.5,1.9),(2,2.9),(3,3.9),(4,4.9),(5,5.9),(6,6.9),(7,8.9),(9,12)): row(f'플핸 {lo}~{hi}', [(r, k) for r, k in P if lo <= L(r, k) <= hi])
print()
for t in (1.9,2.9,3.9,4.9,5.9,6.9): row(f'플핸 ~{t} 누적', [(r, k) for r, k in P if 0 < L(r, k) <= t])
for t in (2.9,3.9,4.9):
    for k0 in 'ha': row(f"~{t} {'홈' if k0=='h' else '원정'} 플핸", [(r, k) for r, k in P if 0 < L(r, k) <= t and k == k0])
print('-- 룰과 상관없이 홈 역배 전체'); 
for lo, hi in ((.5,2.9),(3,3.9),(4,4.9),(5,6.9)): row(f'홈 +{lo}~{hi}', [(r, 'h') for r in R if lo <= r['hl'] <= hi])
print('-- 옛 5시즌 홈 역배 승 (BetExplorer 평균 배당)')
be = [(float(h), float(a), int(x) > int(y), int(s)) for h, a, x, y, s in re.findall(r'\[([\d.]+),([\d.]+),(\d+),(\d+),(20\d\d)\]', open(here+'/../src/data/cbaGames.ts').read())]
for lo, hi in ((1.85,2.1),(2.1,2.4),(2.4,2.8),(2.8,3.4)):
    for nm, i in (('홈', 0), ('원정', 1)):
        f = [(b[i], b[2] == (i == 0), b[3]) for b in be if lo <= b[i] < hi and b[i] > b[1-i]]
        print(f"{nm} {lo}~{hi} {sum(w for _,w,_ in f)}/{len(f)} {100*sum(o*w for o,w,_ in f)/len(f)-100:+.1f}% |", ' '.join(f"{100*sum(o*w for o,w,s in f if s==t)/max(1,sum(s==t for *_,s in f))-100:+.0f}" for t in range(2022,2027)))
