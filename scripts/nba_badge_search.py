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
        T[s, t].append(dict(d=g['d'], o=o, hm=int(sg > 0), m=m * sg, c=None if mid is None else mid * sg, q=[x * sg for x in q[:4]] if q else None, tt=g['hs'] + g['as_'], tl=tot, ot=g['ot']))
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
