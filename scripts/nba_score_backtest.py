# NBA 배지 점수 추천 백테스트 (2027-01-01) — python scripts/nba_score_backtest.py nba_archive_10Y.json
# 버프 +1 · 디버프 -1, 점수 높은 팀 핸디 (2011~21, 오픈·마감 중간 기준점). SLIM = 지금 추천(src/lib/nbaNotes.ts nbaScorePick)
import sys, io, contextlib, collections, datetime as dt
with contextlib.redirect_stdout(io.StringIO()): import nba_quality_backtest as Q
import nba_b2b_spot_backtest as M
R = Q.R
i = 0; seen = collections.Counter()
for g in M.games:   # same row order as Q
    s = g['s']; bad = s == 2020 or dt.date(2020, 7, 1) <= g['d'] <= dt.date(2020, 10, 30)
    if not bad and g['cs'] is not None and seen[s, g['h']] and seen[s, g['a']]:
        R[i]['o'] = g['os_']; R[i + 1]['o'] = -g['os_']; i += 2
    seen[s, g['h']] += 1; seen[s, g['a']] += 1
assert i == len(R)

for k, r in enumerate(R): r['opp'] = R[k ^ 1]
def stat(rs):
    v = [r['m'] + r['c'] for r in rs]; w = sum(x > 0 for x in v); n = sum(x != 0 for x in v); return n, 100 * w / n if n else 0
def line(nm, f):
    rs = [r for r in R if f(r)]; n, p = stat(rs)
    if n < 40: return print(f'{nm:<34}{n:>6} few')
    a = stat([r for r in rs if r['s'] <= 2015])[1]; b = stat([r for r in rs if r['s'] > 2015])[1]
    ss = [stat([r for r in rs if r['s'] == s]) for s in sorted({r['s'] for r in rs})]
    z = (p - 50) / (50 / n ** .5)
    print(f'{nm:<34}{n:>6} {p:5.1f}%  early {a:4.1f} late {b:4.1f}  z{z:+.1f}  seasons>50 {sum(q > 50 for _, q in ss)}/{len(ss)}  opp roi {1.91*(100-p)-100:+.1f} own {1.91*p-100:+.1f}')
X = lambda r: r['X']; L = lambda r: r['v'][-1]; ot = lambda r: bool(X(r)['L']['ot'])
sl = lambda r: X(r)['l5'] - X(r)['av']
q3 = lambda r, f: sum(x['c'] is not None and f(x) for x in r['v'][-3:])
T1 = lambda x: x['c'] >= 7 and x['m'] > 0; T2 = lambda x: x['c'] >= 7 and -5 <= x['m'] < 0
T3 = lambda x: x['c'] <= -7 and x['m'] <= -10; T4 = lambda x: x['c'] <= -7 and 0 < x['m'] <= 5
okL = lambda r, f: L(r)['c'] is not None and f(L(r))
hot = lambda r: X(r)['st'] >= 4 and r['c'] >= 7; reb = lambda r: X(r)['st'] <= -4 and 0 < r['c'] <= 3.5
S = lambda r: X(r)['n'] >= 15 and sl(r) <= -8
b = lambda *a: sum(bool(x) for x in a)
close3 = lambda r: 0 < L(r)['m'] <= 3 and not ot(r) and not okL(r, T4)
stand = lambda r: r['hm'] and X(r)['loc'] >= 3 and r['c'] <= -7
otw = lambda r: ot(r) and L(r)['m'] > 0
weakc = lambda r: q3(r, T4) - (okL(r, T4) and ot(r)) >= 2 or (okL(r, T4) and not ot(r))
slump = lambda r: S(r) and r['c'] >= 7
strong = lambda r: b(reb(r), slump(r)) - b(q3(r, T1) >= 2,   # '연승 과열'(hot)은 2027-01-01에 뺌 (넣으면 53.4%)
                                             otw(r), stand(r), weakc(r))
slim = lambda r: strong(r) - b(close3(r), q3(r, T3) >= 1, X(r)['rest'] == 0)
full = lambda r: slim(r) + b(X(r)['st'] >= 3 and not hot(r), 2 <= X(r)['rest'] <= 8, q3(r, T1) == 1, q3(r, T2) >= 1) - b(X(r)['st'] <= -3 and not reb(r))
for nm, f in (('SLIM', slim),):
    for r in R: r['sc'] = f(r)
    d = lambda r: r['sc'] - r['opp']['sc']
    print(f'== {nm}  games {len(R)//2}')
    line('diff>=1 all', lambda r: d(r) >= 1); line('  skip 7+ fav', lambda r: d(r) >= 1 and r['c'] > -7); line('  only the 7+ fav picks', lambda r: d(r) >= 1 and r['c'] <= -7)
    line('  diff=1, skip', lambda r: d(r) == 1 and r['c'] > -7); line('  diff=2, skip', lambda r: d(r) == 2 and r['c'] > -7); line('  diff>=3, skip', lambda r: d(r) >= 3 and r['c'] > -7)
    for z, q in (('home fav', lambda r: r['hm'] and r['c'] < 0), ('home dog', lambda r: r['hm'] and r['c'] > 0), ('away fav', lambda r: not r['hm'] and r['c'] < 0), ('away dog', lambda r: not r['hm'] and r['c'] > 0)):
        line(f'  skip, {z}', lambda r: d(r) >= 1 and r['c'] > -7 and q(r))
    tie = sum(d(r) == 0 for r in R) // 2; print('  tied games', tie)
print('== FAV by size')
for nm, h in (('home', 1), ('away', 0)):
    for lo, hi in ((.5, 4), (4, 7), (7, 10), (10, 40)): line(f'{nm} fav {lo}~{hi-.5}', lambda r: bool(r['hm']) == bool(h) and lo <= -r['c'] < hi)
