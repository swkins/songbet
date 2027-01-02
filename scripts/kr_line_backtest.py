# KBL·WKBL 추천 V4 근거 (2027-01-02 사용자 요청, src/lib/krLine.ts) — 기준점 몇 점부터 정배 마핸 → 역배 플핸으로 바꿀지, 홈정배/원정정배 따로 + 구간 별
# 자료 scripts/kr_line_games.txt = 리그|날짜|홈|원정|홈점수|원정점수|홈배당|원정배당|홈 기준점 (KBL 2021-22~ · WKBL 2020-21~2024-25 · 이번 시즌 일부, 배당 BetExplorer·Oddsportal, 일정 = 공식 사이트)
# 과거 기준점은 승패 배당으로 추정(kr_rule_backtest.py와 같은 식, ±5% 흔들어 봄), 이번 시즌은 실제 기준점 우선. 핸디 배당 1.90 가정 (본전 52.6%)
# 실행: 저장소 맨 위에서 python3 scripts/kr_line_backtest.py
import math
from collections import defaultdict
exec(open('scripts/kr_rule_backtest.py').read().split("K = [tuple")[0])
SW = {('KBL', 1): 4.5, ('KBL', -1): 2.5, ('WKBL', 1): 7.5, ('WKBL', -1): 4.5}
T = [0, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 99]; B = [1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 9.5, 12.5]; KS = (.95, 1, 1.05)
R = defaultdict(list)
for l in open('scripts/kr_line_games.txt'):
    lg, d, h, a, x, y, oh, oa, ln = l.strip().split('|'); s = int(d[:4]) + (d[5:7] >= '09')
    p = float(oa) / (float(oh) + float(oa)) if oh != '-' else None
    f = 1 if (p >= .5 if p else float(ln) <= 0) else -1
    b = [max(1.5, math.floor(abs(float(ln))) + .5)] * 3 if ln != '-' else [max(1.5, math.floor(C * k * L(inv(max(p, 1 - p, .5001)))) + .5) for k in KS]
    R[lg, f].append((s, (int(x) - int(y)) * f, b))
roi = lambda v: 190 * sum(v) / len(v) - 100
hit = lambda r, t, k=1: (r[1] > r[2][k]) == (r[2][k] <= t)
cell = lambda b: max(c for c in B if c <= b)
loo = defaultdict(list)
for key, rs in R.items():
    nm = f"{key[0]} {'홈정배' if key[1] == 1 else '원정정배'}"; print(f'\n{nm} {len(rs)}경기 — 이 기준점까지 마핸, 위는 플핸 (추정 -5% · 그대로 · +5%)')
    for t in T: print(f'  {t:>4}', ' '.join(f'{roi([hit(r, t, k) for r in rs]):+5.1f}%' for k in range(3)), '<- 사용' if t == SW[key] else '')
    ss = sorted({r[0] for r in rs}); ch = {s: max(T, key=lambda t: sum(hit(r, t) for r in rs if r[0] != s)) for s in ss}
    print('  시즌 하나씩 빼고 고른 전환점', list(ch.values()), f'그 시즌 성적 {roi([hit(r, ch[r[0]]) for r in rs]):+.1f}%')
    star = lambda v: 3 if min(sum(map(sum, v)) / sum(map(len, v)), sum(v[1]) / len(v[1])) >= .526 else 1
    for c in B:
        g = lambda f: [[hit(r, SW[key], k) for r in rs if cell(r[2][k]) == c and f(r)] for k in range(3)]
        v = g(lambda r: True); print(f"  {c:>4} {'마핸' if c <= SW[key] else '플핸'} {sum(v[1])}/{len(v[1])} {sum(v[1]) / len(v[1]):.0%} {'★' * star(v)}")
        for s in ss:
            tr, te = g(lambda r: r[0] != s), g(lambda r: r[0] == s)[1]
            if all(tr) and te: loo[key[0], star(tr)] += te
print('\n별을 그 시즌 빼고 매겨 그 시즌에 걸면:', ' · '.join(f"{k[0]} {'★' * k[1]} {sum(v)}/{len(v)} {roi(v):+.1f}%" for k, v in sorted(loo.items())))
