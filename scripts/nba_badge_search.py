# NBA 배지 후보 찾기 (2027-01-02 사용자 요청 — 마핸/플핸 역할별 커버율 등 정밀하게)
# 실행: python3 scripts/nba_badge_search.py <nba_archive_10Y.json>   기준점 = 오픈·마감 중간, 1.91, 본전 52.4%. 2012-13~의 앞 5시즌(≤2015)에서 고르고 뒤 시즌(2016~)으로 확인
# 모든 값은 그 경기 전 이번 시즌 기록만. 결과 = 핸디 적중(정수 적특 뺌)
import sys, os, io, contextlib, collections, datetime as dt, math, random
import numpy as np
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'nba_bigline_fatigue.py')).read().split('# ── 큰 기준점')[0]
exec(src)
Q = {}   # 쿼터 점수·총점
for g in raw:
    h, a = FIX.get(str(g['home_team']), str(g['home_team'])), FIX.get(str(g['away_team']), str(g['away_team']))
    try: Q[(int(g['date']), h, a)] = [int(g[f'home_{k}']) - int(g[f'away_{k}']) for k in ('1stQtr', '2ndQtr', '3rdQtr', '4thQtr')] + [g.get('close_over_under'), g.get('open_over_under')]
    except Exception: pass
T = collections.defaultdict(list)   # (시즌, 팀) → 지난 경기
ROW = []
WP = lambda v: sum(x['m'] > 0 for x in v) / len(v) if v else .5
def cov(v, k=None, mn=1):   # 커버율·경기수
    v = [x['m'] + x['c'] for x in v if x['c'] is not None and x['m'] + x['c'] != 0]
    if k: v = v[-k:]
    return sum(x > 0 for x in v) / len(v) if len(v) >= (k or mn) else None
def avgerr(v, k):
    v = [x['m'] + x['c'] for x in v if x['c'] is not None][-k:]
    return sum(v) / k if len(v) == k else None
def strk(v, f):
    n = 0; s0 = None
    for x in reversed(v):
        s = f(x)
        if s is None: break
        if s0 is None: s0 = s
        if s != s0: break
        n += 1
    return n if s0 else -n
HOLD = {2025, 2026} if os.environ.get('HOLD') else set()   # HOLD=<json> : 2025-26(사용자 시트)·이번 시즌 — 고르는 데 안 쓴 확인용 [{s,d,h,a,hs,as_,os_,cs}]
if HOLD:
    games += [dict(g, d=dt.date.fromisoformat(g['d']), ot=False) for g in json.load(open(os.environ['HOLD']))]; games.sort(key=lambda x: x['d'])
NEXT = collections.defaultdict(list)
for g in games:
    NEXT[g['s'], g['h']].append((g['d'], g['a'], 1)); NEXT[g['s'], g['a']].append((g['d'], g['h'], 0))
