# V리그 배구 체급: 이번 시즌 + 예전 시즌 기록 이어받기 (2026-12-03 사용자 요청 — 국내 선수는 전 시즌부터 이어지는 게 있다, 팀이 바뀌어도·
#   재계약 용병·몇 시즌 쉬었다 돌아온 용병(비예나·아히)도 예전 V리그 기록이 있으면 가져오고 최근 것 위주로)
# 데이터: KOVO /stat/player-records?seasonCode=&gender=1|2&leagueCode=201[&round=1..6] — 시즌 전체(012~023)·라운드별(018~022)
#   recs2.txt: s,g,r(0=시즌 전체),code,t,pos,fr(안 씀),gc,sc,pt,att,ats,atf,ate,st,ss,sf,bt,bs,bvb,bf,be,dt,ds,df,sett,sets,setf,rt,rs,rf,err
#   games2.txt: season,gender,date,home,away,hs,as,round
# 방법 (실제 쓰는 상황과 같게): 시즌 s의 R라운드 경기를 그 시즌 1~R−1라운드 누적 기록 + (이어받기면) s 이전 시즌 전체 기록으로 만든 체급으로 예측.
#   체급 z = (이번 시즌 세트 × z + Σ c × d^(시즌 차) × 그 시즌 세트 × 그 시즌 z) / (유효 세트), 그다음 지금처럼 −0.6 쪽으로 세트/(세트+30) 당김.
#   앞(2022-23·2023-24)으로 계수 k, 뒤(2024-25·2025-26)로 확인.
import math, sys, os, itertools, statistics as stt
from collections import defaultdict

D = sys.argv[1]
sig = lambda z: 1 / (1 + math.exp(-max(-30, min(30, z))))
C = 's,g,r,code,t,pos,fr,gc,sc,pt,att,ats,atf,ate,st,ss,sf,bt,bs,bvb,bf,be,dt,ds,df,sett,sets,setf,rt,rs,rf,err'.split(',')
NUM = C[7:]
full, rnd = {}, {}
FOREIGN = set(open(os.path.join(D, 'foreign.txt')).read().strip().split(','))   # 영문 대문자 이름 = 용병·아시아쿼터
POS = {}
for line in open(os.path.join(D, 'recs2.txt')).read().split(';'):
    v = dict(zip(C, line.split(',')))
    for k in NUM: v[k] = float(v[k] or 0)
    s, r = int(v['s']), int(v['r'])
    if v['pos'] in ('S', 'OH', 'OP', 'MB', 'L'): POS[v['code']] = v['pos']
    elif v['pos'] == 'Li': POS[v['code']] = 'L'
    if r == 0: full[(s, v['g'], v['code'])] = v
    else: rnd[(s, v['g'], r, v['code'])] = v

def infer(v):
    sc = v['sc'] or 1
    return 'S' if v['sett'] / sc > 3 else 'L' if v['att'] / sc < .3 and v['rt'] / sc > 1 else 'MB' if v['bt'] / sc > 2.2 and v['rt'] / sc < .5 else 'OH' if v['rt'] / sc > 1 else 'OP'
def pos_of(code, v): return POS.get(code) or infer(v)
def is_staff(v): return not any(v[k] for k in ('pt', 'att', 'st', 'dt', 'rt', 'sett', 'bt'))

def mets(v):
    sc = v['sc']
    return {'eff': (v['ats'] - v['atf'] - v['ate']) / v['att'] if v['att'] else None, 'srv': v['ss'] / sc, 'blk': v['bs'] / sc, 'st': v['sets'] / sc,
            'rcv': (v['rs'] - v['rf']) / v['rt'] if v['rt'] else None, 'dig': v['ds'] / sc, 'err': v['err'] / sc}
SK = {'OP': {'eff': 1, 'srv': 1, 'blk': 1, 'err': -1}, 'OH': {'eff': 1, 'srv': 1, 'blk': 1, 'rcv': 1, 'dig': 1, 'err': -1},
      'MB': {'eff': 1, 'blk': 1, 'srv': 1, 'err': -1}, 'S': {'st': 1, 'dig': 1, 'srv': 1, 'blk': 1, 'err': -1}, 'L': {'dig': 1, 'rcv': 1, 'err': -1}}

def zpool(pool):
    """pool: {code: v} 한 시즌(또는 그 시즌 일부) 같은 성별 → {code: (z, sets, pos)}"""
    by = defaultdict(list)
    for code, v in pool.items():
        if v['sc'] <= 0 or is_staff(v): continue
        by[pos_of(code, v)].append((code, v, mets(v)))
    out = {}
    for pos, lst in by.items():
        keys = SK[pos]; Z = {}
        for k in keys:
            xs = [m[k] for _, v, m in lst if v['sc'] >= 8 and m[k] is not None]
            Z[k] = (stt.mean(xs), stt.pstdev(xs) or 1) if len(xs) >= 3 else (0, 1)
        for code, v, m in lst:
            num = den = 0
            for k, d in keys.items():
                w = .5 if k == 'err' else 1; den += w
                if m[k] is not None: num += w * max(-3, min(3, d * (m[k] - Z[k][0]) / Z[k][1]))
            out[code] = (num / den, v['sc'], pos, v)
    return out

# 시즌 전체 z (예전 시즌용)
FULLZ = {}
for (s, g) in {(k[0], k[1]) for k in full}:
    FULLZ[(s, g)] = zpool({k[2]: v for k, v in full.items() if k[0] == s and k[1] == g})

