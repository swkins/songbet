# V리그 배구 체급: 세트당 양 vs 시도 대비 성공률 (2026-12-03 사용자 요청 — 많이 뛰고 많이 때린 선수가 유리하지 않게, 시도했을 때 성공했는지로)
# 데이터: KOVO /stat/player-records?seasonCode=017..023&gender=1|2&leagueCode=201 (시즌별 선수 누적 — 공격·서브·블로킹·디그·리시브·토스 시도/성공/실패/범실)
#   + /games/schedules?season=018..023&match=001. 받은 것을 recs.txt(쉼표 줄, ';'로 구분)·games.txt로 저장해 폴더를 인자로.
# 방법: 시즌 N 경기를 시즌 N−1 선수 체급(포지션 주전 슬롯 팀 전력)으로 예측 → LL (시즌 하나씩 빼고 계수), 팀 레이팅과 합친 것도.
#   앞 시즌(2022-23~2023-24)으로 고르고 뒤 시즌(2024-25~2026-27)으로 확인.
import math, sys, os, itertools, statistics as stt

D = sys.argv[1]
sig = lambda z: 1 / (1 + math.exp(-max(-30, min(30, z))))
COLS = 's,g,code,t,pos,gc,sc,pt,att,ats,atf,ate,st,ss,sf,bt,bs,bvb,bf,be,dt,ds,df,sett,sets,setf,rt,rs,rf,err'.split(',')
rows = []
for line in open(os.path.join(D, 'recs.txt')).read().split(';'):
    v = line.split(',')
    r = dict(zip(COLS, v))
    for k in COLS[5:]: r[k] = float(r[k] or 0)
    r['s'] = int(r['s'])
    if r['sc'] <= 0: continue
    if not any(r[k] for k in ('pt', 'att', 'st', 'dt', 'rt', 'sett', 'bt')): continue   # 감독·코치
    p = r['pos']
    if p in ('Li',): p = 'L'
    if p not in ('S', 'OH', 'OP', 'MB', 'L'):   # 은퇴 선수 등 포지션 없음 → 기록으로
        sc = r['sc']
        p = 'S' if r['sett'] / sc > 3 else 'L' if r['att'] / sc < .3 and r['rt'] / sc > 1 else 'MB' if r['bt'] / sc > 2.2 and r['rt'] / sc < .5 else 'OH' if r['rt'] / sc > 1 else 'OP'
    r['pos'] = p
    rows.append(r)

games = []
for line in open(os.path.join(D, 'games.txt')).read().split(';'):
    s, g, d, h, a, hs, as_ = line.split(',')
    if int(hs) + int(as_) == 0: continue
    games.append(dict(season=int(s), gender='1' if g == 'MALE' else '2', date=d, home=h, away=a, hs=int(hs), as_=int(as_)))
games.sort(key=lambda x: (x['gender'], x['season'], x['date']))

# ── 팀 레이팅 (volleyPredict.ts와 같은 상대 보정, 이번 시즌만) ──
def ratings():
    out = []
    for (g, s), gs in itertools.groupby(games, key=lambda x: (x['gender'], x['season'])):
        R = {}
        for x in gs:
            h, a = x['home'], x['away']
            l = .2 + (R.get(h, 0) - R.get(a, 0))
            out.append(l)
            e = (x['hs'] - x['as_']) / 3 - (2 * sig(l) - 1)
            R[h] = R.get(h, 0) + .2 * e; R[a] = R.get(a, 0) - .2 * e
    return out
RL = ratings()

# ── 능력치 ──
def safe(a, b): return a / b if b else None
def metrics(r, M):
    return _metrics(r, M)
def _metrics(r, M):
    sc = r['sc']
    if M == 'now':   # 지금 v_vb_tier: 세트당 양 + 공격 성공률·리시브 효율, 범실 세트당
        return {'pts': (r['pt'], sc), 'atk': (r['ats'], r['att']), 'srv': (r['ss'], sc), 'blk': (r['bs'], sc), 'st': (r['sets'], sc),
                'rcv': (r['rs'] - r['rf'], r['rt']), 'dig': (r['ds'], sc), 'err': (r['err'], sc)}
    # 시도 대비 (분자, 분모)
    return {'atk': (r['ats'] - r['atf'] - r['ate'], r['att']),          # 공격 효율
            'srv': (r['ss'] - r['sf'], r['st']),                          # 서브 효율 (에이스 − 범실)
            'blk': (r['bs'] + .5 * r['bvb'], r['bt']) if M != 'rate_bps' else (r['bs'], sc),   # 유효 블로킹률 / 세트당 블로킹
            'dig': (r['ds'], r['dt']),                                    # 디그 성공률
            'rcv': (r['rs'] - r['rf'], r['rt']),                          # 리시브 효율
            'set_e': (r['setf'], r['sett']),                              # 토스 범실률 (낮을수록)
            'st': (r['sets'], sc),                                        # 세트당 토스 성공 (세터 역할량)
            'err': (r['ate'] + r['sf'] + r['be'] + r['setf'], r['att'] + r['st'] + r['bt'] + r['sett'])}   # 시도 대비 범실

