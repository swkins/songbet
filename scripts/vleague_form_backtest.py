# V리그 추천 V5 근거 (2027-01-02 사용자 요청 — 전 경기에 배당과의 차이를 만든다). 같은 계산 = src/lib/vbForm.ts
# 모델 승률 logit = 시장 승률 logit + c1·경기력 차 + c2·풀세트 피로 차 + c3·접전 세트 차 (최근 4경기 4:3:2:1)
#  경기력 = (세트당 점수차 − 배당 예상 점수차) × 0.6 / 피로 = 직전 풀세트 뒤 2일 이하 휴식 / 접전 = 3점 차 이내 세트를 딴 수 − 잃은 수의 절반 (많이 딴 팀 = 운 → 다음에 덜 이김)
# 검증 = 각 시즌을 그 이전 시즌으로만 맞춘 계수로 (2022-23~). numpy 필요
# 쓰는 법: python3 scripts/vleague_form_backtest.py <자료.txt> — 한 줄 = 남자|시즌|날짜|id|홈|원정|홈배당|원정배당|25:20 ... (DB vb_hist_games + 이번 시즌 v_vb_form, 배당 없으면 '-')
import sys, math
from collections import defaultdict
from datetime import date
import numpy as np
W, K, HCA, MARGIN = [4, 3, 2, 1], 2.197, .185, 1.077
sg = lambda z: 1 / (1 + np.exp(-np.asarray(z, float)))
G = []
for l in open(sys.argv[1], encoding='utf-8'):
    f = l.strip().split('|')
    if len(f) < 9: continue
    S = [tuple(map(int, x.split(':'))) for x in f[8].split()]; hs = sum(x > y for x, y in S)
    G.append(dict(lg=f[0], s=int(f[1]), d=date.fromisoformat(f[2]), id=f[3], h=f[4], a=f[5], o=None if f[6] == '-' else (float(f[6]), float(f[7])), S=S, hs=hs, as_=len(S) - hs))
G.sort(key=lambda g: (g['d'], g['id']))
def wm(v): v = v[::-1][:4]; return sum(a * b for a, b in zip(W, v)) / sum(W[:len(v)])
def feats(a, b, d):
    t = lambda l: float(l[-1][1] == 5 and (d - l[-1][2]).days <= 3)
    return [.6 * (wm([x[0] for x in a]) - wm([x[0] for x in b])), t(a) - t(b), wm([x[3] for x in a]) - wm([x[3] for x in b])]
H, R = defaultdict(list), []
for g in G:
    if not g['o']: continue
    p = g['o'][1] / sum(g['o']); L = math.log(p / (1 - p)); a, b = H[g['lg'], g['s'], g['h']], H[g['lg'], g['s'], g['a']]
    if min(len(a), len(b)) >= 3: R.append((g, L, feats(a, b, g['d']), int(g['hs'] > g['as_'])))
    r = sum(x - y for x, y in g['S']) / len(g['S']) - HCA - K * L; c = sum((x > y) - .5 for x, y in g['S'] if abs(x - y) <= 3)
    a.append((r, len(g['S']), g['d'], c)); b.append((-r, len(g['S']), g['d'], -c))
def fit(R, l2):
    X = np.array([r[2] for r in R]); sd = X.std(0) if l2 else np.ones(3); X = X / sd; y = np.array([r[3] for r in R]); o = np.array([r[1] for r in R]); b = np.zeros(3)
    for _ in range(30):
        q = sg(X @ b + o); M = X.T @ (X * (q * (1 - q))[:, None]) + (l2 + 1e-9) * np.eye(3); b += np.linalg.solve(M, X.T @ (y - q) - l2 * b)
    return b / sd, np.sqrt(np.diag(np.linalg.inv(M))) / sd
b, se = fit(R, 0); print('앱에 쓰는 계수(전체)', b.round(4), 'z', (b / se).round(1))
P = []
for s in range(2023, 2028):
    c, _ = fit([r for r in R if r[0]['s'] < s], 3.); print(s, '계수', c.round(3))
    P += [(g, L, float(np.dot(c, f)), y) for g, L, f, y in R if g['s'] == s]
ll = lambda z: -np.mean([math.log(sg(v) if r[3] else 1 - sg(v)) for v, r in zip(z, P)])
print(f'로그 손실 모델 {ll([r[1]+r[2] for r in P]):.4f} · 배당 {ll([r[1] for r in P]):.4f} (낮을수록 정확)')
T = defaultdict(list)
for g, L, e, y in P:
    h = e > 0; q = float(sg(L)); d = abs(float(sg(L + e)) - q); q, w, m, o = (q, y, g['hs'] - g['as_'], g['o'][0]) if h else (1 - q, 1 - y, g['as_'] - g['hs'], g['o'][1])
    t = '강 6%p↑' if d >= .06 else '중 2~6%p' if d >= .02 else '미세 2%p 미만'; row = (q, w, 1 / (q * MARGIN), m)
    for k in (('전체',), ('전체', g['s']), ('전체', g['lg']), ('전체', '홈' if h else '원정'), ('전체', '정배' if q > .5 else '역배'), (t,), (t, '앞(~2023-24)' if g['s'] < 2025 else '뒤(2024-25~)'), (t, g['lg'])): T[k].append(row)
    if o < 1.3: T['-1.5세트', g['lg'], '홈' if h else '원정'].append((q, m >= 2, 0, m))
    elif g['lg'] == '여자' and o >= 2.1: T['+2.5세트', '2.70↑' if o >= 2.7 else '2.10~2.69'].append((q, m >= -2, 0, m))
for k, v in sorted(T.items(), key=lambda x: str(x[0])):
    u = [x for x in v if x[2] >= 1.3]
    print(' · '.join(map(str, k)), f'{len(v)}경기', f'적중 {np.mean([x[1] for x in v]):.1%}' if '세트' in k[0] else f'배당 {np.mean([x[0] for x in v]):.1%} → 실제 {np.mean([x[1] for x in v]):.1%} | 1.30↑ {len(u)}건 {np.mean([x[1]*x[2]-1 for x in u]):+.1%}')
