# NBA 경기 상황(연승·연패·대승·대패·복수전·다음 경기 등) × 핸디 백테스트 (2026-12-30 사용자 요청 — 백투백·피로처럼 추가할 만한 것).
# 실행: python3 scripts/nba_situation_backtest.py <nba_archive_10Y.json>
# '그 팀' 핸디 적중률(오픈·마감 중간 기준점), 50% 미만이면 상대 쪽이 유리. 앞 2011-15 / 뒤 2016-21 (버블·2020-21 제외), 수익률은 배당 1.91.
# 조건을 많이 보므로 우연히 좋은 것이 섞인다 → 같은 조건 수를 동전 던지기로 돌렸을 때와 비교 + 앞 시즌으로 고르고 뒤 시즌으로 확인.
import sys, os, random, collections, datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_b2b_spot_backtest as M
# 기준점 = 오픈과 마감의 중간 (2026-12-31 사용자 요청 — 마감에 걸지 않으므로). NBA_LINE=close|open 으로 바꿔 볼 수 있다. 중간이 정수면 적특은 뺌
LINE = os.environ.get('NBA_LINE', 'mid')
for g in M.games:
    o, c = g['os_'], g['cs']; bad_ = o is None or c is None or abs(o - c) > 12 or abs(o) >= 30 or abs(c) >= 30
    g['cs'] = None if bad_ else c if LINE == 'close' else o if LINE == 'open' else (o + c) / 2
sch = collections.defaultdict(list)
for g in M.games:
    for t, o, hm in ((g['h'], g['a'], 1), (g['a'], g['h'], 0)): sch[g['s'], t].append((g['d'], o, hm))
idx = collections.Counter(); H = collections.defaultdict(list); rows = []
def streak(v):
    if not v or not v[-1]: return 0
    k = 0
    for x in reversed(v):
        if (x > 0) == (v[-1] > 0) and x: k += 1
        else: break
    return k if v[-1] > 0 else -k
def state(s, t, o, hm, d):
    h = H[s, t]; i = idx[s, t]; nx = sch[s, t][i + 1] if i + 1 < len(sch[s, t]) else None
    w = [x['m'] for x in h]; ats = [x['m'] + x['c'] for x in h if x['c'] is not None]
    p = [x for x in h if x['o'] == o]
    loc = 0
    for x in reversed(h):
        if x['hm'] == hm: loc += 1
        else: break
    tr = 0
    for x in reversed(h):
        if x['hm']: break
        tr += 1
    wp = lambda v: sum(x > 0 for x in v) / len(v) if v else .5
    return dict(n=len(h), st=streak(w), pst=streak(w[:-1]), ast=streak(ats), w=wp(w), l10=wp(w[-10:]), L=h[-1] if h else None, P=p[-1] if p else None,
                loc=loc + 1, trip=tr, nx=nx, d=d, rest=(d - h[-1]['d']).days - 1 if h else 9, l5=sum(w[-5:]) / 5 if len(w) >= 5 else 0, av=sum(w) / len(w) if w else 0)
for g in M.games:
    s = g['s']; A, B = state(s, g['h'], g['a'], 1, g['d']), state(s, g['a'], g['h'], 0, g['d'])
    bad = s == 2020 or dt.date(2020, 7, 1) <= g['d'] <= dt.date(2020, 10, 30)
    for t, o, X, Y, hm, sg in ((g['h'], g['a'], A, B, 1, 1), (g['a'], g['h'], B, A, 0, -1)):
        if X['nx']:
            q = [x['m'] for x in H[s, X['nx'][1]]]; X['nw'] = sum(x > 0 for x in q) / len(q) if len(q) >= 10 else .5
            X['ng'] = (X['nx'][0] - g['d']).days
        else: X['nw'] = .5; X['ng'] = 9
        if not bad and g['cs'] is not None and X['n'] >= 1 and Y['n'] >= 1:
            rows.append(dict(s=s, hm=hm, m=(g['hs'] - g['as_']) * sg, c=g['cs'] * sg, X=X, Y=Y))
    for t, o, hm, sg in ((g['h'], g['a'], 1, 1), (g['a'], g['h'], 0, -1)):
        H[s, t].append(dict(m=(g['hs'] - g['as_']) * sg, c=g['cs'] * sg if g['cs'] is not None else None, o=o, hm=hm, d=g['d'], ot=g['ot'])); idx[s, t] += 1
