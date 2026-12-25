"""KBL·WKBL 핸디 추천 vs 정배 일반승 (2026-12-25 사용자 요청). 기준 = max(1.30, 0.98/승확률, 핸디배당×핸디확률/승확률)
확률 = 시장 + (과거 적중 − 과거 시장) × n/(n+50). 핸디 1.90·기준점은 승패 배당으로 추정. 시즌 하나씩 빼고 그 시즌에 채점.
python3 scripts/kr_win_vs_hcap_backtest.py"""
import math, os
from collections import defaultdict
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kr_rule_backtest.py')).read().split("for lg, games in G.items()")[0])
SW = {('KBL', 1): 4.5, ('KBL', -1): 2.5, ('WKBL', 1): 4.5, ('WKBL', -1): 0}; K = 50
def bk(l, b): return b if b <= 6.5 else 7.5 if b <= 8.5 else 9.5 if l == 'KBL' or b <= 10.5 else 11.5
def rows(l, k=1):
    for h, a, hs, as_, s in G[l]:
        p = (1/h) / (1/h + 1/a); f = 1 if p >= .5 else -1; q = max(p, 1-p)
        b = max(1.5, math.floor(C * k * (L(inv(q)) if p != .5 else 1)) + .5); m = (hs-as_)*f; minus = b <= SW[l, f]
        yield (f, bk(l, b)), q, min(h, a), m > 0, (m > b) == minus, s
def fit(R):
    D = defaultdict(list); [D[r[0]].append(r) for r in R]
    return {c: (len(v), sum(r[3] for r in v), sum(r[1] for r in v)/len(v), sum(r[4] for r in v)) for c, v in D.items()}
def thr(t, q, use=True, ho=1.9):
    n, w, mk, hw = t or (0, 0, 0, 0); z = n/(n+K) if use and n else 0
    pw = q + ((w/n - mk)*z if n else 0); pc = .5 + ((hw/n - .5)*z if n else 0)
    return max(1.3, .98/pw, ho*pc/pw)
if __name__ == '__main__':
    for l in ('KBL', 'WKBL'):
        for use, nm in ((False, '시장만'), (True, '과거 섞음')):
            for k in (.95, 1, 1.05):
                R = list(rows(l, k)); H = X = SH = 0; n = 0; ss = []
                for s in sorted({r[5] for r in R}):
                    T = fit([r for r in R if r[5] != s]); d = 0
                    for c, q, o, w, hit, s_ in R:
                        if s_ != s: continue
                        hp = .9 if hit else -1; H += hp
                        if o >= thr(T.get(c), q, use): wp = o-1 if w else -1; X += wp; SH += hp; n += 1; d += wp-hp
                    ss.append(round(d, 1))
                print(l, nm, k, f'전체 {len(R)} 핸디만 {100*H/len(R):+.1f}% → 섞으면 {100*(H-SH+X)/len(R):+.1f}% | 승으로 바뀐 {n}건: 승 {100*X/max(n,1):+.1f}% vs 핸디 {100*SH/max(n,1):+.1f}% | 시즌별 차이', ss)
        T = fit(rows(l))
        for c in sorted(T, key=lambda c: (-c[0], c[1])):
            n, w, mk, hw = T[c]; print(f"  {l} {'home' if c[0]>0 else 'away'} {c[1]} n{n} 정배승 {w} ({w/n:.0%}, 시장 {mk:.3f}) 핸디 {hw} ({hw/n:.0%}) 기준 {thr(T[c], mk):.2f} / 보통 정배배당 {.957/mk:.2f}")
