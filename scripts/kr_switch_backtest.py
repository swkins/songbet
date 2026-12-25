"""KBL·WKBL 마핸 → 플핸 전환점 (2026-12-25 사용자 요청): 기준점 T 이하 = 정배 마핸, T 초과 = 역배 플핸. 핸디 1.90 가정, 기준점은 승패 배당으로 추정 (kr_rule_backtest.py).
python3 scripts/kr_switch_backtest.py"""
import math, os
from collections import defaultdict
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kr_rule_backtest.py')).read().split("for lg, games in G.items()")[0])
TS = [0, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 8.5, 10.5]
def rows(lg, k):
    for h, a, hs, as_, s in G[lg]:
        p = (1/h) / (1/h + 1/a); f = 1 if p >= .5 else -1
        yield f, max(1.5, math.floor(C * k * (L(inv(max(p, 1-p))) if p != .5 else 1)) + .5), (hs - as_) * f, s
def roi(R, T): return [.9 if (m > b) == (b <= T) else -1 for _, b, m, _ in R]
for lg in ('KBL', 'WKBL'):
    for f, nm in ((1, '홈정배'), (-1, '원정정배'), (0, '합쳐서')):
        A = {k: [r for r in rows(lg, k) if f in (0, r[0])] for k in (.95, 1, 1.05)}
        print(lg, nm, len(A[1]))
        for T in TS:
            v = {k: 100 * sum(roi(A[k], T)) / len(A[k]) for k in A}; x = roi(A[1], T)
            ss = defaultdict(list); [ss[r[3]].append(q) for r, q in zip(A[1], x)]
            print(f'  마핸 {T:>4}까지 {sum(q > 0 for q in x)}/{len(x)} {100*sum(q > 0 for q in x)/len(x):.1f}% 평균 {sum(v.values())/3:+.1f} [{v[.95]:+.0f} {v[1]:+.0f} {v[1.05]:+.0f}] 시즌', ' '.join(f'{100*sum(z)/len(z):+.0f}' for _, z in sorted(ss.items())))
        # 시즌 하나씩 빼고 고른 T를 그 시즌에
        S = sorted({r[3] for r in A[1]}); pick = []; tot = n = 0
        for s in S:
            T = max(TS, key=lambda T: (round(sum(sum(roi([r for r in A[k] if r[3] != s], T)) for k in A), 6), -T)); te = [r for r in A[1] if r[3] == s]; tot += sum(roi(te, T)); n += len(te); pick.append(T)
        print('  시즌 빼고 고르면 T =', pick, f'→ 뺀 시즌 수익 {100*tot/n:+.1f}%')
