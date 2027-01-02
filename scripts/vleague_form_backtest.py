# V리그 '경기력' 추천 근거 (2027-01-02 사용자 요청 — 최근 세트 점수를 배당 예상과 비교, 최근 경기일수록 크게)
# 경기력 한 경기 = 세트당 점수차 − (0.185 홈 + 2.197 × logit 시장 승률)  (계수는 2021-22~2023-24로 맞춤)
# 팀 경기력 = 최근 4경기 4:3:2:1 가중 평균 × 0.6, 이번 시즌 배당 있는 3경기부터. 같은 계산 = src/lib/vbForm.ts
# 쓰는 법: python3 scripts/vleague_form_backtest.py <자료.txt> — 한 줄 = 남자|시즌|날짜|id|홈|원정|홈배당|원정배당|25:20 ... (DB vb_hist_games + 이번 시즌 v_vb_form, 배당 없으면 '-')
import sys, math
from collections import defaultdict
from datetime import date
W, SC, K, HCA = [4, 3, 2, 1], .6, 2.197, .185
sg = lambda z: 1 / (1 + math.exp(-z))
G = []
for l in open(sys.argv[1], encoding='utf-8'):
    f = l.strip().split('|')
    if len(f) < 9: continue
    S = [tuple(map(int, x.split(':'))) for x in f[8].split()]
    hs = sum(x > y for x, y in S); o = None if f[6] == '-' else (float(f[6]), float(f[7]))
    G.append(dict(w=f[0] == '여자', s=int(f[1]), d=date.fromisoformat(f[2]), h=f[4], a=f[5], o=o, S=S, hs=hs, as_=len(S) - hs))
G.sort(key=lambda g: g['d'])
def form(l):
    x = l[::-1][:4]; w = W[:len(x)]
    return sum(a * b[0] for a, b in zip(w, x)) / sum(w) * SC
def hcap(w, o, away):
    """승 대신 세트 핸디 (src/lib/vbRule.ts vbHcap)"""
    if o < 1.30: return -1.5
    if w and o >= 2.10: return 2.5
H, R = defaultdict(list), defaultdict(list)
for g in G:
    if not g['o']: continue
    p = (1 / g['o'][0]) / (1 / g['o'][0] + 1 / g['o'][1]); L = math.log(p / (1 - p))
    a, b = H[g['w'], g['s'], g['h']], H[g['w'], g['s'], g['a']]
    if min(len(a), len(b)) >= 3:
        d = form(a) - form(b); side = 1 if d > 0 else -1; lv = 2 if abs(d) >= 2 else 1 if abs(d) >= 1 else 0
        tired = lambda t: t[-1][1] == 5 and (g['d'] - t[-1][2]).days <= 3      # 풀세트 뒤 2일 이하 휴식
        me, op = (a, b) if side > 0 else (b, a)
        if lv and tired(me) and not tired(op): lv -= 1
        if not lv: side = 1
        q, o, m = (p, g['o'][0], g['hs'] - g['as_']) if side > 0 else (1 - p, g['o'][1], g['as_'] - g['hs'])
        h = hcap(g['w'], o, side < 0); fair = 1 / (q * 1.077)
        row = (q, m > 0, fair, m, h)
        per = '앞 3시즌' if g['s'] < 2025 else '뒤 2시즌' if g['s'] < 2027 else '올해'
        nm = {2: '강', 1: '약', 0: '홈 기본'}[lv]
        for k in ((nm,), (nm, per), (nm, '여' if g['w'] else '남'), (nm, '홈' if side > 0 else '원정'), ('전체', per), ('전체',)): R[k].append(row)
        if h: R['핸디', '여' if g['w'] else '남', '홈' if side > 0 else '원정', h, '2.70↑' if o >= 2.7 else '', '경기력' if lv else '기본'].append(row)
        if p and not lv: pass
        pm = (p, g['hs'] > g['as_'], 1 / (p * 1.077), g['hs'] - g['as_'], None); R['비교: 늘 홈',].append(pm); R['비교: 늘 홈', per].append(pm)
    r = sum(x - y for x, y in g['S']) / len(g['S']) - HCA - K * L
    a.append((r, len(g['S']), g['d'])); b.append((-r, len(g['S']), g['d']))
for k, v in sorted(R.items(), key=lambda x: str(x[0])):
    u = [x for x in v if x[2] >= 1.3]; n = len(v)
    print(' · '.join(map(str, k)), f'{n}경기 배당 {sum(x[0] for x in v)/n:.1%} 실제 {sum(x[1] for x in v)/n:.1%} | 승 배당 1.30↑ {len(u)}건 {sum(x[1]*x[2]-1 for x in u)/max(1,len(u)):+.1%}' + (f' | 세트 핸디 적중 {sum(x[3]>=2 if x[4]<0 else x[3]>=-2 for x in v)/n:.1%}' if k[0] == '핸디' else ''))
