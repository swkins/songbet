# KBL·WKBL 고정 룰 근거 (2026-12-25, src/lib/krRule.ts) — 기준점 칸 × 홈정배/원정정배마다 플핸·마핸·정배 승·역배 승
#  KBL = src/data/kblGames.ts (5시즌, BetExplorer 평균 배당) · WKBL = scripts/wkbl_games.json (2021-22~2024-25, Oddsportal 배당 [홈,원정,홈점수,원정점수,시즌] — 2025-26은 북마다 홈/원정이 뒤집혀 못 씀)
#  과거 핸디 기준점 기록이 없어 승패 배당으로 추정: 이번 시즌 피나클 NBA '기준점-승률' 곡선 모양 × C (KBL·WKBL 피나클 쌍에 맞춘 0.912), ±5% 흔들어 같이 본다
import re, math, json
from statistics import NormalDist
inv = NormalDist().inv_cdf; C = 0.912
NBA = [(1,.5059),(1.5,.5252),(2,.5459),(2.5,.5599),(3,.578),(3.5,.5892),(4,.6036),(4.5,.6208),(5,.6401),(5.5,.6481),(6,.675),(6.5,.6831),(7,.6929),(7.5,.7128),(8,.7229),(8.5,.7359),(9,.7489),(9.5,.759),(10,.7761),(10.5,.7857),(11,.7988),(12,.815),(13,.8231),(13.5,.836),(14,.8437),(15,.87)]
P = [(inv(p), l) for l, p in NBA]
def L(z):
    if z <= P[0][0]: return 1
    for (a, x), (b, y) in zip(P, P[1:]):
        if z <= b: return x + (y - x) * (z - a) / (b - a)
    (a, x), (b, y) = P[-6], P[-1]; return y + (y - x) / (b - a) * (z - b)
K = [tuple(map(float, m)) for m in re.findall(r'\[([\d.]+),([\d.]+),(\d+),(\d+),(\d+)\]', open('src/data/kblGames.ts').read())]
G = {'KBL': K, 'WKBL': json.load(open('scripts/wkbl_games.json'))}
for lg, games in G.items():
    D = []
    for h, a, hs, as_, s in games:
        p = (1 / h) / (1 / h + 1 / a); f = 1 if p >= .5 else -1
        D.append((L(inv(max(p, 1 - p))) if p != .5 else 1, (hs - as_) * f, f, min(h, a), max(h, a)))
    for f in (1, -1):
        for lo, hi in ((0, 1.5), (2.5, 2.5), (3.5, 3.5), (4.5, 4.5), (5.5, 5.5), (6.5, 6.5), (7.5, 8.5), (9.5, 99)):
            o = []
            for k in (.95, 1, 1.05):
                v = [(math.floor(C * k * d[0]) + .5, d) for d in D if d[2] == f]; v = [(max(b, 1.5), d) for b, d in v if lo <= max(b, 1.5) <= hi]; n = len(v)
                if not n: continue
                q = sum(d[1] < b for b, d in v) / n; r = lambda p: (p * 1.9 - 1) * 100
                o.append(f"n{n} 플핸 {q*100:.0f}% {r(q):+.0f} 마핸 {r(1-q):+.0f} 정배승 {(sum(d[3]*(d[1]>0) for _, d in v)/n-1)*100:+.0f} 역배승 {(sum(d[4]*(d[1]<0) for _, d in v)/n-1)*100:+.0f}")
            print(lg, '홈정배  ' if f == 1 else '원정정배', f'{lo}~{hi}', ' | '.join(o))
