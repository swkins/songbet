# KBL 배당 흐름(Bet365 처음 → 마감) × 기준점 룰 백테스트 (2026-12-29 사용자 요청 — 흐름을 봐야 하나)
# 실행: python3 scripts/kbl_flow_backtest.py scripts/kbl_b365_flow.txt  — 줄 = 'date,hs,as,open_h,open_a,close_h,close_a;…' (365Scores competitions=401, 2024-12-29~)
# 365의 마감값에는 경기 중 배당이 섞여 있어(16.0/1.01) 지난 시즌은 점수로 맞춘 BetExplorer 평균 배당(src/data/kblGames.ts)을 마감으로 쓴다. 이번 시즌은 365 마감 그대로.
# 핸디 기준점 = 마감 승패 배당으로 추정(kr_rule_backtest.py와 같음), 핸디 배당 1.90 가정(본전 52.6%), 승 = 마감 배당.
import re, sys, math, os, io, contextlib
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kr_rule_backtest.py')).read().split("G = {'KBL'")[0]
exec(src)
be = {}
for h, a, x, y, s in K: be.setdefault((s, x, y), []).append((h, a))
R = []; miss = amb = 0
for r in open(sys.argv[1]).read().strip().split(';'):
    d, *v = r.split(','); hs, as_, oh, oa, ch, ca = map(float, v); s = int(d[:4]) + (d[5:7] >= '09')
    if s <= 2026:
        m = be.get((s, hs, as_))
        if not m: miss += 1; continue
        if len(m) > 1: amb += 1; continue
        ch, ca = m[0]
    q = lambda a, b: (1 / a) / (1 / a + 1 / b)
    po, pc = q(oh, oa), q(ch, ca); fav = 1 if pc >= .5 else -1
    b = max(math.floor(C * L(inv(max(pc, 1 - pc, .5001)))) + .5, 1.5); m = hs - as_
    favcov = m * fav > b
    side = fav if b <= (4.5 if fav == 1 else 2.5) else -fav
    R.append(dict(s=s, d=d, mv=(pc - po) * 100, fav=fav, b=b, m=m, rule=side, cov=lambda sd, fav=fav, favcov=favcov: favcov if sd == fav else not favcov, win=lambda sd, m=m: m * sd > 0, od=lambda sd, ch=ch, ca=ca: ch if sd == 1 else ca))
print('맞춘 경기', len(R), '못 맞춤(플옵 등)', miss, '점수 겹침', amb, {s: sum(r['s'] == s for r in R) for s in (2025, 2026, 2027)})
def st(nm, rs, sd):
    if not rs: print(nm, 0); return
    n = len(rs); w = sum(r['cov'](sd(r)) for r in rs); ml = sum(r['od'](sd(r)) if r['win'](sd(r)) else 0 for r in rs) / n * 100 - 100
    by = ' '.join(f"{s-1}-{s%100}:{sum(r['cov'](sd(r)) for r in rs if r['s']==s)}/{sum(r['s']==s for r in rs)}" for s in (2025, 2026, 2027))
    print(f"{nm:<44}{n:>4} 핸디 {w/n*100:4.1f}% {w/n*190-100:+6.1f}% | 승 {ml:+6.1f}% | {by}")
F = lambda r: 1 if r['mv'] > 0 else -1
rule = lambda r: r['rule']
A = lambda lo, hi=99: [r for r in R if lo <= abs(r['mv']) < hi]
st('룰 전체', R, rule); st('홈 전체', R, lambda r: 1)
for lo, hi in ((0, 2), (2, 4), (4, 6), (6, 10), (10, 99), (2, 99), (4, 99), (6, 99), (8, 99)): st(f'흐름 따라 {lo}~{hi}%p', A(lo, hi), F)
print()
for lo in (2, 4, 6, 8): 
    st(f'룰 = 흐름 같은 쪽 ({lo}%p↑)', [r for r in A(lo) if F(r) == r['rule']], rule)
    st(f'룰 ≠ 흐름 ({lo}%p↑) → 룰대로', [r for r in A(lo) if F(r) != r['rule']], rule)
    st(f'                    → 흐름대로', [r for r in A(lo) if F(r) != r['rule']], F)
print()
for lo in (4, 6): 
    for nm, f in (('원정 쪽', -1), ('홈 쪽', 1)):
        st(f'{nm} {lo}%p↑ 흐름 따라', [r for r in A(lo) if F(r) == f], F)
    st(f'홈정배 유지 & 원정 쪽 {lo}%p↑ → 원정 핸디', [r for r in A(lo) if F(r) == -1 and r['fav'] == 1], F)
    st(f'  그중 기준점 3.5 이하', [r for r in A(lo) if F(r) == -1 and r['fav'] == 1 and r['b'] <= 3.5], F)
