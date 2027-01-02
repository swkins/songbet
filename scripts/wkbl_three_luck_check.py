# 3점슛 운이 WKBL에서도 통하나 (2027-01-02) — 배당 기록이 거의 없어 배당 대신 팀 레이팅(그때까지 경기로만) 예상과 비교. python3 scripts/wkbl_three_luck_check.py <팀 기록 txt (kr_factor_scan.py와 같음)>
#  한 팀의 실제 점수차 − 레이팅 예상을 '최근 n경기 3점 운 차'로 설명. 음수 = 3점이 잘 들어간 팀이 다음에 못함
import sys, numpy as np
from collections import defaultdict
from datetime import date
G = defaultdict(dict)
for l in open(sys.argv[1]):
    f = l.split('|'); G[f[0], f[1], *sorted((f[2], f[3]))][f[4]] = (f[2], list(map(float, f[5:18])))
for lg in ('KBL', 'WKBL'):
    Q = [(date.fromisoformat(k[1]), v['H'], v['A']) for k, v in sorted(G.items()) if k[0] == lg and len(v) == 2]; tp = sum(t[1][3] for g in Q for t in g[1:]) / sum(t[1][4] for g in Q for t in g[1:])
    for K in (.05, .1):
        for n in (1, 2, 3, 5):
            r, L, X, Y, SS = defaultdict(float), defaultdict(list), [], [], []
            for d, (h, x), (a, y) in Q:
                s = d.year + (d.month >= 9); m = x[0] - y[0]; e = (2 if lg == 'KBL' else .5) + r[s, h] - r[s, a]; A, B = L[s, h], L[s, a]
                if min(len(A), len(B)) >= 5: X.append(np.mean(A[-n:]) - np.mean(B[-n:])); Y.append(m - e); SS.append(s)
                u = 3 * ((x[3] - tp * x[4]) - (y[3] - tp * y[4])); A.append(u); B.append(-u); r[s, h] += K * (m - e); r[s, a] -= K * (m - e)
            X, Y = np.array(X), np.array(Y); Y0 = Y - Y.mean(); b = X @ Y0 / (X @ X); z = b / np.sqrt(((Y0 - b * X) ** 2).mean() / (X @ X)); print(f'{lg} 레이팅 {K} 최근 {n}경기 {len(X)}경기 계수 {b:+.3f} z {z:+.1f} 반대쪽이 예상보다 나음 {(X * Y < 0).sum()}/{len(X)}', f'운 차 표준편차 {X.std():.1f}')