SK = {
    'now': {'OP': {'atk': 1, 'pts': 1, 'srv': 1, 'blk': 1, 'err': -1}, 'OH': {'atk': 1, 'pts': 1, 'srv': 1, 'blk': 1, 'rcv': 1, 'dig': 1, 'err': -1},
            'MB': {'atk': 1, 'blk': 1, 'pts': 1, 'srv': 1, 'err': -1}, 'S': {'st': 1, 'dig': 1, 'srv': 1, 'blk': 1, 'err': -1}, 'L': {'dig': 1, 'rcv': 1, 'err': -1}},
    'rate': {'OP': {'atk': 1, 'srv': 1, 'blk': 1}, 'OH': {'atk': 1, 'srv': 1, 'blk': 1, 'rcv': 1, 'dig': 1},
             'MB': {'atk': 1, 'blk': 1, 'srv': 1}, 'S': {'set_e': -1, 'st': 1, 'srv': 1, 'dig': 1}, 'L': {'dig': 1, 'rcv': 1}},
}
SK['rate_bps'] = SK['rate']

def tiers(M, K=30, prior=-.6, kA=0):
    """선수-시즌 체급 z. kA>0 이면 성공률을 시도 수로 리그 평균 쪽으로 당김 (분자+평균×kA)/(분모+kA)."""
    sk = SK[M]; out = {}
    for (g, s, pos), grp in itertools.groupby(sorted(rows, key=lambda x: (x['g'], x['s'], x['pos'])), key=lambda x: (x['g'], x['s'], x['pos'])):
        grp = list(grp); keys = sk[pos]
        vals = {k: [] for k in keys}
        raw = []
        for r in grp:
            m = metrics(r, M); raw.append(m)
        # 리그 평균 비율 (같은 포지션, 합계 기준)
        mean = {k: safe(sum(m[k][0] for m in raw), sum(m[k][1] for m in raw)) or 0 for k in keys}
        def val(m, k):
            n, d = m[k]
            if kA and k not in ('pts', 'st') and not (M == 'now' and k in ('srv', 'blk', 'dig', 'err')):
                return (n + mean[k] * kA) / (d + kA)
            return safe(n, d)
        V = [{k: val(m, k) for k in keys} for m in raw]
        ref = [i for i, r in enumerate(grp) if r['sc'] >= 8]
        Z = {}
        for k in keys:
            xs = [V[i][k] for i in ref if V[i][k] is not None]
            Z[k] = (stt.mean(xs), stt.pstdev(xs) or 1) if len(xs) >= 3 else (0, 1)
        for r, v in zip(grp, V):
            zs = []; ws = []
            for k, d in keys.items():
                if v[k] is None: continue
                z = max(-3, min(3, d * (v[k] - Z[k][0]) / Z[k][1])); w = .5 if k == 'err' else 1
                zs.append(z * w); ws.append(w)
            if not ws: continue
            zz = sum(zs) / sum(ws); n = r['sc']
            t = zz * n / (n + K) + prior * K / (n + K) if K else zz
            out[(r['code'], r['s'])] = (t, r)
    return out

SLOTS = [('S', 1, 1.25), ('OP', 1, 1.25), ('OH', 2, 1.0), ('MB', 2, 0.8), ('L', 1, 0.6)]
def strength(members, f):
    slots = []
    for pos, n, w in SLOTS:
        c = sorted([f(m) for m in members if m['pos'] == pos], reverse=True)[:n]
        c += [-1.0] * (n - len(c))
        slots.append((sum(c) / n, w * n))
    mean = sum(v * w for v, w in slots) / sum(w for _, w in slots)
    return mean - .5 * sum(w * max(0, mean - v) for v, w in slots) / sum(w for _, w in slots)

