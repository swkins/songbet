# 송모델(배구) 틀을 KBL·WKBL에 그대로 대 본 검토 (2027-01-02 사용자 요청) — 실행: 저장소 맨 위에서 python3 scripts/kr_song_backtest.py [KBL 출전시간 txt]
#  logit 모델 = logit 배당 + a×최근 4경기(4:3:2:1) 경기력 차 + b×백투백 차 + c×접전 운 차(5점 이내 승−패) + d×주공격 외국인 직전 경기 결장 차
#  '배구 크기' = 배구 계수를 경기력 퍼짐에 맞춰 옮긴 것(경기력 표준편차 하나 = 0.18), '맞춘 값' = 이전 시즌으로 다시 맞춘 것. 출전시간 줄 = 날짜|팀|선수id:분F …(F = 외국인)
import sys, math, re
from statistics import NormalDist
from collections import defaultdict
from datetime import date
import numpy as np
ND = NormalDist(); sg = lambda z: 1 / (1 + np.exp(-np.asarray(z, float))); SD = {'KBL': 12.2, 'WKBL': 11.0}; W = [4, 3, 2, 1]
VB = np.array([.018, -.41, -.314, -.51]); nm = lambda t: t.split()[-1] if t != 'BNK 썸' and t != '대구 한국가스공사' else {'BNK 썸': 'BNK 썸', '대구 한국가스공사': '한국가스공사'}[t]
MIN = defaultdict(list)
if len(sys.argv) > 1:
    for l in open(sys.argv[1]):
        d, t, r = l.rstrip('\n').split('|'); MIN[nm(t)].append((d, {x.split(':')[0]: int(x.split(':')[1][:-1]) for x in r.split() if x.endswith('F')}))
def wm(v): v = v[::-1][:4]; return sum(a * b for a, b in zip(W, v)) / sum(W[:len(v)])
def out(t, d):
    s = d.year + (d.month >= 9); L = [m for x, m in MIN[t] if x < str(d) and int(x[:4]) + (x[5:7] >= '09') == s][-6:]
    if len(L) < 4: return 0.
    c = defaultdict(list)
    for m in L[:-1]:
        for p, v in m.items(): c[p].append(v)
    if not c: return 0.
    p = max(c, key=lambda p: sum(c[p])); return float(sum(c[p]) / len(L[:-1]) >= 18 and L[-1].get(p, 0) < 5)
def feat(A, B, d, h, a): return [wm([q[0] for q in A]) - wm([q[0] for q in B]), float((d - A[-1][1]).days == 1) - float((d - B[-1][1]).days == 1), wm([q[2] for q in A]) - wm([q[2] for q in B]), out(h, d) - out(a, d)]
def load(lg):
    H, R = defaultdict(list), []; G = []
    for l in open('scripts/kr_line_games.txt'):
        f = l.strip().split('|')
        if f[0] == lg and f[6] != '-': G.append((date.fromisoformat(f[1]), nm(f[2]), nm(f[3]), int(f[4]) - int(f[5]), float(f[6]), float(f[7])))
    G.sort(key=lambda g: g[0])
    for d, h, a, m, oh, oa in G:
        s = d.year + (d.month >= 9); p = oa / (oh + oa); e = SD[lg] * ND.inv_cdf(p); A, B = H[s, h], H[s, a]
        if min(len(A), len(B)) >= 3: R.append((s, math.log(p / (1 - p)), feat(A, B, d, h, a), int(m > 0), oh, oa, m, e))
        c = ((m > 0) - .5) * 2 if abs(m) <= 5 else 0.
        A.append((m - e, d, c / 2, a, m, e)); B.append((e - m, d, -c / 2, h, -m, -e))
    return H, R
def fit(X, o, y, l2=3.):
    sd = X.std(0) + 1e-9; X = X / sd; b = np.zeros(X.shape[1])
    for _ in range(25): p = sg(X @ b + o); M = X.T @ (X * (p * (1 - p))[:, None]) + (l2 + 1e-9) * np.eye(len(b)); b += np.linalg.solve(M, X.T @ (y - p) - l2 * b)
    return b / sd, np.sqrt(np.diag(np.linalg.inv(M))) / sd
def rep(n, R, z):
    o, y = np.array([r[1] for r in R]), np.array([r[3] for r in R]); k = ~np.isnan(z); ll = lambda q: -np.mean(np.log(np.where(y[k] == 1, sg(q[k]), 1 - sg(q[k])))); dp = sg(z) - sg(o); s = f'  {n:14s} 오차 {ll(z):.4f} (배당만 {ll(o):.4f})'
    for t, lo, hi in (('전체', 0, 1), ('강', .06, 1), ('중', .02, .06), ('미세', 0, .02)):
        v, c = [], []
        for r, e in zip(R, dp):
            if np.isnan(e) or not lo <= abs(e) < hi: continue
            h = e > 0; od = r[4] if h else r[5]; c.append((r[6] > r[7]) == h)
            if od >= 1.3: v.append(od * (r[3] == h) - 1)
        if v: s += f' · {t} {len(v)}건 승 {100 * np.mean(v):+.1f}% 핸디 {sum(c)}/{len(c)} {100 * np.mean(c):.0f}%'
    print(s)
if __name__ == '__main__':
    for lg in ('KBL', 'WKBL'):
        H, R = load(lg); X = np.array([r[2] for r in R]); S, o, y = (np.array([r[i] for r in R]) for i in (0, 1, 3)); k = 4 if lg == 'KBL' and MIN else 3
        print(f'\n{lg} {len(R)}경기, 경기력 차 표준편차 {X[:, 0].std():.1f}, 결장 표시 {int((X[:, 3] != 0).sum())}경기'); b, se = fit(X[:, :k], o, y, 0); print('  맞춘 계수', b.round(3), 'z', (b / se).round(1))
        z = np.full(len(R), np.nan)
        for s in sorted(set(S))[1:]: c, _ = fit(X[S < s][:, :3], o[S < s], y[S < s]); z[S == s] = o[S == s] + X[S == s][:, :3] @ c
        rep('맞춘 값', R, z); rep('배구 크기', R, o + X[:, :k] @ VB[:k])
        for i, n in enumerate(('경기력만', '백투백만', '접전만', '결장만')[:k]): u = np.zeros(4); u[i] = VB[i]; rep('배구 ' + n, R, np.where(X[:, i] != 0, o + X @ u, np.nan))
        for s in sorted(set(S)): q = S == s; rep(f'배구 크기 {s}', [r for r in R if r[0] == s], (o + X[:, :k] @ VB[:k])[q])