def feat(g, t, o, home, c, tot):
    v = T[g['s'], t]; f = {}
    if not v: return None
    fav = c < 0; L = v[-1]; n = len(v)
    role = [x for x in v if x['c'] is not None and (x['c'] < 0) == fav]; ven = [x for x in v if x['hm'] == home]; rv = [x for x in role if x['hm'] == home]
    big = lambda z: 0 if abs(z) < 4 else 1 if abs(z) < 7 else 2
    sz = [x for x in role if big(x['c']) == big(c)]
    for nm, w in (('역할', role), ('홈원정', ven), ('역할+홈원정', rv), ('전체', v), ('역할+크기', sz)):
        for k in (3, 5, 8, 10): f[f'커버 {nm} 최근{k}'] = cov(w, k)
        f[f'커버 {nm} 시즌(10↑)'] = cov(w, None, 10)
        f[f'오차 {nm} 최근5'] = avgerr(w, 5); f[f'오차 {nm} 최근10'] = avgerr(w, 10)
        f[f'연속커버 {nm}'] = strk(w, lambda x: None if x['c'] is None or x['m'] + x['c'] == 0 else x['m'] + x['c'] > 0)
    f['승률'] = WP(v) if n >= 10 else None; f['홈원정 승률'] = WP(ven) if len(ven) >= 8 else None
    f['승률 − 홈원정 승률'] = f['홈원정 승률'] - WP(v) if len(ven) >= 8 else None
    f['시즌 득실'] = sum(x['m'] for x in v) / n if n >= 10 else None
    if n >= 15:
        av = sum(x['m'] for x in v) / n
        f['운(승률−득실 기대승률)'] = WP(v) - 1 / (1 + math.exp(-av / 6.2))
        f['최근5 − 시즌'] = sum(x['m'] for x in v[-5:]) / 5 - av; f['최근10 − 시즌'] = sum(x['m'] for x in v[-10:]) / 10 - av
        f['득점 변동(표준편차)'] = float(np.std([x['m'] for x in v[-15:]]))
        cl = [x for x in v if abs(x['m']) <= 5]; f['접전(5점↓) 승률'] = WP(cl) if len(cl) >= 6 else None
        q4 = [x['q'][3] for x in v[-10:] if x['q']]; f['4쿼터 득실 최근10'] = sum(q4) / len(q4) if len(q4) == 10 else None
        q1 = [x['q'][0] for x in v[-10:] if x['q']]; f['1쿼터 득실 최근10'] = sum(q1) / len(q1) if len(q1) == 10 else None
        f['최근10 총점 − 기준'] = (lambda z: sum(z) / 10 if len(z) == 10 else None)([x['tt'] - x['tl'] for x in v[-10:] if x['tl']])
    f['직전 득실'] = L['m']; f['직전 커버 오차'] = L['m'] + L['c'] if L['c'] is not None else None; f['직전 기준점'] = L['c']
    f['기준점 변화(오늘−직전)'] = c - L['c'] if L['c'] is not None else None
    if L['q']:
        h3 = sum(L['q'][:3]); h2 = sum(L['q'][:2]); f['직전 3쿼터까지'] = h3; f['직전 4쿼터'] = L['q'][3]
        f['직전 역전패(3Q 리드→패)'] = (h3 if h3 > 0 and L['m'] < 0 else 0); f['직전 역전승(3Q 열세→승)'] = (-h3 if h3 < 0 and L['m'] > 0 else 0)
        f['직전 전반 리드 놓침'] = (h2 - L['m'] if h2 >= 5 and L['m'] < 0 else 0)
    rest = (g['d'] - L['d']).days - 1; f['휴식'] = rest
    nx = [x for x in NEXT[g['s'], t] if x[0] > g['d']][:1]
    if nx:
        f['내일 경기'] = int((nx[0][0] - g['d']).days == 1); z = T[g['s'], nx[0][1]]; f['다음 상대 승률'] = WP(z) if len(z) >= 10 else None
        if f['내일 경기']: f['내일 경기 상대 승률'] = f['다음 상대 승률']
    hh = [x for x in v if x['o'] == o]
    if hh:
        X = hh[-1]; f['이번시즌 맞대결 직전 득실'] = X['m']; f['맞대결 직전 커버 오차'] = X['m'] + X['c'] if X['c'] is not None else None; f['맞대결 득실 평균(2↑)'] = sum(x['m'] for x in hh) / len(hh) if len(hh) >= 2 else None
        f['맞대결 커버율(2↑)'] = cov(hh, None, 2); f['맞대결 기준점 대비'] = (X['m'] / 1.0 + c)
    f['홈/원정 연속'] = strk(v, lambda x: x['hm']) * (1); p4 = sum((g['d'] - x['d']).days <= 4 for x in v); f['4일내 경기'] = p4; f['7일내 경기'] = sum((g['d'] - x['d']).days <= 7 for x in v); f['14일내 경기'] = sum((g['d'] - x['d']).days <= 14 for x in v)
    f['최근5 상대 기준점 평균'] = (lambda z: sum(z) / 5 if len(z) == 5 else None)([x['c'] for x in v[-5:] if x['c'] is not None])
    f['연승연패'] = strk(v, lambda x: x['m'] > 0); f['홈원정 연승연패'] = strk(ven, lambda x: x['m'] > 0)
    here = ARENA[g['h']]; seq = [x for x in v if (g['d'] - x['d']).days <= 7]; locs = [x['loc'] for x in seq] + [g['h']]; rt = 0
    for x in reversed(v):
        if x['loc'] == t: break
        rt += 1
    f['이동km'] = km(ARENA[L['loc']], here); f['7일 이동km'] = sum(km(ARENA[p_], ARENA[q_]) for p_, q_ in zip(locs, locs[1:])); f['원정 연전'] = 0 if home else rt + 1
    f['긴 원정 뒤 첫 홈'] = rt if home and rt >= 3 else 0; f['동쪽 시차'] = here[2] - ARENA[L['loc']][2]; f['고지대 원정'] = int(not home and here[3] >= 1000)
    f['3경기 전까지 20점↑ 패'] = sum(x['m'] <= -20 for x in v[-3:]); f['3경기 안 접전'] = sum(abs(x['m']) <= 3 for x in v[-3:]); f['3경기 안 연장'] = sum(x['ot'] for x in v[-3:])
    f['3경기 안 15점↑ 승'] = sum(x['m'] >= 15 for x in v[-3:]); f['5경기 안 강팀(5↑) 상대'] = sum(x['c'] is not None and x['c'] >= 5 for x in v[-5:])
    last_big = [x['c'] for x in v[-5:] if x['c'] is not None]; f['시즌 평균 기준점 대비 오늘'] = c - sum(x['c'] for x in v if x['c'] is not None) / max(1, sum(x['c'] is not None for x in v)) if n >= 10 else None
    f['오늘 총점 기준'] = tot; f['경기수'] = n
    return f
for g in games:
    s = g['s']; q = Q.get((int(g['d'].strftime('%Y%m%d')), g['h'], g['a']))
    cs, os_ = g['cs'], g['os_']; mid = None
    if cs is not None and os_ is not None and abs(os_) < 25 and abs(cs - os_) <= 8: mid = (cs + os_) / 2
    tot = q and q[4] if q and isinstance(q[4], (int, float)) and 150 < (q[4] or 0) < 270 else None
    bad = s == 2020 or dt.date(2020, 7, 1) <= g['d'] <= dt.date(2020, 10, 30); m = g['hs'] - g['as_']
    if not bad and mid:
        fh, fa = feat(g, g['h'], g['a'], 1, mid, tot), feat(g, g['a'], g['h'], 0, -mid, tot)
        if fh and fa:
            A = dict(s=s, d=g['d'], t=g['h'], hm=1, c=mid, m=m, f=fh); B = dict(s=s, d=g['d'], t=g['a'], hm=0, c=-mid, m=-m, f=fa); A['o'], B['o'] = B, A; ROW += [A, B]
    for t, o, sg in ((g['h'], g['a'], 1), (g['a'], g['h'], -1)):
        T[s, t].append(dict(d=g['d'], o=o, hm=int(sg > 0), m=m * sg, c=None if mid is None else mid * sg, q=[x * sg for x in q[:4]] if q else None, tt=g['hs'] + g['as_'], tl=tot, ot=g['ot'], loc=g['h']))