def evaluate(T):
    roster = {}
    for r in rows: roster.setdefault((r['g'], r['s'], r['t']), []).append(r)
    X = []
    for x, rl in zip(games, RL):
        s = x['season']
        mh, ma = roster.get((x['gender'], s, x['home'])), roster.get((x['gender'], s, x['away']))
        if not mh or not ma: continue
        f = lambda r: T[(r['code'], s - 1)][0] if (r['code'], s - 1) in T else -.6   # 지난 시즌 기록 없음 = 새 선수 출발점
        X.append((s, strength(mh, f) - strength(ma, f), rl, 1 if x['hs'] > x['as_'] else 0))
    return X

def ll(xs, k, base):
    return -sum(math.log(max(1e-9, sig(base(x) + k * x[1]) if x[3] else 1 - sig(base(x) + k * x[1]))) for x in xs) / len(xs)

def fit_eval(X, use_rate, TR, TE):
    base = (lambda x: x[2]) if use_rate else None
    best = None
    for h in ([0] if use_rate else [0, .1, .2, .3]):
        b = base or (lambda x, h=h: h)
        for k in [i * .05 for i in range(0, 61)]:
            v = ll([x for x in X if x[0] in TR], k, b)
            if best is None or v < best[0]: best = (v, k, b)
    v, k, b = best
    te = [x for x in X if x[0] in TE]
    return ll(te, k, b), k, len(te)

if __name__ == '__main__':
    TR, TE = {19, 20}, {21, 22, 23}
    print('선수-시즌', len(rows), '경기', len(games))
    Xr = [(x['season'], 0, l, 1 if x['hs'] > x['as_'] else 0) for x, l in zip(games, RL)]
    print(f"{'레이팅만':34s} 뒤 LL {ll([x for x in Xr if x[0] in TE], 0, lambda x: x[2]):.4f}")
    cases = [('지금 방식 (세트당 양, K30)', 'now', 30, -.6, 0)]
    for K in (0, 10, 30):
        for kA in (0, 20, 50, 100):
            cases.append((f'성공률 K{K} 시도보정 {kA}', 'rate', K, -.6, kA))
    cases += [('성공률 + 세트당 블로킹 K10 kA50', 'rate_bps', 10, -.6, 50), ('성공률 + 세트당 블로킹 K30 kA50', 'rate_bps', 30, -.6, 50)]
    for name, M, K, pr, kA in cases:
        X = evaluate(tiers(M, K, pr, kA))
        a, ka, n = fit_eval(X, False, TR, TE); b, kb, _ = fit_eval(X, True, TR, TE)
        print(f'{name:34s} 팀 전력만 뒤 LL {a:.4f} (k {ka:.2f}) | 레이팅 + 팀 전력 {b:.4f} (k {kb:.2f}) | {n}경기')

# ── 섞기: 지금 방식에서 하나씩 성공률로 바꿔 보기 ──
def metrics_mix(r, opt):
    sc = r['sc']; m = _metrics(r, 'now')
    if 'eff' in opt: m['atk'] = (r['ats'] - r['atf'] - r['ate'], r['att'])
    if 'srv' in opt: m['srv'] = (r['ss'] - r['sf'], r['st'])
    if 'dig' in opt: m['dig'] = (r['ds'], r['dt'])
    if 'err' in opt: m['err'] = (r['ate'] + r['sf'] + r['be'] + r['setf'], r['att'] + r['st'] + r['bt'] + r['sett'])
    if 'set' in opt: m['set_e'] = (r['setf'], r['sett'])
    if 'nopts' in opt: m.pop('pts')
    return m
if __name__ == '__main__':
    print('--- 지금 방식에서 바꿔 보기 (K30) ---')
    for opt in [(), ('eff',), ('srv',), ('dig',), ('err',), ('eff', 'srv'), ('eff', 'srv', 'dig'), ('eff', 'srv', 'dig', 'err'), ('nopts',), ('eff', 'nopts'), ('eff', 'srv', 'nopts'), ('eff', 'nopts', 'err')]:
        globals()['metrics'] = lambda r, M, opt=opt: metrics_mix(r, opt) if M == 'mix' else _metrics(r, M)
        sk = {p: dict(v) for p, v in SK['now'].items()}
        if 'nopts' in opt:
            for p in sk: sk[p].pop('pts', None)
        if 'set' in opt: sk['S']['set_e'] = -1
        SK['mix'] = sk
        X = evaluate(tiers('mix', 30, -.6, 0))
        a, ka, n = fit_eval(X, False, TR, TE); b, kb, _ = fit_eval(X, True, TR, TE)
        print(f"{'+'.join(opt) or '지금 그대로':34s} 팀 전력만 뒤 LL {a:.4f} | 레이팅 + 팀 전력 {b:.4f}")
