# 송모델 용병 요소 근거 (2027-01-02 사용자 요청). 결장 ②만 쓴다 = src/lib/vbForm.ts outOf · 자료 DB vb_box (supabase/vb_box.sql)
#  ① 이번 시즌 용병(외국인·아시아쿼터) 세트당 득점의 홈/원정 차이 반 × n/(n+4), 팀마다 ±CAP  ② 주공격 용병(최근 5경기 공격 시도 최다, 합 60↑)이 직전 경기에 평소의 15% 미만
# 검증 = 각 시즌을 그 이전 시즌으로만 맞춘 계수로 (2022-23~), 마감 배당·마진 7.7%·승 1.30↑. numpy 필요
# 쓰는 법: python3 scripts/vleague_import_backtest.py <경기.txt(vleague_form_backtest.py와 같은 자료)> <용병.csv>
#  용병.csv 한 줄 = 시즌코드(018),경기번호,팀(h|a),용병 득점 합,선수코드:공격 시도|… (팀 코드가 홈/원정과 안 맞는 경기는 뺌)
import sys, math, re
from collections import defaultdict
from datetime import date
import numpy as np
W, K, HCA, CAP = [4, 3, 2, 1], 2.197, .185, .65
sg = lambda z: 1 / (1 + np.exp(-np.asarray(z, float)))
I = {}
for l in open(sys.argv[2]):
    s, n, t, pt, fa = l.rstrip('\n').split(',')
    I[s, n, t] = (int(pt), {k: int(v) for k, v in (x.split(':') for x in fa.split('|') if x)})
G = []
for l in open(sys.argv[1], encoding='utf-8'):
    f = l.strip().split('|'); m = re.match(r'kovo-(\d+)-201-(\d+)-', f[3]) if len(f) > 8 else None
    if m: G.append((date.fromisoformat(f[2]), f[3], f[0], int(f[1]), f[4], f[5], None if f[6] == '-' else (float(f[6]), float(f[7])), [tuple(map(int, x.split(':'))) for x in f[8].split()], m[1], m[2]))
G.sort()
def wm(v): v = v[::-1][:4]; return sum(a * b for a, b in zip(W, v)) / sum(W[:len(v)])
def venue(l, loc):
    u, v = [p for p, _, s in l if s == loc], [p for p, _, s in l if s != loc]; n = min(len(u), len(v))
    return float(np.clip((np.mean(u) - np.mean(v)) / 2 * n / (n + 4), -CAP, CAP)) if n else 0.
def out(l):
    t = defaultdict(int)
    for _, fa, _ in l[-5:]:
        for p, v in fa.items(): t[p] += v
    if not t or max(t.values()) < 60: return 0.
    p = max(t, key=t.get); return float(l[-1][1].get(p, 0) < .15 * t[p] / len(l[-5:]))
H, F, R = defaultdict(list), defaultdict(list), []
for d, _, lg, s, h, a, o, S, sc, no in G:
    kh, ka = (lg, s, h), (lg, s, a); n = len(S); m = sum(x - y for x, y in S) / n; ih, ia = I.get((sc, no, 'h')), I.get((sc, no, 'a'))
    if o:
        p = o[1] / sum(o); L = math.log(p / (1 - p)); x, y = H[kh], H[ka]
        if ih and ia and min(len(x), len(y), len(F[kh]), len(F[ka])) >= 3:
            t = lambda q: float(q[-1][1] == 5 and (d - q[-1][2]).days <= 3)
            R.append((s, L, [.6 * (wm([q[0] for q in x]) - wm([q[0] for q in y])), t(x) - t(y), wm([q[3] for q in x]) - wm([q[3] for q in y]), out(F[kh]) - out(F[ka]), venue(F[kh], 1) - venue(F[ka], -1)], int(m and sum(u > v for u, v in S) > n / 2)))
        r = m - HCA - K * L; c = sum((u > v) - .5 for u, v in S if abs(u - v) <= 3); x.append((r, n, d, c)); y.append((-r, n, d, -c))
    if ih and ia: F[kh].append((ih[0] / n, ih[1], 1)); F[ka].append((ia[0] / n, ia[1], -1))
def fit(Q, k, l2):
    X = np.array([q[2][:k] for q in Q]); sd = X.std(0); X = X / sd; y = np.array([q[3] for q in Q]); o = np.array([q[1] for q in Q]); b = np.zeros(k)
    for _ in range(30): p = sg(X @ b + o); M = X.T @ (X * (p * (1 - p))[:, None]) + (l2 + 1e-9) * np.eye(k); b += np.linalg.solve(M, X.T @ (y - p) - l2 * b)
    return b / sd, np.sqrt(np.diag(np.linalg.inv(M))) / sd
for k, nm in ((3, '용병 없이'), (4, '직전 경기 결장만 (지금)'), (5, '결장 + 홈/원정 (2027-01-02 뺌)')):
    b, se = fit(R, k, 0); print(nm, '계수', b.round(3), 'z', (b / se).round(1)); P = []
    for s in range(2023, 2028):
        c, _ = fit([r for r in R if r[0] < s], k, 3.); P += [(r, r[1] + float(np.dot(c, r[2][:k]))) for r in R if r[0] == s]
    print('  로그 손실 %.4f' % -np.mean([math.log(sg(z) if r[3] else 1 - sg(z)) for r, z in P]))
    for t, lo, hi in (('전체', 0, 1), ('강', .06, 1), ('중', .02, .06), ('미세', 0, .02)):
        v = []
        for r, z in P:
            q, e = sg(r[1]), sg(z) - sg(r[1]); q_, w = (q, r[3]) if e > 0 else (1 - q, 1 - r[3]); od = 1 / (q_ * 1.077)
            if lo <= abs(e) < hi and od >= 1.3: v.append(w * od - 1)
        print('  ', t, len(v), '%+.1f%%' % (100 * np.mean(v)))