def st(y):   # y = +1 적중 / −1 미적중
    n = len(y); p = float((y > 0).mean()) if n else 0; return n, 100 * p, 191 * p - 100, (p - .5) / (.5 / math.sqrt(n)) if n else 0
if __name__ == '__main__' and len(sys.argv) > 2 or os.environ.get('SEARCH'):
    Y = np.array([np.sign(r['m'] + r['c']) for r in ROW]); C = np.array([r['c'] for r in ROW]); HM = np.array([r['hm'] for r in ROW]); S = np.array([r['s'] for r in ROW]); E = S <= 2015; ok = Y != 0
    names = list(dict.fromkeys(k for r in ROW for k in r['f'])); g_ = lambda r, k: (lambda v: np.nan if v is None else float(v))(r['f'].get(k))
    F = {k: np.array([g_(r, k) for r in ROW]) for k in names}; idx = {id(r): i for i, r in enumerate(ROW)}; OP = np.array([idx[id(r['o'])] for r in ROW])
    D = {f'Δ{k}': F[k] - F[k][OP] for k in names}
    CX = {'전체': C != 99, '홈 마핸': (HM == 1) & (C < 0), '홈 플핸': (HM == 1) & (C > 0), '원정 마핸': (HM == 0) & (C < 0), '원정 플핸': (HM == 0) & (C > 0),
          '마핸 7↑': C <= -7, '마핸 6.5↓': (C < 0) & (C > -7), '플핸 6.5↓': (C > 0) & (C < 7), '플핸 7↑': C >= 7}
def show(nm, mk):
    a, b, t = st(Y[mk & ok & E]), st(Y[mk & ok & ~E]), st(Y[mk & ok]); ss = [st(Y[mk & ok & (S == s)]) for s in sorted(set(S))]
    print(f'{nm:<58}{t[0]:>6} {t[1]:5.1f}% {t[2]:+6.1f}%  앞 {a[2]:+6.1f} 뒤 {b[2]:+6.1f}  본전↑ {sum(x[1] > 52.4 for x in ss if x[0])}/{len(ss)}')
if os.environ.get('SEARCH') == 'role':
    for w in ('역할+홈원정', '역할', '역할+크기'):
        for cx in ('홈 마핸', '홈 플핸', '원정 마핸', '원정 플핸'):
            for k, cuts in ((5, ((-.1, .21), (.39, .61), (.79, 1.1))), (10, ((-.1, .31), (.39, .61), (.69, 1.1)))):
                for lo, hi in cuts: show(f'{cx} · {w} 최근{k} 커버 {max(lo,0):.0%}~{min(hi,1):.0%}', CX[cx] & (F[f'커버 {w} 최근{k}'] > lo) & (F[f'커버 {w} 최근{k}'] < hi))
    x = D['Δ커버 역할+홈원정 최근5']
    for lo, hi in ((.39, .5), (.59, .7), (.79, 1.1)): show(f'상대보다 역할+홈원정 최근5 커버율 {lo:.0%}↑~', (x > lo) & (x < hi))
    x = D['Δ커버 역할+홈원정 최근10']
    for lo, hi in ((.29, .45), (.45, 1.1)): show(f'상대보다 역할+홈원정 최근10 커버율 {lo:.0%}↑~', (x > lo) & (x < hi))
if os.environ.get('SEARCH') == 'all':
    rng = np.random.default_rng(7); cand = []
    for nm, x in {**F, **D}.items():
        v = ~np.isnan(x)
        for cx, cm in CX.items():
            z = x[v & cm & E]
            if len(z) < 400 or len(set(np.round(z, 4))) < 2: continue
            for q in (.05, .1, .2, .3, .7, .8, .9, .95):
                t = np.quantile(z, q); mk = v & cm & ((x <= t) if q < .5 else (x >= t)) & ok
                n = (mk & E).sum()
                if 100 <= n < .6 * (cm & v & E).sum(): cand.append((nm, cx, '≤' if q < .5 else '≥', t, mk))
    M_ = np.array([c[4] for c in cand]); print('후보 조건', len(cand))
    def zs(y): h = (y > 0).astype(float); ne = (M_ & E).sum(1); nl = (M_ & ~E).sum(1); return (M_[:, E] @ h[E] / ne - .5) * 2 * np.sqrt(ne), (M_[:, ~E] @ h[~E] / np.maximum(nl, 1) - .5) * 2 * np.sqrt(nl), nl
    M_ = M_.astype(np.float32); MB = M_ > 0
    def zs(y):
        h = (y > 0).astype(np.float32); ne = M_[:, E].sum(1); nl = np.maximum(M_[:, ~E].sum(1), 1)
        return (M_[:, E] @ h[E] / ne - .5) * 2 * np.sqrt(ne), (M_[:, ~E] @ h[~E] / nl - .5) * 2 * np.sqrt(nl), nl
    ze, zl, nl = zs(Y); print('실제: 앞 |z|≥2.5', (abs(ze) >= 2.5).sum(), '≥3', (abs(ze) >= 3).sum(), '앞뒤 같은 쪽 |z|≥2', ((abs(ze) >= 2) & (abs(zl) >= 2) & (ze * zl > 0)).sum())
    first = np.array([i < OP[i] for i in range(len(ROW))]); P = []
    for _ in range(30):   # 경기마다 결과를 동전 던지기로 바꿈 = 아무 신호도 없을 때
        f_ = rng.choice([-1, 1], len(Y)); f_ = np.where(first, f_, f_[OP]); a, b, _n = zs(Y * f_); P.append(((abs(a) >= 2.5).sum(), (abs(a) >= 3).sum(), ((abs(a) >= 2) & (abs(b) >= 2) & (a * b > 0)).sum()))
    P = np.array(P); print('우연이면 평균', P.mean(0), '상위10%', np.quantile(P, .9, axis=0))
    for z0 in (2, 2.5, 3):
        for sg in (1, -1):
            k = ze * sg >= z0; w = M_[k][:, ~E]; h = (Y[~E] * sg > 0)
            if k.sum(): print(f'앞 z{"≥" if sg > 0 else "≤−"}{z0} 조건 {k.sum()}개 → 뒤 시즌 건수가중 적중 {100 * (w @ h).sum() / w.sum():.1f}%')
    sc = np.where(ze * zl > 0, np.minimum(abs(ze), abs(zl)), 0); o = np.argsort(-sc); seen = []; print('[앞뒤 모두 강한 순, 겹치는 조건은 하나만]')
    for i in o:
        if len(seen) >= 45 or sc[i] < 1.7: break
        if any((MB[i] & MB[j]).sum() > .6 * min(MB[i].sum(), MB[j].sum()) for j in seen): continue
        seen.append(i); nm, cx, op, t, _ = cand[i]; show(f'z{ze[i]:+.1f}/{zl[i]:+.1f} {cx} · {nm} {op} {t:.3g}', MB[i])
