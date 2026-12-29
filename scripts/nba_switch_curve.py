# NBA 마핸 적중률 ~ 핸디 크기 직선(로지스틱)과 50% 교차점, 시즌 부트스트랩 (2026-12-29 사용자 요청). 실행: python3 -I scripts/nba_switch_curve.py <nba_archive_10Y.json>
import json, sys, math, random
R = []
for g in json.load(open(sys.argv[1])):
    try: m = int(g['home_final']) - int(g['away_final']); c = float(g['home_close_spread'])
    except Exception: continue
    if not 1 <= abs(c) < 25: continue
    f = 1 if c < 0 else -1; v = m * f - abs(c)
    if v: R.append((g['season'], f, min(abs(c), 18), v > 0))
def agg(q):
    d = {}
    for s, f, z, w in q: n = d.setdefault(z, [0, 0]); n[0] += 1; n[1] += w
    return d
def fit(d):
    a = b = 0
    for _ in range(12):
        g0 = g1 = h0 = h1 = h2 = 0
        for z, (n, w) in d.items():
            x = z - 7; p = 1 / (1 + math.exp(-a - b * x)); e = w - n * p; v = n * p * (1 - p)
            g0 += e; g1 += e * x; h0 += v; h1 += v * x; h2 += v * x * x
        D = h0 * h2 - h1 * h1; a += (h2 * g0 - h1 * g1) / D; b += (h0 * g1 - h1 * g0) / D
    return a, b, b / math.sqrt(h0 / D)
random.seed(1); S = sorted({r[0] for r in R})
for nm, F in (('전체', R), ('홈정배', [r for r in R if r[1] > 0]), ('원정정배', [r for r in R if r[1] < 0])):
    a, b, t = fit(agg(F)); per = {s: agg([r for r in F if r[0] == s]) for s in S}; X = []; neg = 0
    for _ in range(1000):
        d = {}
        for s in random.choices(S, k=len(S)):
            for z, (n, w) in per[s].items(): u = d.setdefault(z, [0, 0]); u[0] += n; u[1] += w
        p, q, _t = fit(d); neg += q < 0
        if q < 0: X.append(7 - p / q)
    X.sort(); P = lambda z: 100 / (1 + math.exp(-a - b * (z - 7)))
    print(nm, len(F), f'교차 {7-a/b:.1f} · t {t:.2f} · 기울기 마이너스 {neg/10:.0f}% · 교차 25~75% {X[len(X)//4]:.1f}~{X[len(X)*3//4]:.1f} · 10~90% {X[len(X)//10]:.1f}~{X[len(X)*9//10]:.1f} |', ' '.join(f'{z}:{P(z):.1f}' for z in (1.5, 3.5, 5.5, 7.5, 9.5, 11.5, 14.5)))
