# KBL·WKBL 방법 비교 — 자체 점수차 모델 · 배당 흐름 · 기준점 구간 · 단순 룰을 같은 경기에 (2027-01-02 사용자 요청). 실행: 저장소 맨 위에서 python3 scripts/kr_method_compare.py
# 핸디 기준점 = 승패 배당 추정, 1.90 가정(본전 52.6%). 구간 룰은 시즌 하나씩 빼고 고른 값도 같이
import sys, io, contextlib, math
from statistics import NormalDist
from collections import defaultdict
import numpy as np
exec(open('scripts/kr_line_backtest.py').read().split("R = defaultdict(list)")[0])
roi = lambda v: 190 * np.mean(v) - 100
def line(p): return max(1.5, math.floor(C * L(inv(max(p, 1 - p, .5001)))) + .5) * (1 if p >= .5 else -1)   # + = 홈 정배
def se(v): return 190 * .5 / len(v) ** .5
for lg, SDV, HC in (('KBL', 12.2, 2.), ('WKBL', 11., .5)):
    G = []
    for l in open('scripts/kr_line_games.txt'):
        f = l.strip().split('|')
        if f[0] == lg and f[6] != '-': G.append((f[1], int(f[1][:4]) + (f[1][5:7] >= '09'), f[2], f[3], int(f[4]) - int(f[5]), float(f[6]), float(f[7])))
    G.sort(); n0 = defaultdict(int); D = []; RT = {}
    for k in (.03, .05, .08, .12):
        for c in (0, .5): RT[k, c] = defaultdict(float)
    last = None
    for d, s, h, a, m, oh, oa in G:
        if s != last:
            for (k, c), r in RT.items():
                for t in r: r[t] *= c
            last = s; n0.clear()
        p = oa / (oh + oa); pr = {q: r[h] - r[a] + HC for q, r in RT.items()}
        D.append(dict(s=s, m=m, p=p, oh=oh, oa=oa, ln=line(p), pr=pr, ok=min(n0[h], n0[a]) >= 5))
        for q, r in RT.items(): e = (m - pr[q]) * q[0]; r[h] += e; r[a] -= e
        n0[h] += 1; n0[a] += 1
    E = [g for g in D if g['ok']]; ss = sorted({g['s'] for g in E})
    print(f'\n== {lg} 팀마다 5경기 뒤 {len(E)}경기')
    print('  예상 점수차 오차(평균): 시장', round(np.mean([abs(g['m'] - SDV * inv(g['p'])) for g in E]), 2), {q: round(np.mean([abs(g['m'] - g['pr'][q]) for g in E]), 2) for q in RT})
    best = min(RT, key=lambda q: np.mean([abs(g['m'] - g['pr'][q]) for g in E]))
    for t in (0, 2, 4, 6):
        Z = [g for g in E if abs(g['pr'][best] - g['ln']) >= t]; v = [(g['m'] > g['ln']) == (g['pr'][best] > g['ln']) for g in Z]
        print(f'  자체 모델 {best} 기준점과 {t}점↑ 차이: {sum(v)}/{len(v)} {roi(v):+.1f}% (±{se(v):.0f})')
    SWT = {(1,): SW[lg, 1], (-1,): SW[lg, -1]}
    def zone(g, a, b): return g['ln'] > 0 if abs(g['ln']) <= (a if g['ln'] > 0 else b) else g['ln'] < 0   # True = 홈 쪽
    for nm, f in {'지금 구간 룰': lambda g: zone(g, SW[lg, 1], SW[lg, -1]), '홈정배만 전환점·원정정배 늘 홈 플핸': lambda g: zone(g, SW[lg, 1], 0), '늘 플핸': lambda g: g['ln'] < 0, '늘 홈': lambda g: True}.items():
        v = [(g['m'] > g['ln']) == f(g) for g in D]; print(f'  {nm}: {sum(v)}/{len(v)} {roi(v):+.1f}% (±{se(v):.0f}) 시즌', {s: round(roi([x for x, g in zip(v, D) if g['s'] == s])) for s in sorted({g["s"] for g in D})})
    v = []
    for s in sorted({g['s'] for g in D}):
        ab = max(((a, b) for a in T for b in T), key=lambda q: sum((g['m'] > g['ln']) == zone(g, *q) for g in D if g['s'] != s)); v += [(g['m'] > g['ln']) == zone(g, *ab) for g in D if g['s'] == s]
    print(f'  구간 룰, 그 시즌 빼고 고름: {roi(v):+.1f}%')
    v = [(g['m'] > g['ln']) == (zone(g, SW[lg, 1], SW[lg, -1])) for g in E if (g['pr'][best] > g['ln']) == zone(g, SW[lg, 1], SW[lg, -1])]; print(f'  구간 룰 = 자체 모델 같은 쪽: {sum(v)}/{len(v)} {roi(v):+.1f}%')
    print('  정배 일반승 배당대:', ' · '.join((lambda z: f'{lo}~{hi} {len(z)}건 {100 * np.mean(z):+.1f}% (뒤 세 시즌 {100 * np.mean(y):+.1f}%)' if (y := [x for x, q in zip(z, Q) if q >= 2025]) else f'{lo}~{hi} {len(z)}건')([o * w - 1 for o, w, _ in V]) for lo, hi in ((1.01, 1.2), (1.2, 1.3), (1.3, 1.4), (1.4, 1.5), (1.5, 1.65), (1.65, 1.95)) if (V := [(min(g['oh'], g['oa']), (g['m'] > 0) == (g['oh'] <= g['oa']), g['s']) for g in D if lo <= min(g['oh'], g['oa']) < hi]) and (Q := [x[2] for x in V])))
    print('  홈 정배 일반승:', ' · '.join(f'{lo}~{hi} {len(V)}건 {100 * np.mean(V):+.1f}%' for lo, hi in ((1.01, 1.3), (1.3, 1.5), (1.5, 1.7), (1.7, 1.95)) if (V := [g['oh'] * (g['m'] > 0) - 1 for g in D if g['oh'] <= g['oa'] and lo <= g['oh'] < hi])))
sys.argv = ['scripts/kbl_flow_backtest.py', 'scripts/kbl_b365_flow.txt']
with contextlib.redirect_stdout(io.StringIO()): exec(open('scripts/kbl_flow_backtest.py').read().replace('__file__', "'scripts/kbl_flow_backtest.py'"))
V4 = lambda r: r['fav'] if r['b'] <= (4.5 if r['fav'] == 1 else 2.5) else -r['fav']
print('\n== KBL 배당 흐름 (같은 경기, 2024-12-29~)')
for t in (0, 2, 4, 6):
    Z = [r for r in R if abs(r['mv']) >= t and r['mv']]; st(f'흐름 따라 {t}%p↑', Z, F); st(f'흐름 반대 {t}%p↑', Z, lambda r: -F(r)); st('  같은 경기 구간 룰', Z, V4)