X = lambda f: (lambda r: f(r['X']))
C = {}
for k in (2, 3, 4, 5, 7):
    C[f'{k}연승↑'] = X(lambda x, k=k: x['st'] >= k); C[f'{k}연패↑'] = X(lambda x, k=k: x['st'] <= -k)
C['딱 2연승'] = X(lambda x: x['st'] == 2); C['딱 2연패'] = X(lambda x: x['st'] == -2)
for k in (2, 3, 5): C[f'{k}연승↑ vs 상대 {k}연패↑'] = lambda r, k=k: r['X']['st'] >= k and r['Y']['st'] <= -k
C['둘 다 3연승↑ (홈팀)'] = lambda r: r['hm'] and r['X']['st'] >= 3 and r['Y']['st'] >= 3
C['둘 다 3연패↑ (홈팀)'] = lambda r: r['hm'] and r['X']['st'] <= -3 and r['Y']['st'] <= -3
C['5연승↑ 끊긴 직후'] = X(lambda x: x['pst'] >= 5 and x['st'] == -1); C['5연패↑ 끊은 직후'] = X(lambda x: x['pst'] <= -5 and x['st'] == 1)
for k in (3, 5): C[f'핸디 {k}연속 적중↑'] = X(lambda x, k=k: x['ast'] >= k); C[f'핸디 {k}연속 실패↑'] = X(lambda x, k=k: x['ast'] <= -k)
C['최근 10경기 8승↑'] = X(lambda x: x['n'] >= 10 and x['l10'] >= .8); C['최근 10경기 2승↓'] = X(lambda x: x['n'] >= 10 and x['l10'] <= .2)
C['최근 5경기 득실이 평소보다 +8↑'] = X(lambda x: x['n'] >= 15 and x['l5'] - x['av'] >= 8); C['최근 5경기 득실이 평소보다 −8↓'] = X(lambda x: x['n'] >= 15 and x['l5'] - x['av'] <= -8)
for k in (15, 20, 30): C[f'직전 {k}점↑ 대승'] = X(lambda x, k=k: x['L']['m'] >= k); C[f'직전 {k}점↑ 대패'] = X(lambda x, k=k: x['L']['m'] <= -k)
C['직전 3점↓ 아깝게 짐'] = X(lambda x: -3 <= x['L']['m'] < 0); C['직전 3점↓ 겨우 이김'] = X(lambda x: 0 < x['L']['m'] <= 3)
C['직전 7점↑ 역배로 이김'] = X(lambda x: x['L']['c'] is not None and x['L']['c'] >= 7 and x['L']['m'] > 0); C['직전 7점↑ 정배로 짐'] = X(lambda x: x['L']['c'] is not None and x['L']['c'] <= -7 and x['L']['m'] < 0)
C['복수전 (지난 맞대결 패)'] = X(lambda x: x['P'] and x['P']['m'] < 0); C['복수전 (지난 맞대결 15점↑ 패)'] = X(lambda x: x['P'] and x['P']['m'] <= -15)
C['복수전 (10일 안 다시, 패)'] = X(lambda x: x['P'] and x['P']['m'] < 0 and (x['d'] - x['P']['d']).days <= 10)
C['다음 경기 강팀(승률 65%↑) 2일 안 · 오늘 상대 약팀(40%↓)'] = lambda r: r['X']['nw'] >= .65 and r['X']['ng'] <= 2 and r['Y']['n'] >= 10 and r['Y']['w'] <= .4
C['다음 날 백투백 있음'] = X(lambda x: x['ng'] == 1)
C['홈 연전 4경기째↑'] = lambda r: r['hm'] and r['X']['loc'] >= 4; C['긴 원정(4↑) 뒤 첫 홈'] = lambda r: r['hm'] and r['X']['trip'] >= 4
C['원정 연전 마지막'] = lambda r: not r['hm'] and r['X']['loc'] >= 3 and r['X']['nx'] and r['X']['nx'][2]
C['승률 60%↑ vs 40%↓'] = lambda r: r['X']['n'] >= 15 and r['Y']['n'] >= 15 and r['X']['w'] >= .6 and r['Y']['w'] <= .4
C['5일↑ 쉼'] = X(lambda x: x['rest'] >= 5)
C['상대만 백투백'] = lambda r: r['X']['rest'] >= 1 and r['Y']['rest'] == 0
C['4연패↑ + 직전 15점↑ 대패'] = X(lambda x: x['st'] <= -4 and x['L']['m'] <= -15); C['4연승↑ + 직전 15점↑ 대승'] = X(lambda x: x['st'] >= 4 and x['L']['m'] >= 15)

