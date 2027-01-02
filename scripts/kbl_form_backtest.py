# KBL·WKBL에 송모델 방식(최근 n경기 배당 대비 경기력)을 대 본 결과 (2027-01-02 사용자 요청, 두 번째 검토) — 실행: 저장소 맨 위에서 python3 scripts/kbl_form_backtest.py
# 경기력 = 점수차 - (퍼짐 × Φ⁻¹(배당 승률)) , 자료 kr_line_games.txt(승패 배당은 마감·북 평균). 검증 = 각 시즌을 그 이전 시즌으로만 맞춘 계수로
import math
from statistics import NormalDist
from collections import defaultdict
from datetime import date
import numpy as np
ND = NormalDist(); sg = lambda z: 1 / (1 + np.exp(-np.asarray(z, float))); SD = {'KBL': 12.2, 'WKBL': 11.0}
WS = {'1경기': [1], '2경기': [2, 1], '3경기': [3, 2, 1], '4경기 4:3:2:1': [4, 3, 2, 1], '4경기 똑같이': [1] * 4, '5경기': [5, 4, 3, 2, 1], '6경기': list(range(6, 0, -1)), '8경기': list(range(8, 0, -1)), '10경기': list(range(10, 0, -1)), '시즌 전체': [1] * 60}
def wm(v, w): v = v[::-1][:len(w)]; return sum(a * b for a, b in zip(w, v)) / sum(w[:len(v)])
def load(lg):
    G = []
    for l in open('scripts/kr_line_games.txt'):
        f = l.strip().split('|')
        if f[0] == lg: G.append((date.fromisoformat(f[1]), f[2], f[3], int(f[4]), int(f[5]), *((float(f[6]), float(f[7])) if f[6] != '-' else (None, None))))
    G.sort(key=lambda g: g[0]); H = defaultdict(list); R = []
    for d, h, a, x, y, oh, oa in G:
        s = d.year + (d.month >= 9); kh, ka = (s, h), (s, a); m = x - y
        if not oh: continue
        p = oa / (oh + oa); e = SD[lg] * ND.inv_cdf(p); A, B = H[kh], H[ka]
        if min(len(A), len(B)) >= 3:
            F = {n: wm([q[0] for q in A], w) - wm([q[0] for q in B], w) for n, w in WS.items()}
            c15 = lambda v: [max(-15, min(15, q[0])) for q in v]
            F['4경기, 15점까지만'] = wm(c15(A), [4, 3, 2, 1]) - wm(c15(B), [4, 3, 2, 1])
            F['역배로 잘한 경기 2배'] = wm([q[0] * (1 + (q[4] < .4)) for q in A], [4, 3, 2, 1]) - wm([q[0] * (1 + (q[4] < .4)) for q in B], [4, 3, 2, 1])
            F['백투백'] = float((d - A[-1][1]).days == 1) - float((d - B[-1][1]).days == 1)
            F['접전 운'] = wm([q[2] for q in A], [4, 3, 2, 1]) - wm([q[2] for q in B], [4, 3, 2, 1])
            F['승패만'] = wm([q[3] for q in A], [4, 3, 2, 1]) - wm([q[3] for q in B], [4, 3, 2, 1])
            F['장소'] = float(np.mean([q[0] for q in A if q[5]][-4:] or [0]) - np.mean([q[0] for q in B if not q[5]][-4:] or [0]))
            R.append((s, math.log(p / (1 - p)), F, int(m > 0), oh, oa, m - e))
        c = ((m > 0) - .5) if abs(m) <= 5 else 0.
        A.append((m - e, d, c, (m > 0) - p, p, True)); B.append((e - m, d, -c, (m < 0) - 1 + p, 1 - p, False))
    return G, R
def fit(X, o, y, l2):
    sd = X.std(0) + 1e-9; X = X / sd; b = np.zeros(X.shape[1])
    for _ in range(25): p = sg(X @ b + o); M = X.T @ (X * (p * (1 - p))[:, None]) + (l2 + 1e-9) * np.eye(len(b)); b += np.linalg.solve(M, X.T @ (y - p) - l2 * b)
    return b / sd, np.sqrt(np.diag(np.linalg.inv(M))) / sd
ll = lambda z, y: -np.mean(np.where(y == 1, np.log(sg(z)), np.log(1 - sg(z))))
def run(R, nm, cols):
    X = np.array([[r[2][c] for c in cols] for r in R]); S, o, y = (np.array([r[i] for r in R]) for i in (0, 1, 3)); z = np.full(len(R), np.nan)
    for s in sorted(set(S))[1:]: b, _ = fit(X[S < s], o[S < s], y[S < s], 3.); z[S == s] = o[S == s] + X[S == s] @ b
    k = ~np.isnan(z); b, se = fit(X, o, y, 0); dp = sg(z) - sg(o); out = []
    for lo, hi in ((0, 1), (.02, 1), (.04, 1)):
        v = [(r[4] if e > 0 else r[5]) * (r[3] == (e > 0)) - 1 for r, e in zip(R, dp) if not np.isnan(e) and lo <= abs(e) < hi and (r[4] if e > 0 else r[5]) >= 1.3]
        out.append(f'{len(v)}건 {100 * np.mean(v):+.1f}%' if v else '0건')
    print(f'  {nm:22s} 오차 {ll(z[k], y[k]):.4f} (배당만 {ll(o[k], y[k]):.4f}) 전체 {out[0]} · 2%p↑ {out[1]} · 4%p↑ {out[2]} | 계수 {b.round(3)} z {(b / se).round(1)}')
for lg in ('KBL', 'WKBL'):
    G, R = load(lg); print(f'\n{lg} 경기 {len(G)} 평가 {len(R)}', {s: sum(r[0] == s for r in R) for s in sorted({r[0] for r in R})})
    for n in [*WS, '4경기, 15점까지만', '역배로 잘한 경기 2배', '승패만', '장소']: run(R, n, [n])
    run(R, '4경기+백투백', ['4경기 4:3:2:1', '백투백']); run(R, '4경기+접전 운', ['4경기 4:3:2:1', '접전 운']); run(R, '4경기+백투백+접전', ['4경기 4:3:2:1', '백투백', '접전 운']); run(R, '백투백만', ['백투백'])
    f = np.array([r[2]['4경기 4:3:2:1'] for r in R]); res = np.array([r[6] for r in R]); q = np.array([float(sg(r[1])) for r in R]); y = np.array([r[3] for r in R]); S = np.array([r[0] for r in R])
    print('  최근 4경기 좋은 팀의 성적: 배당 예상 → 실제, 점수차도 배당 예상 대비')
    for lo, hi in ((0, 5), (5, 10), (10, 99)):
        k = (abs(f) >= lo) & (abs(f) < hi); t = f > 0; w, e = np.where(t, y, 1 - y)[k], np.where(t, q, 1 - q)[k]; r = (res * np.sign(f))[k]
        print(f'   {lo}~{hi}점 {k.sum()}경기 {100 * e.mean():.1f} → {100 * w.mean():.1f}% ±{50 / k.sum() ** .5:.1f} · 점수차 {r.mean():+.2f} ±{r.std() / k.sum() ** .5:.2f} · 배당 기준점 넘김 {100 * (r > 0).mean():.1f}%')
    print('  시즌별 (5점↑)', {int(s): f'{int(((S == s) & (abs(f) >= 5)).sum())}경기 {100 * (np.where(f > 0, y - q, q - y)[(S == s) & (abs(f) >= 5)]).mean():+.1f}%p' for s in sorted(set(S))})
