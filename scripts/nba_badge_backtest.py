# NBA 배지(버프·디버프)·'최근 5경기를 오늘 기준점에 대 보기'가 핸디 적중으로 이어지나 (2026-12-31 사용자 요청)
# 실행: python3 scripts/nba_badge_backtest.py <nba_archive_10Y.json>   (2011-21 오픈·마감 중간 기준점 — NBA_LINE=close|open 으로 변경, 배당 1.91, 본전 52.4%)
import sys, os, io, contextlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import collections
with contextlib.redirect_stdout(io.StringIO()): import nba_situation_backtest as N
R = N.rows
last = {}
# 경기별 최근 5경기 점수차: state()가 넘긴 시점의 기록은 H에 순서대로 있으므로 n으로 자른다
import nba_b2b_spot_backtest as M
def attach():
    i = 0; H = collections.defaultdict(list); import datetime as dt
    for g in M.games:
        s = g['s']; bad = s == 2020 or dt.date(2020, 7, 1) <= g['d'] <= dt.date(2020, 10, 30)
        a, b = H[s, g['h']], H[s, g['a']]
        if not bad and g['cs'] is not None and a and b:
            R[i]['v'] = a[-5:]; R[i + 1]['v'] = b[-5:]; i += 2
        a.append(g['hs'] - g['as_']); b.append(g['as_'] - g['hs'])
    assert i == len(R)
attach()
def line(nm, rs):
    v = [r['m'] + r['c'] for r in rs]; w = sum(x > 0 for x in v); l = sum(x < 0 for x in v); n = w + l
    if n < 30: return print(f'{nm:<44}{n:>6} (적음)')
    ss = collections.defaultdict(lambda: [0, 0])
    for r in rs:
        x = r['m'] + r['c']
        if x: ss[r['s']][x < 0] += 1
    a = [r['m'] + r['c'] for r in rs if r['s'] <= 2015]; b = [r['m'] + r['c'] for r in rs if r['s'] > 2015]
    p = lambda q: 100 * sum(x > 0 for x in q) / max(1, sum(x != 0 for x in q))
    print(f"{nm:<44}{n:>6} {100*w/n:5.1f}% {191*w/n-100:+5.1f}%  앞 {p(a):4.1f} 뒤 {p(b):4.1f}  시즌+ {sum(x/(x+y)>.524 for x,y in ss.values())}/{len(ss)}")
hit = lambda r: sum(x + r['c'] > 0 for x in r['v'])
F = [r for r in R if len(r['v']) == 5]
opp = {id(R[i]): R[i ^ 1] for i in range(len(R))}
print('[최근 5경기 중 오늘 기준점을 넘긴 횟수]')
for k in range(6): line(f'{k}/5', [r for r in F if hit(r) == k])
print('[그 팀 − 상대]')
for k in (1, 2, 3, 4, 5): line(f'{k}경기↑ 많음', [r for r in F if len(opp[id(r)]['v']) == 5 and hit(r) - hit(opp[id(r)]) >= k])
print('[휴식 — 쉰 날]')
rest = lambda r: r['X']['rest']
for k in (0, 1, 2, 3, 4): line(f'{k}일 쉼', [r for r in R if rest(r) == k])
line('2일↑ 쉼, 상대 1일↓', [r for r in R if 2 <= rest(r) < 9 and r['Y']['rest'] <= 1])
line('2일↑ 쉼, 상대 백투백', [r for r in R if 2 <= rest(r) < 9 and r['Y']['rest'] == 0])
line('1일↑ 쉼, 상대 백투백', [r for r in R if 1 <= rest(r) < 9 and r['Y']['rest'] == 0])
def score(r):
    x = r['X']; return (x['st'] >= 3) + (2 <= x['rest'] < 9) - (x['st'] <= -3) - (x['rest'] == 0)
print('[버프 − 디버프 (연승·휴식 / 연패·백투백), 그 팀 − 상대]')
for k in (1, 2, 3): line(f'차이 {k}' + ('↑' if k == 3 else ''), [r for r in R if (lambda d: d >= 3 if k == 3 else d == k)(score(r) - score(opp[id(r)]))])
line('버프 있음 & 상대 디버프 있음', [r for r in R if score(r) > 0 and score(opp[id(r)]) < 0])
print('[버프 쪽 + 핸디 크기]')
for nm, z in (('정배 마핸', lambda c: c < 0), ('역배 플핸', lambda c: c > 0), ('역배 7↑', lambda c: c >= 7), ('정배 7↑', lambda c: c <= -7)):
    line(f'차이 1↑ · {nm}', [r for r in R if score(r) - score(opp[id(r)]) >= 1 and z(r['c'])])
print('[직전 연장·신승]')
L = lambda r: r['X']['L']; O = lambda r: bool(L(r)['ot']); W3 = lambda r: 0 < L(r)['m'] <= 3
line('직전 연장승', [r for r in R if O(r) and L(r)['m'] > 0]); line('직전 연장패', [r for r in R if O(r) and L(r)['m'] < 0])
line('연장 뒤 백투백, 상대는 아님', [r for r in R if O(r) and rest(r) == 0 and r['Y']['rest'] > 0])
line('직전 신승 · 연장', [r for r in R if W3(r) and O(r)]); line('직전 신승 · 연장 아님', [r for r in R if W3(r) and not O(r)])
line('연장승 팀의 상대', [r for r in R if O(opp[id(r)]) and L(opp[id(r)])['m'] > 0])
print('[백투백 · 연패 · 연승 · 부진]')
line('백투백, 상대는 아님', [r for r in R if rest(r) == 0 and r['Y']['rest'] > 0])
line('3연승↑', [r for r in R if r['X']['st'] >= 3]); line('3연패↑', [r for r in R if r['X']['st'] <= -3])
line('최근 부진 · 역배 7↑', [r for r in R if r['c'] >= 7 and r['X']['n'] >= 15 and r['X']['l5'] - r['X']['av'] <= -8])
line('직전 신승', [r for r in R if W3(r)])
# 피로 = 백투백 + 전날 800km↑ (M.rows, 피로 팀 쪽 적중)
F2 = [dict(r, c=(r['c'] + r['o']) / 2 if N.LINE == 'mid' else r['c'] if N.LINE == 'close' else r['o']) for r in M.rows if r['c'] is not None and r['o'] is not None and abs(r['c'] - r['o']) <= 12]
T = lambda r: r['F']['b2b'] and r['F']['km'] >= .8
line('피로 전체', [r for r in F2 if T(r)]); line('피로, 상대 백투백 아님', [r for r in F2 if T(r) and not r['O']['b2b']])
line('피로 · 상대 아님 · 역배 9↑', [r for r in F2 if T(r) and not r['O']['b2b'] and r['c'] >= 9])