Z = [('전체', lambda c: 1), ('3.5↓', lambda c: abs(c) <= 3.5), ('정배 4~6.5', lambda c: -6.5 <= c <= -4), ('역배 4~6.5', lambda c: 4 <= c <= 6.5), ('정배 7↑', lambda c: c <= -7), ('역배 7↑', lambda c: c >= 7)]
def pct(v):
    w = sum(x > 0 for x in v); l = sum(x < 0 for x in v); return w + l, (100 * w / (w + l) if w + l else 0)
cells = []
for nm, f in C.items():
    sel = [r for r in rows if f(r)]
    for zn, zf in Z:
        rs = [r for r in sel if zf(r['c'])]; v = lambda q: [r['m'] + r['c'] for r in rs if q(r)]
        n, p = pct(v(lambda r: 1)); a = pct(v(lambda r: r['s'] <= 2015)); b = pct(v(lambda r: r['s'] > 2015))
        if n < 60: continue
        base = pct([r['m'] + r['c'] for r in rows if zf(r['c'])])[1]
        side = 1 if p >= 50 else 0; pp = p if side else 100 - p
        ss = [pct(v(lambda r, s=s: r['s'] == s)) for s in sorted({r['s'] for r in rs})]
        cells.append(dict(nm=nm, z=zn, n=n, p=p, a=a, b=b, side=side, pp=pp, roi=pp * 1.91 - 100, z_=(p - 50) / (50 / n ** .5), up=sum((q[1] if side else 100 - q[1]) > 52.4 for q in ss if q[0]), ns=len(ss), base=base))