if os.environ.get('SEARCH') == 'check':   # 후보별: 조건을 옆으로 옮겨 보기 + 2025-26 · 이번 시즌(고르는 데 안 씀)
    def chk(nm, mk):
        mk = mk & ok; q = [st(Y[mk & z]) for z in (S <= 2021, E, (S > 2015) & (S <= 2021), S == 2025, S == 2026)]; ss = [st(Y[mk & (S == s)])[1] for s in range(2011, 2022) if (mk & (S == s)).any()]
        w = lambda x: f'{round(x[0]*x[1]/100)}-{x[0]-round(x[0]*x[1]/100)} {x[1]:.0f}%' if x[0] else '-'
        print(f'{nm:<44}{q[0][0]:>5} {q[0][1]:5.1f}% {q[0][2]:+6.1f}  앞 {q[1][2]:+5.1f} 뒤 {q[2][2]:+5.1f} 시즌 {sum(x > 52.4 for x in ss)}/{len(ss)} | 25-26 {w(q[3]):<13} 26-27 {w(q[4])}')
    def grid(nm, x, cuts, cxs, op='≤'):
        print(f'── {nm}')
        for cx in cxs:
            for t in cuts: chk(f'{cx} {op}{t}', CX[cx] & ((x <= t) if op == '≤' else (x >= t)))
    all5 = ('전체', '홈 마핸', '홈 플핸', '원정 마핸', '원정 플핸'); print('── 기본'); [chk(c, CX[c]) for c in CX]
    grid('연승연패 차 (이 팀 − 상대)', D['Δ연승연패'], (-1, -3, -5, -7), all5); grid('연승연패 차', D['Δ연승연패'], (3, 6), all5, '≥')
    grid('최근10 기준점 대비 오차 차', D['Δ오차 전체 최근10'], (-3, -5.7, -8), all5); grid('역할 커버율 최근10 차', D['Δ커버 역할 최근10'], (-.19, -.29, -.39), all5)
    grid('접전 승률 차', D['Δ접전(5점↓) 승률'], (.01, -.15, -.3), all5); grid('홈원정 커버 최근8', F['커버 홈원정 최근8'], (.26, .38), all5)
    grid('운 차', D['Δ운(승률−득실 기대승률)'], (.06, .1, .14), all5, '≥'); grid('14일 경기 수 차', D['Δ14일내 경기'], (-1, -2, -3), ('전체', '마핸 6.5↓', '마핸 7↑', '플핸 6.5↓', '플핸 7↑'))
    grid('내일 경기 있음', F['내일 경기'], (1,), tuple(CX), '≥'); grid('최근5 오차', F['오차 전체 최근5'], (-6, -8.6, -11), all5); grid('기준점 변화 차', D['Δ기준점 변화(오늘−직전)'], (3, 5, 8), all5, '≥')
    grid('4쿼터 최근10', F['4쿼터 득실 최근10'], (-2.5, -3.7), ('전체', '마핸 6.5↓', '마핸 7↑', '플핸 6.5↓', '플핸 7↑'))
