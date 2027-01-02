# 팀 체급 점수(100점) = 배당 없이 점수차만으로 (2027-01-02 사용자 제안) — python3 scripts/kr_power_backtest.py <팀 기록 txt (kr_factor_scan.py와 같음)>
#  체급 = 이번 시즌 경기의 점수차를 상대 체급·홈 이점으로 나눈 가중 최소제곱(최근일수록 크게, 반감기 일수), 평균 쪽으로 lam경기분 당김. 예상 점수차 = 홈 이점 + 체급 차 → 기준점과 비교
import sys, math, numpy as np
from collections import defaultdict
from datetime import date
from statistics import NormalDist
ND = NormalDist(); SD = {'KBL': 12.2, 'WKBL': 11.0}; ns = {}; a0 = sys.argv[:]; sys.argv = ['x']
exec(open('scripts/kr_song_backtest.py').read().split('if __name__')[0], ns); sys.argv = a0; nm = ns['nm']
Lx = {}; exec(open('scripts/kr_rule_backtest.py').read().split('K = [tuple')[0], Lx)
def ln(p): return max(1.5, math.floor(.912 * Lx['L'](ND.inv_cdf(max(p, 1 - p, .5001)))) + .5) * (1 if p >= .5 else -1)
def load(lg):
    G = {}
    for l in open('scripts/kr_line_games.txt'):
        f = l.strip().split('|')
        if f[0] == lg: d = date.fromisoformat(f[1]); G[d, nm(f[2])] = (d, nm(f[2]), nm(f[3]), int(f[4]) - int(f[5]), *((float(f[6]), float(f[7])) if f[6] != '-' else (None, None)))
    P = defaultdict(dict)
    for l in open(a0[1]):
        f = l.split('|')
        if f[0] == lg: P[f[1], *sorted((f[2], f[3]))][f[4]] = (nm(f[2]), float(f[5]))
    for k, v in P.items():
        if len(v) == 2: d = date.fromisoformat(k[0]); G.setdefault((d, v['H'][0]), (d, v['H'][0], v['A'][0], int(v['H'][1] - v['A'][1]), None, None))
    return sorted(G.values(), key=lambda g: g[0])
def rate(Q, d, hl, lam, hca, cap):
    T = sorted({t for g in Q for t in g[1:3]}); ix = {t: i for i, t in enumerate(T)}; A = np.eye(len(T)) * lam; b = np.zeros(len(T))
    for g in Q:
        w = .5 ** ((d - g[0]).days / hl); i, j = ix[g[1]], ix[g[2]]; m = max(-cap, min(cap, g[3])) - hca; A[i, i] += w; A[j, j] += w; A[i, j] -= w; A[j, i] -= w; b[i] += w * m; b[j] -= w * m
    r = np.linalg.solve(A, b); return {t: float(r[i] - r.mean()) for t, i in ix.items()}
O = {}
for r in open('scripts/kbl_b365_flow.txt').read().strip().split(';'):
    d, *v = r.split(','); O.setdefault((d, int(float(v[0])) - int(float(v[1]))), tuple(map(float, v[2:4])))
def run(lg, G, hl, lam, cap, hca):
    S = defaultdict(list); R = []; C = {}
    for g in G:
        s = g[0].year + (g[0].month >= 9); Q = [q for q in S[s] if q[0] < g[0]]; n = lambda t: sum(t in q[1:3] for q in Q)
        if g[4] and min(n(g[1]), n(g[2])) >= 6:
            if (s, g[0]) not in C: C[s, g[0]] = rate(Q, g[0], hl, lam, hca, cap)
            r = C[s, g[0]]; p = g[5] / (g[4] + g[5]); q = O.get((str(g[0]), g[3])) if lg == 'KBL' else None
            R.append((s, g[3], hca + r[g[1]] - r[g[2]], p, ln(p), (ln(q[1] / (q[0] + q[1])) + ln(p)) / 2 if q else None, g[4], g[5]))
        S[s].append(g)
    return R
def cov(R, k, lo, hi=99):
    v = [(r[1] > r[k]) == (r[2] > r[k]) for r in R if r[k] is not None and r[1] != r[k] and lo <= abs(r[2] - r[k]) < hi]; return f'{sum(v)}/{len(v)} {100 * np.mean(v):.0f}%' if v else '-'
if __name__ == '__main__':
    for lg, hca in (('KBL', 2.5), ('WKBL', 1.5)):
        G = load(lg); print(lg, len(G))
        for hl, lam, cap in ((20, 2, 99), (40, 2, 99), (40, 2, 20), (40, 4, 99), (80, 2, 99), (999, 2, 99), (999, 4, 20)):
            R = run(lg, G, hl, lam, cap, hca); e = np.array([r[1] - r[2] for r in R]); m = np.array([r[1] - SD[lg] * ND.inv_cdf(r[3]) for r in R]); h = len(R) // 2
            print(f' 반감기 {hl}일 당김 {lam} 상한 {cap}: {len(R)}경기 오차 {abs(e).mean():.2f} (배당 {abs(m).mean():.2f}) 승자 {100 * np.mean([(r[2] > 0) == (r[1] > 0) for r in R]):.0f}% (정배 {100 * np.mean([(r[3] > .5) == (r[1] > 0) for r in R]):.0f}%) | 마감 전체 {cov(R, 4, 0)} · 2~4점 {cov(R, 4, 2, 4)} · 4점↑ {cov(R, 4, 4)} (앞 {cov(R[:h], 4, 4)} 뒤 {cov(R[h:], 4, 4)}) | 중간 전체 {cov(R, 5, 0)} · 4점↑ {cov(R, 5, 4)}')
        D = date(2027, 1, 3); Q = [g for g in G if g[0] >= date(2026, 9, 1)]
        for hl in (40, 999):
            r = rate(Q, D, hl, 2, hca, 99); print(' 지금 체급 반감기', hl, {t: (round(v, 1), round(70 + 2 * v)) for t, v in sorted(r.items(), key=lambda x: -x[1])}, len(Q))