def show(c): print(f"{c['nm']:<34}{c['z']:<11}{c['n']:>5} 그 팀 {c['p']:4.1f}% (앞 {c['a'][1]:4.1f} 뒤 {c['b'][1]:4.1f}) → {'그 팀' if c['side'] else '상대 '} {c['roi']:+5.1f}% z{c['z_']:+.1f} 시즌+ {c['up']}/{c['ns']}")
print('경기', len(rows) // 2, '조건 칸', len(cells)); print('\n[전체 구간]'); [show(c) for c in cells if c['z'] == '전체']
print('\n[구간별 · 앞뒤 모두 본전(52.4%) 넘는 칸]')
sd = lambda c, k: c[k][1] if c['side'] else 100 - c[k][1]
for c in sorted(cells, key=lambda c: -abs(c['z_'])):
    if c['z'] != '전체' and min(sd(c, 'a'), sd(c, 'b')) > 52.4: show(c)
print('\n|z|≥2 칸:', sum(abs(c['z_']) >= 2 for c in cells), '/', len(cells), '(우연이면 약', round(len(cells) * .0455), ')')
# 앞 시즌에서 본전 넘은 칸 → 뒤 시즌
for th in (52.4, 54, 56):
    w = n = 0; k = 0
    for c in cells:
        x = c['a'][1]
        if c['a'][0] < 40 or max(x, 100 - x) < th: continue
        k += 1; q = c['b'][1] if x > 50 else 100 - c['b'][1]; w += q * c['b'][0] / 100; n += c['b'][0]
    print(f'앞 시즌 {th}%↑ {k}칸 → 뒤 시즌 {100*w/n:.1f}% ({n}건, 겹침 포함) 수익 {w/n*191-100:+.1f}%')
# ── 남은 후보의 기준을 바꿔 보기 (한 숫자에서만 좋으면 우연)
def lk(nm, f):
    rs = [r for r in rows if f(r)]; v = lambda q: [r['m'] + r['c'] for r in rs if q(r)]
    n, p = pct(v(lambda r: 1)); a = pct(v(lambda r: r['s'] <= 2015)); b = pct(v(lambda r: r['s'] > 2015)); ss = [pct(v(lambda r, s=s: r['s'] == s))[1] for s in sorted({r['s'] for r in rs})]
    print(f"  {nm:<40}{n:>5} {p:5.1f}% 앞 {a[1]:.1f} 뒤 {b[1]:.1f} 시즌 {' '.join(f'{x:.0f}' for x in ss)}")
sl = lambda r: r['X']['l5'] - r['X']['av']
D7 = lambda r: r['c'] >= 7
print('\n[역배 7↑ 부진 — 최근 5경기 득실 − 시즌 평균]')
for lo, hi in ((-99, -12), (-12, -10), (-10, -8), (-8, -6), (-6, -4), (-4, -2), (-2, 0), (0, 2), (2, 4), (4, 6), (6, 8), (8, 99)): lk(f'{lo}~{hi}', lambda r: D7(r) and r['X']['n'] >= 15 and lo <= sl(r) < hi)
for k in (-5, -6, -7, -8, -9, -10): lk(f'{k}↓', lambda r: D7(r) and r['X']['n'] >= 15 and sl(r) <= k)
for lo, hi in ((.5, 4), (4, 7), (7, 9), (9, 11), (11, 25)): lk(f'−8↓ · 역배 {lo}~{hi-.5}', lambda r: lo <= r['c'] < hi and r['X']['n'] >= 15 and sl(r) <= -8)
for nm, q in (('홈', 1), ('원정', 0)): lk('−8↓ · 역배 7↑ ' + nm, lambda r: D7(r) and r['X']['n'] >= 15 and sl(r) <= -8 and r['hm'] == q)
lk('−8↓ · 백투백', lambda r: D7(r) and r['X']['n'] >= 15 and sl(r) <= -8 and r['X']['rest'] == 0)
print('[역배 7↑ 연승 중 — 낮으면 정배 마핸이 유리]')
for k in (1, 2, 3, 4, 5, 6): lk(f'딱 {k}연승', lambda r: D7(r) and r['X']['st'] == k)
for k in (1, 2, 3, 4, 5, 6): lk(f'딱 {k}연패', lambda r: D7(r) and r['X']['st'] == -k)
print('[직전 7점↑ 정배로 지고 오늘 정배]')
for k in (5, 6, 7, 8, 9, 10): lk(f'직전 {k}↑ 정배 패 · 오늘 4~6.5', lambda r: -6.5 <= r['c'] <= -4 and r['X']['L']['c'] is not None and r['X']['L']['c'] <= -k and r['X']['L']['m'] < 0)
for lo, hi in ((.5, 4), (4, 7), (7, 9), (9, 25)): lk(f'직전 7↑ 정배 패 · 오늘 정배 {lo}~{hi-.5}', lambda r: lo <= -r['c'] < hi and r['X']['L']['c'] is not None and r['X']['L']['c'] <= -7 and r['X']['L']['m'] < 0)
print('[직전 접전승 — 낮을수록 상대 쪽 유리]')
for lo, hi in ((1, 2), (3, 3), (4, 5), (6, 8), (9, 12), (13, 99)): lk(f'직전 {lo}~{hi}점 차 승', lambda r: lo <= r['X']['L']['m'] <= hi)
for k in (1, 2, 3, 4, 5, 6): lk(f'직전 {k}점↓ 승', lambda r: 0 < r['X']['L']['m'] <= k)
for nm, z in Z[1:]: lk('직전 3점↓ 승 · 오늘 ' + nm, lambda r: 0 < r['X']['L']['m'] <= 3 and z(r['c']))
lk('  직전 3점↓ 승 · 연장', lambda r: 0 < r['X']['L']['m'] <= 3 and r['X']['L']['ot']); lk('  연장 아님', lambda r: 0 < r['X']['L']['m'] <= 3 and not r['X']['L']['ot'])
lk('  백투백 아님', lambda r: 0 < r['X']['L']['m'] <= 3 and r['X']['rest'] > 0); lk('  백투백', lambda r: 0 < r['X']['L']['m'] <= 3 and r['X']['rest'] == 0)
