"""리그별 역배 +1.5(정배 1.45~1.79)·+2.5(정배 1.10~1.29) 성적 — src/data/*Games.ts (BetExplorer 평균 배당, 최근 5시즌).
2.5 오버 배당이 없어서 무 확률을 대신 씀. 적중률 식은 전 리그 합쳐 맞추고, 최소 배당(0.98/p, 최소 1.30)에 걸었다고 계산."""
import re, numpy as np
L = '''aleague austria belgium brazil bundesliga2 bundesliga championship china denmark epl eredivisie greece j1 j2 k1 k2 laliga2 laliga leagueone ligue1 ligue2 mls poland portugal saudi scotland seriea serieb superlig swiss ucl'''.split()
rows = []
for lg in L:
    s = open(f'src/data/{lg}Games.ts').read()
    g = [tuple(map(float, m)) for m in re.findall(r'\[([\d.]+),([\d.]+),(\d+),(\d+),(\d{4}),([\d.]+)\]', s)]
    last = sorted({r[4] for r in g})[-5:]
    for h, a, hg, ag, se, d in g:
        if se not in last or min(h, a, d) <= 1: continue
        t = 1/h + 1/a + 1/d; f = min(h, a)
        rows.append((lg, last.index(se), f, 1/f/t, 1/d/t, (hg-ag) if h <= a else (ag-hg)))
for line, lo, hi in ((1.5, 1.45, 1.8), (2.5, 1.10, 1.30)):
    R = [r for r in rows if lo <= r[2] < hi]
    X = np.array([[1, r[3], r[4]] for r in R]); w = np.array([r[5] < line for r in R], float)
    p = X @ np.linalg.lstsq(X, w, rcond=None)[0]
    od = np.maximum(1.30, np.ceil(98/p)/100); pr = np.where(w > 0, od-1, -1)
    lgs = np.array([r[0] for r in R]); se = np.array([r[1] for r in R])
    print(f'== +{line} 전체 {len(R)}건 적중 {w.mean()*100:.1f} 수익 {pr.mean()*100:+.1f}')
    out = []; fr = []; bk = []
    for lg in L:
        k = lgs == lg
        if k.sum() < 25: continue
        z = (w[k]-p[k]).sum()/np.sqrt((p[k]*(1-p[k])).sum()); a = pr[k & (se < 3)]; b = pr[k & (se >= 3)]
        out.append((pr[k].mean(), f'{lg:13}{k.sum():4d}건 {w[k].mean()*100:5.1f}% (예상 {p[k].mean()*100:.1f}) z{z:+.2f} 수익 {pr[k].mean()*100:+6.1f} 앞 {a.mean()*100:+.1f} 뒤 {b.mean()*100:+.1f} [' + '/'.join(f'{pr[k & (se == i)].mean()*100:.0f}' if (k & (se == i)).any() else '-' for i in range(5)) + ']'))
        if len(a) >= 40 and len(b) >= 25: fr.append(a.mean()); bk.append(b.mean())
    for _, o in sorted(out): print(o)
    print('앞뒤 상관', round(np.corrcoef(fr, bk)[0, 1], 2), '앞 3시즌 -5% 미만 리그의 뒤', round(100*np.mean([b for a, b in zip(fr, bk) if a < -.05]), 1), '나머지', round(100*np.mean([b for a, b in zip(fr, bk) if a >= -.05]), 1))