if os.environ.get('SEARCH') == 'add':   # 지금 배지 점수(v10)를 같은 틀로 다시 계산하고 후보를 더했을 때
    P3 = {}   # (시즌, 팀, 날짜) → 직전 경기들
    for (s, t), v in T.items():
        for i, x in enumerate(v): P3[s, t, x['d']] = v[:i]
    def old(r):
        v = P3[r['s'], r['t'], r['d']]; L = v[-1]; c = r['c']; l3 = [x for x in v[-3:] if x['c'] is not None]; T4 = lambda x: x['c'] is not None and x['c'] <= -7 and 0 < x['m'] <= 5
        t4 = sum(map(T4, l3)); wk = t4 - (T4(L) and L['ot']) >= 2 or (T4(L) and not L['ot']); sk = r['f']['연승연패']; z = {}
        z['부진반등'] = (r['f'].get('최근5 − 시즌') or 0) <= -8 and c >= 7; z['연패반등'] = sk <= -4 and 0 < c <= 3.5
        z['강팀x2'] = sum(x['c'] >= 7 and x['m'] > 0 for x in l3) >= 2; z['연장승'] = L['ot'] and L['m'] > 0; z['약팀겨우'] = wk; z['겨우이김'] = 0 < L['m'] <= 3 and not L['ot'] and not T4(L)
        z['약팀대패'] = any(x['c'] <= -7 and x['m'] <= -10 for x in l3); z['백투백'] = r['f']['휴식'] == 0
        return z
    for r in ROW: r['z'] = old(r)
    arr = lambda k: np.array([bool(r['z'][k]) for r in ROW]).astype(int)
    Z = {k: arr(k) for k in ROW[0]['z']}; plus = Z['부진반등'] + Z['연패반등']; neg = sum(Z[k] for k in Z if '반등' not in k); base = plus - neg
    ds = D['Δ연승연패']; e5 = F['오차 전체 최근5']; sk = F['연승연패']; osk = sk[OP]; away = HM == 0
    P1 = (away & (C < 0) & (ds <= -3)).astype(int); P2 = (away & (e5 <= -8.6)).astype(int)
    def chk(nm, mk):
        mk = mk & ok; q = [st(Y[mk & z]) for z in (S <= 2021, E, (S > 2015) & (S <= 2021), S == 2025, S == 2026)]; ss = [st(Y[mk & (S == s)])[1] for s in range(2011, 2022) if (mk & (S == s)).any()]
        w = lambda x: f'{round(x[0]*x[1]/100)}-{x[0]-round(x[0]*x[1]/100)} {x[2]:+.1f}' if x[0] else '-'
        print(f'{nm:<44}{q[0][0]:>6} {q[0][1]:5.1f}% {q[0][2]:+6.1f}  앞 {q[1][2]:+5.1f} 뒤 {q[2][2]:+5.1f} 시즌 {sum(x > 52.4 for x in ss)}/{len(ss)} | 25-26 {w(q[3]):<15} 26-27 {w(q[4])}')
    A_ = np.abs(C); zone = np.where(HM == 1, np.where(C < 0, C >= -6.99, False), np.where(C < 0, True, C >= 6.99))   # 동점일 때 쪽
    print('── P1 나눠 보기 (원정 정배)'); R1 = away & (C < 0)
    for a, b in ((-3, -3), (-4, -4), (-5, -6), (-99, -7)): chk(f'연승연패 차 {a}~{b}', R1 & (ds >= min(a, b)) & (ds <= max(a, b)))
    chk('홈팀 2연승↑ & 나 연패 중(1패↑)', R1 & (osk >= 2) & (sk < 0)); chk('홈팀 2연승↑ & 나 연승 중', R1 & (osk >= 2) & (sk > 0)); chk('홈팀 3연승↑', R1 & (osk >= 3)); chk('홈팀 1승 & 나 2연패↑', R1 & (osk == 1) & (sk <= -2)); chk('홈팀 연패 & 나 연패', R1 & (osk < 0) & (sk < 0))
    for lo, hi in ((-3.9, 0), (-6.9, -3.9), (-40, -6.9)): chk(f'P1 기준점 {lo}~{hi}', (P1 > 0) & (C > lo) & (C <= hi))
    chk('P1 & 겹치는 배지 없음', (P1 > 0) & (base == 0) & (base[OP] == 0))
    print('── P2 나눠 보기 (최근5 평균 기준점 미달)')
    for lo, hi in ((-7, -5), (-8.6, -7), (-10, -8.6), (-99, -10)): chk(f'원정 {lo}~{hi}', away & (e5 > lo) & (e5 <= hi)); chk(f'  홈 {lo}~{hi}', ~away & (e5 > lo) & (e5 <= hi))
    sl = Z['부진반등'] > 0; chk('P2 & 부진반등', (P2 > 0) & sl); chk('P2 & 부진반등 아님', (P2 > 0) & ~sl); chk('부진반등', sl); chk('부진반등 원정', sl & away); chk('부진반등 홈', sl & ~away)
    print('── 배지 하나씩 (고르는 데 안 쓴 시즌 포함)'); [chk(k, Z[k] > 0) for k in Z]; chk('백투백(상대는 아님)', (Z['백투백'] > 0) & (Z['백투백'][OP] == 0))
    def rule(nm, sc):
        d = sc - sc[OP]; pk = (d > 0) | ((d == 0) & zone); chk(nm + ' 전부', pk); chk('   ★★★ 2점차↑', d >= 2); chk('   ★★ 1점차', d == 1); chk('   ★ 동점', (d == 0) & zone); return pk
    print('── 추천 룰'); p0 = rule('지금 v10', base); P2x = P2 * (1 - Z['부진반등'])
    for nm, sc in (('+P1', base + P1), ('+P2', base + P2x), ('+P1+P2', base + P1 + P2x), ('연패반등 뺌', base - Z['연패반등']), ('+P1+P2−연패반등', base + P1 + P2x - Z['연패반등'])):
        p = rule(nm, sc); chk('   바뀐 경기, 새 추천 쪽', p & ~p0)