# 이번 시즌 1~R−1 라운드 누적
def cum(s, g, R):
    acc = {}
    for r in range(1, R):
        for (s2, g2, r2, code), v in rnd.items():
            if s2 == s and g2 == g and r2 == r:
                a = acc.setdefault(code, {k: 0.0 for k in NUM} | {'t': v['t'], 'fr': v['fr'], 'pos': v['pos']})
                for k in NUM: a[k] += v[k]
                a['t'] = v['t']
    return acc
CUMZ = {}
for s in range(18, 23):
    for g in ('1', '2'):
        for R in range(2, 7):
            c = cum(s, g, R)
            CUMZ[(s, g, R)] = (zpool(c), c)

games = []
for line in open(os.path.join(D, 'games2.txt')).read().split(';'):
    s, g, d, h, a, hs, as_, R = line.split(',')
    if int(hs) + int(as_) == 0: continue
    games.append(dict(season=int(s), gender='1' if g == 'MALE' else '2', date=d, home=h, away=a, hs=int(hs), as_=int(as_), R=int(R)))
games.sort(key=lambda x: (x['gender'], x['season'], x['date']))
def ratings():
    out = []
    for (g, s), gs in itertools.groupby(games, key=lambda x: (x['gender'], x['season'])):
        R = {}
        for x in gs:
            l = .2 + R.get(x['home'], 0) - R.get(x['away'], 0); out.append(l)
            e = (x['hs'] - x['as_']) / 3 - (2 * sig(l) - 1)
            R[x['home']] = R.get(x['home'], 0) + .2 * e; R[x['away']] = R.get(x['away'], 0) - .2 * e
    return out
RL = ratings()

SLOTS = [('S', 1, 1.25), ('OP', 1, 1.25), ('OH', 2, 1.0), ('MB', 2, 0.8), ('L', 1, 0.6)]
def strength(members):
    slots = []
    for pos, n, w in SLOTS:
        c = sorted([t for p, t in members if p == pos], reverse=True)[:n]; c += [-1.0] * (n - len(c))
        slots.append((sum(c) / n, w * n))
    mean = sum(v * w for v, w in slots) / sum(w for _, w in slots)
    return mean - .5 * sum(w * max(0, mean - v) for v, w in slots) / sum(w for _, w in slots)

def tier(code, g, s, cz, c, d, frc, K=30, prior=-.6, maxback=8):
    zc, nc, pos, v = cz
    num, den = zc * nc, nc
    w0 = frc if code in FOREIGN else c
    if w0:
        for back in range(1, maxback + 1):
            h = FULLZ.get((s - back, g), {}).get(code)
            if not h: continue
            w = w0 * d ** (back - 1) * h[1]
            num += w * h[0]; den += w
    z = num / den if den else 0
    return z * den / (den + K) + prior * K / (den + K)

def evaluate(c, d, frc, K=30):
    X = []
    for x, rl in zip(games, RL):
        s, g, R = x['season'], x['gender'], x['R']
        if s < 19 or s > 22 or R < 2 or R > 6: continue
        zz, raw = CUMZ[(s, g, R)]
        teams = defaultdict(list)
        for code, cz in zz.items():
            teams[raw[code]['t']].append((cz[2], tier(code, g, s, cz, c, d, frc, K)))
        if not teams.get(x['home']) or not teams.get(x['away']): continue
        X.append((s, strength(teams[x['home']]) - strength(teams[x['away']]), rl, 1 if x['hs'] > x['as_'] else 0, R))
    return X

def ll(xs, k, use_rate): return -sum(math.log(max(1e-9, sig((x[2] if use_rate else .2) + k * x[1]) if x[3] else 1 - sig((x[2] if use_rate else .2) + k * x[1]))) for x in xs) / len(xs)
def fit(X, use_rate, TR={19, 20}, TE={21, 22}):
    tr = [x for x in X if x[0] in TR]; te = [x for x in X if x[0] in TE]
    k = min((i * .05 for i in range(0, 81)), key=lambda k: ll(tr, k, use_rate))
    early = [x for x in te if x[4] <= 3]
    return ll(te, k, use_rate), ll(early, k, use_rate), k, len(te), len(early)

if __name__ == '__main__':
    Xr = evaluate(0, .5, 0)
    print(f"레이팅만 뒤 LL {ll([x for x in Xr if x[0] in {21, 22}], 0, True):.4f}")
    cases = [('이번 시즌만 (지금)', 0, .5, 0)]
    for c in (.25, .5, 1):
        for d in (.4, .6, .8):
            cases.append((f'이어받기 c{c} d{d} 용병도', c, d, c))
    cases += [('국내만 c1 d0.8 (용병 안 함)', 1, .8, 0), ('국내 c1 d0.8 · 용병 c0.5', 1, .8, .5), ('c1.5 d0.8 용병도', 1.5, .8, 1.5), ('c1 d0.9 용병도', 1, .9, 1), ('이어받기 c0.5 d0.6 용병은 c0.25', .5, .6, .25), ('이어받기 c0.5 d0.6 용병 안 함', .5, .6, 0), ('이어받기 c1 d0.6 용병 안 함', 1, .6, 0)]
    for name, c, d, frc in cases:
        X = evaluate(c, d, frc)
        a, ae, ka, n, ne = fit(X, False); b, be, kb, _, _ = fit(X, True)
        print(f'{name:28s} 팀 전력만 {a:.4f} (2~3R {ae:.4f}) | 레이팅+팀 전력 {b:.4f} (2~3R {be:.4f}) | k {ka:.2f}/{kb:.2f} {n}경기(2~3R {ne})')
