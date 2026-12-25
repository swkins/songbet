# 배구 V2 검증 (2026-12-25): 일반승 곡선 + 포인트 언오버. 시즌 하나씩 빼고 만든 곡선으로 그 시즌에 건다.
#  자료 = krMenGames·krWomenGames (BetExplorer 평균 배당) — 배당은 사이트 마진 7.7%로 다시 맞춤. python3 scripts/vleague_v2_ml_points.py
#  포인트는 과거 사이트 기준점 기록이 없어 여기서는 안 한다 (세트별 점수는 DB vb_hist_games).
import math, re, os
R = os.path.join(os.path.dirname(__file__), '..', 'src', 'data')
G = [tuple(map(float, m)) for f in ('krMenGames.ts', 'krWomenGames.ts')
     for m in re.findall(r'\[([\d.]+),([\d.]+),(\d),(\d),(20\d\d)\]', open(os.path.join(R, f)).read())]
lv = lambda h, a: math.log(max(h, a) / min(h, a))
def fit(x, y):
    a = b = 0.0
    for _ in range(30):
        g0 = g1 = 0; h0 = 1e-9; h1 = 0; h2 = 1e-6
        for v, t in zip(x, y):
            p = 1 / (1 + math.exp(-a - b * v)); w = p * (1 - p)
            g0 += t - p; g1 += (t - p) * v; h0 += w; h1 += w * v; h2 += w * v * v
        d = h0 * h2 - h1 * h1
        a += (h2 * g0 - h1 * g1) / d; b += (h0 * g1 - h1 * g0) / d
    return a, b
C = {}
for y in range(2022, 2027):
    for hf in (True, False):
        q = [g for g in G if g[4] != y and (g[0] <= g[1]) == hf]
        C[y, hf] = fit([lv(g[0], g[1]) for g in q], [((g[2] > g[3]) == hf) for g in q])
def run(name, rule, minodds=0):
    r = []; S = {}
    for h, a, x, y, s in G:
        hf = h <= a; c = C[int(s), hf]; p = 1 / (1 + math.exp(-c[0] - c[1] * lv(h, a))); ph = p if hf else 1 - p
        home = rule(h, a, ph)
        if (h if home else a) < minodds: continue
        k = (1 / h + 1 / a) * .923; o = (h if home else a) * k
        v = o * ((x > y) == home) - 1; r.append(v); S.setdefault(int(s), []).append(v)
    print(f'{name}: {len(r)}경기 {100*sum(r)/len(r):+.1f}%', [round(100 * sum(v) / len(v)) for _, v in sorted(S.items())])
v2 = lambda h, a, ph: not (a < h and a < 1.30)
run('곡선이 원정 5%p↑ 유리할 때만 원정 + 원정 강정배', lambda h, a, ph: not ((a < h and a < 1.30) or (1 - ph) * a > ph * h + .05))
run('곡선만', lambda h, a, ph: ph * h >= (1 - ph) * a)
run('V2', v2); run('V2 (고른 배당 1.30 이상만 = 실제 추천)', v2, 1.30)
run('늘 홈', lambda h, a, ph: True); run('늘 정배', lambda h, a, ph: h <= a)
print('전체 자료 곡선', {('홈정배' if hf else '원정정배'): [round(z, 6) for z in fit([lv(g[0], g[1]) for g in G if (g[0] <= g[1]) == hf], [((g[2] > g[3]) == hf) for g in G if (g[0] <= g[1]) == hf])] for hf in (True, False)})