if os.environ.get('SEARCH') == 'joint':   # 지금 배지에 '더했을 때' 보탬이 되나 — 상식적으로 말이 되는 불안·호재 요소를 전부, 혼자 성적은 안 따짐
    src_ = open(os.path.abspath(__file__)).read().split("if os.environ.get('SEARCH') == 'add':")[1].split("    def chk(nm, mk):")[0]
    exec('if 1:' + src_)
    f = lambda k: np.nan_to_num(F[k], nan=0.0); fn = lambda k, d_: np.where(np.isnan(F[k]), d_, F[k]); rest = f('휴식'); fav = C < 0; home = HM == 1
    K = {  # 이름: (조건, 예상 방향 −1 불안 / +1 호재)
     '5일 3경기째(백투백 아님)': ((f('4일내 경기') >= 2) & (rest >= 1), -1), '7일 5경기째': (f('7일내 경기') >= 4, -1), '14일 9경기째↑': (f('14일내 경기') >= 8, -1),
     '원정 3연전째↑': (f('원정 연전') >= 3, -1), '원정 5연전째↑': (f('원정 연전') >= 5, -1), '긴 원정(3↑) 뒤 첫 홈': (f('긴 원정 뒤 첫 홈') >= 3, -1), '이동 2,000km↑(휴식 1일↓)': ((f('이동km') >= 2000) & (rest <= 1), -1),
     '백투백 + 800km↑': ((rest == 0) & (f('이동km') >= 800), -1), '7일 이동 5,000km↑': (f('7일 이동km') >= 5000, -1), '동쪽으로 2시간↑ 시차': ((f('동쪽 시차') >= 2) & (rest <= 1), -1), '고지대 원정': (f('고지대 원정') > 0, -1), '고지대 원정 + 백투백': ((f('고지대 원정') > 0) & (rest == 0), -1),
     '3일↑ 휴식': ((rest >= 3) & (rest < 8), 1), '상대보다 2일↑ 더 쉼': ((rest - rest[OP] >= 2) & (rest < 8), 1), '내일도 경기': (f('내일 경기') > 0, -1), '다음 상대가 강팀(60%↑)': (f('다음 상대 승률') >= .6, -1),
     '직전 20점↑ 대패': (f('직전 득실') <= -20, -1), '직전 20점↑ 대승': (f('직전 득실') >= 20, -1), '직전 역전패(3Q 8점↑ 리드)': (f('직전 역전패(3Q 리드→패)') >= 8, -1), '직전 역전승(3Q 8점↑ 열세)': (f('직전 역전승(3Q 열세→승)') >= 8, -1), '직전 연장패': (np.array([bool(P3[r['s'], r['t'], r['d']][-1]['ot'] and P3[r['s'], r['t'], r['d']][-1]['m'] < 0) for r in ROW]), -1),
     '3경기 안 20점↑ 패 2번': (f('3경기 전까지 20점↑ 패') >= 2, -1), '3경기 안 접전 2번↑': (f('3경기 안 접전') >= 2, -1), '5경기 안 강팀 4번↑': (f('5경기 안 강팀(5↑) 상대') >= 4, 1),
     '5연승↑': (f('연승연패') >= 5, -1), '3연승↑': (f('연승연패') >= 3, -1), '3연패↑': (f('연승연패') <= -3, 1), '6연패↑': (f('연승연패') <= -6, -1), '홈 5연승↑(홈 경기)': (home & (f('홈원정 연승연패') >= 5), 1), '원정 5연패↑(원정 경기)': (~home & (f('홈원정 연승연패') <= -5), -1),
     '최근 5경기 커버 5번': (fn('커버 전체 최근5', .5) > .99, -1), '최근 5경기 커버 0번': (fn('커버 전체 최근5', .5) < .01, 1), '같은 역할 최근5 커버 4↑': (fn('커버 역할+홈원정 최근5', .5) > .79, -1), '같은 역할 최근5 커버 1↓': (fn('커버 역할+홈원정 최근5', .5) < .21, 1), '같은 역할 최근10 커버 7↑': (fn('커버 역할+홈원정 최근10', .5) > .69, -1), '같은 역할 최근10 커버 3↓': (fn('커버 역할+홈원정 최근10', .5) < .31, 1),
     '최근10 기준점보다 평균 6↑ 잘함': (f('오차 전체 최근10') >= 6, -1), '최근10 기준점보다 평균 6↑ 못함': (f('오차 전체 최근10') <= -6, 1), '최근5 기준점보다 평균 8.6↑ 못함': (f('오차 전체 최근5') <= -8.6, 1), '최근5 기준점보다 평균 8.6↑ 잘함': (f('오차 전체 최근5') >= 8.6, -1), '원정 & 최근5 8.6↑ 못함': (~home & (f('오차 전체 최근5') <= -8.6), 1),
     '최근5 득실 시즌보다 8↑ 좋음': (f('최근5 − 시즌') >= 8, -1), '최근5 득실 시즌보다 8↑ 나쁨': (f('최근5 − 시즌') <= -8, 1), '운 좋은 팀(+.08↑)': (f('운(승률−득실 기대승률)') >= .08, -1), '운 나쁜 팀(−.08↓)': (f('운(승률−득실 기대승률)') <= -.08, 1), '접전 승률 70%↑': (f('접전(5점↓) 승률') >= .7, -1), '접전 승률 30%↓': (fn('접전(5점↓) 승률', .5) <= .3, 1),
     '기복 큼(표준편차 15↑)': (f('득점 변동(표준편차)') >= 15, -1), '기복 작음(10↓)': (fn('득점 변동(표준편차)', 12) <= 10, 1), '홈/원정에서 유독 약함(승률 −.15)': (f('승률 − 홈원정 승률') <= -.15, -1), '홈/원정에서 유독 강함': (f('승률 − 홈원정 승률') >= .15, 1),
     '직전 맞대결 짐(복수)': (f('이번시즌 맞대결 직전 득실') < 0, 1), '직전 맞대결 15↑ 짐': (f('이번시즌 맞대결 직전 득실') <= -15, 1), '직전 맞대결 15↑ 이김': (f('이번시즌 맞대결 직전 득실') >= 15, 1), '맞대결 2번↑ 모두 못 커버': (fn('맞대결 커버율(2↑)', .5) < .01, -1), '맞대결 2번↑ 모두 커버': (fn('맞대결 커버율(2↑)', .5) > .99, 1),
     '4쿼터 약함(최근10 −2.5↓)': (f('4쿼터 득실 최근10') <= -2.5, -1), '4쿼터 강함(+2.5↑)': (f('4쿼터 득실 최근10') >= 2.5, 1), '1쿼터 약함(−2.5↓)': (f('1쿼터 득실 최근10') <= -2.5, -1),
     '강팀(60%↑)의 작은 정배(3.5↓)': ((f('승률') >= .6) & fav & (C >= -3.9), 1), '승률 낮은 정배(50%↓)': ((fn('승률', .9) < .5) & fav, -1), '승률 높은 역배(60%↑)': ((f('승률') >= .6) & ~fav, 1),
     '원정정배 & 분위기 3↑ 나쁨': (R1_ if 'R1_' in globals() else (~home & fav & (D['Δ연승연패'] <= -3)), 1), '분위기 3↑ 나쁨(모든 경기)': (D['Δ연승연패'] <= -3, 1), '평소보다 6↑ 큰 마핸': ((f('시즌 평균 기준점 대비 오늘') <= -6) & fav, -1), '평소보다 6↑ 큰 플핸': ((f('시즌 평균 기준점 대비 오늘') >= 6) & ~fav, 1)}
    y = np.clip(np.array([r['m'] + r['c'] for r in ROW]), -20, 20) / 11.0; bd = base - base[OP]; HT = HM == 1   # 경기당 한 줄(홈), 차이로
    h_ = {}
    def coef(x, mk):   # y ~ 1 + 지금 배지 차 + 후보 차 → 후보 계수(점), t
        X_ = np.column_stack([np.ones(mk.sum()), bd[mk], x[mk]]); b, *_r = np.linalg.lstsq(X_, y[mk], rcond=None); e = y[mk] - X_ @ b; V = np.linalg.pinv(X_.T @ X_) * (e @ e) / (mk.sum() - 3); return b[2] * 11, b[2] / math.sqrt(max(V[2, 2], 1e-12))
    OLD = HT & (S <= 2021); rs = []
    for nm, (c_, sg) in K.items():
        x = c_.astype(float); dx = x - x[OP]; n = int((dx[OLD] != 0).sum())
        if n < 150: continue
        q = [coef(dx, HT & z) for z in (E, (S > 2015) & (S <= 2021), S == 2025)]; al = coef(dx, OLD); rs.append((nm, sg, n, al, q))
    print(f'{"후보 (예상 방향)":<40}{"건수":>6}  보탬(점) t    앞 / 뒤 / 25-26')
    for nm, sg, n, al, q in sorted(rs, key=lambda r: -abs(r[3][1])): print(f'{nm + (" +" if sg > 0 else " −"):<42}{n:>6}  {al[0]:+5.2f} t{al[1]:+4.1f}   {q[0][0]:+5.2f} {q[1][0]:+5.2f} {q[2][0]:+5.2f}  {"예상대로" if al[0] * sg > 0 else "반대"}{" ◎" if q[0][0] * al[0] > 0 and q[1][0] * al[0] > 0 and q[2][0] * al[0] > 0 else ""}')
    print('── 불안요소 개수가 많을수록 위험한가 (상대 대비)'); neg_ = sum(c_.astype(int) for n_, (c_, sg) in K.items() if sg < 0) + neg; dn = neg_ - neg_[OP]
    def chk(nm, mk):
        mk = mk & ok; q = [st(Y[mk & z]) for z in (S <= 2021, E, (S > 2015) & (S <= 2021), S == 2025, S == 2026)]
        w = lambda x: f'{round(x[0]*x[1]/100)}-{x[0]-round(x[0]*x[1]/100)}' if x[0] else '-'
        print(f'{nm:<40}{q[0][0]:>6} {q[0][1]:5.1f}% {q[0][2]:+6.1f}  앞 {q[1][2]:+5.1f} 뒤 {q[2][2]:+5.1f} | 25-26 {w(q[3]):<9} {q[3][2]:+5.1f} | 26-27 {w(q[4])}')
    for k in range(0, 7): chk(f'상대가 {k}개{"↑" if k == 6 else ""} 더 많음(모든 상식 불안요소)', (dn <= -k) if k == 6 else (dn == -k))
    dn0 = neg - neg[OP]
    for k in range(0, 4): chk(f'지금 디버프만: 상대가 {k}개{"↑" if k == 3 else ""} 더', (dn0 <= -3) if k == 3 else (dn0 == -k))
    print('── 합쳤을 때 (모두 1점씩, 점수 차별)'); g1 = lambda n: K[n][0].astype(int) * K[n][1]
    A1, A2 = g1('원정정배 & 분위기 3↑ 나쁨'), g1('원정 & 최근5 8.6↑ 못함') * (1 - Z['부진반등']); M3 = g1('분위기 3↑ 나쁨(모든 경기)'); RV = g1('직전 맞대결 짐(복수)'); G3 = g1('5일 3경기째(백투백 아님)'); AL = g1('고지대 원정')
    X4 = g1('접전 승률 70%↑'); CV = g1('같은 역할 최근10 커버 3↓'); KM = g1('7일 이동 5,000km↑')
    SETS = {'지금 v10': base, '+①②': base + A1 + A2, '+복수': base + RV, '+4일3경기': base + G3, '+①②+복수': base + A1 + A2 + RV, '+①②+복수+4일3경기': base + A1 + A2 + RV + G3, '+②+분위기(모든 경기)+복수+4일3경기': base + A2 + M3 + RV + G3,
            '위 + 고지대·이동·접전·커버': base + A1 + A2 + RV + G3 + AL + X4 + CV + KM, '상식 요소 전부': base + sum(c_.astype(int) * sg for n_, (c_, sg) in K.items())}
    A_ = np.abs(C); zone = np.where(HM == 1, np.where(C < 0, C >= -6.99, False), np.where(C < 0, True, C >= 6.99))
    for nm, sc in SETS.items():
        d = sc - sc[OP]; print('▶', nm); chk('  전부(동점은 구간)', (d > 0) | ((d == 0) & zone)); [chk(f'  {k}점 차', d == k) for k in (0,) if 0]; chk('  동점', (d == 0) & zone); chk('  1점 차', d == 1); chk('  2점 차', d == 2); chk('  2점 차↑', d >= 2); chk('  3점 차↑', d >= 3)
    print('── 큰 배지(v10+①②)로 쪽, 작은 배지는 보조'); SM = {n: g1(n) for n in ('직전 맞대결 짐(복수)', '5일 3경기째(백투백 아님)', '같은 역할 최근10 커버 3↓', '접전 승률 70%↑', '운 나쁜 팀(−.08↓)', '고지대 원정', '7일 이동 5,000km↑')}
    sm = sum(SM.values()); sd_ = sm - sm[OP]; B_ = base + A1 + A2; d = B_ - B_[OP]; pick = (d > 0) | ((d == 0) & zone)
    for nm, mk in (('동점', (d == 0) & zone), ('1점 차', d == 1), ('2점 차↑', d >= 2), ('전부', pick)):
        for a, z_ in (('작은 배지도 2↑ 유리', sd_ >= 2), ('작은 배지 1 유리', sd_ == 1), ('작은 배지 같음', sd_ == 0), ('작은 배지 1 불리', sd_ == -1), ('작은 배지 2↑ 불리', sd_ <= -2)): chk(f'{nm} · {a}', mk & z_)
    for w_ in (.5, .34):
        t_ = B_ + w_ * sm; e_ = t_ - t_[OP]; p_ = (e_ > .01) | ((abs(e_) <= .01) & zone); print(f'▶ 작은 배지 {w_}점씩'); chk('  전부', p_)
        for lo, hi in ((-.01, .01), (.01, .99), (.99, 1.49), (1.49, 1.99), (1.99, 99)): chk(f'  {lo:.2f}~{hi:.2f}점', p_ & (e_ > lo) & (e_ <= hi))
    print('── 하나 빼 보기(전부 유리 1↑ − 불리 1↑, 적중률 차 %p)')
    for n in [None] + list(SM):
        s2 = sm - (SM[n] if n else 0); q_ = s2 - s2[OP]; g_ = [Y[pick & ok & zz & (q_ >= 1)] for zz in (S <= 2021, S == 2025, S == 2026)]; b_ = [Y[pick & ok & zz & (q_ <= -1)] for zz in (S <= 2021, S == 2025, S == 2026)]
        print(f'{n or "그대로":<26}', *[f'{st(u)[1] - st(v)[1]:+5.1f}' for u, v in zip(g_, b_)])
    if os.environ.get('V11'):   # 지금 추천 v11 = 큰 배지로 쪽, 작은 배지 2개↑ 차이면 별 ±1 (큰 배지 2점 차↑는 늘 ★★★)
        print('── v11 별 성적'); pk = (d > 0) | ((d == 0) & zone); star = np.where(np.abs(d) >= 2, 3, np.clip(1 + np.abs(d) + (sd_ >= 2) - (sd_ <= -2), 1, 3)); chk('전부', pk); [chk('★' * k, pk & (star == k)) for k in (3, 2, 1)]
        for nm in SM: chk(nm, SM[nm] != 0)
        chk('① 분위기', A1 > 0); chk('② 저평가', A2 > 0)
    if os.environ.get('DUMP'):   # 화면(nbaNotes.ts) 계산과 맞춰 보기용: 이번 시즌 경기별 배지·추천
        KN = {'직전 맞대결 짐(복수)': 'rev', '5일 3경기째(백투백 아님)': 'd5', '같은 역할 최근10 커버 3↓': 'cov', '접전 승률 70%↑': 'clu', '운 나쁜 팀(−.08↓)': 'unl', '고지대 원정': 'alt', '7일 이동 5,000km↑': 'km'}
        pk = (d > 0) | ((d == 0) & zone); star = np.where(np.abs(d) >= 2, 3, np.clip(1 + np.abs(d) + (sd_ >= 2) - (sd_ <= -2), 1, 3)); O_ = {}
        for i, r in enumerate(ROW):
            if r['s'] != 2026: continue
            k_ = sorted([KN[n] for n in SM if SM[n][i]] + (['mood'] if A1[i] else []) + (['low5'] if A2[i] else [])); O_.setdefault(str(r['d']) + (r['t'] if r['hm'] else r['o']['t']), {}).update({'h' if r['hm'] else 'a': '+'.join(k_), **({'side': 'home' if r['hm'] else 'away', 'stars': int(star[i]), 'diff': int(abs(d[i]))} if pk[i] else {})})
        json.dump(O_, open(os.environ['DUMP'], 'w'))
