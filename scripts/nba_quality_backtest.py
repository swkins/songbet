# NBA 직전·최근 경기 '상대 수준 대비 결과' × 다음 경기 핸디 (2026-12-31 사용자 요청 — 강팀에 이김·석패 / 약팀에 대패·신승)
# 실행: python3 scripts/nba_quality_backtest.py <nba_archive_10Y.json>   기준점 = 오픈·마감 중간(NBA_LINE), 배당 1.91, 본전 52.4%
# 강팀·약팀 = 그 경기 기준점(역배 n점↑ = 강팀 상대, 정배 n점↑ = 약팀 상대) 또는 그때까지 승률(15경기↑)
import sys, os, io, contextlib, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
with contextlib.redirect_stdout(io.StringIO()): import nba_situation_backtest as N
import nba_b2b_spot_backtest as M, datetime as dt
R = N.rows; H = collections.defaultdict(list); i = 0
wp = lambda v: sum(x['m'] > 0 for x in v) / len(v) if len(v) >= 15 else None
for g in M.games:
    s = g['s']; bad = s == 2020 or dt.date(2020, 7, 1) <= g['d'] <= dt.date(2020, 10, 30); a, b = H[s, g['h']], H[s, g['a']]
    wa, wb = wp(a), wp(b)
    if not bad and g['cs'] is not None and a and b: R[i]['v'] = a[-5:]; R[i + 1]['v'] = b[-5:]; i += 2
    m = g['hs'] - g['as_']; c = g['cs']
    a.append(dict(m=m, c=c, ow=wb, w=wa)); b.append(dict(m=-m, c=None if c is None else -c, ow=wa, w=wb))
assert i == len(R)
def line(nm, f):
    rs = [r for r in R if f(r)]; q = lambda t: [r['m'] + r['c'] for r in rs if t(r)]
    p = lambda v: 100 * sum(x > 0 for x in v) / max(1, sum(x != 0 for x in v)); v = q(lambda r: 1); n = sum(x != 0 for x in v)
    if n < 40: return print(f'{nm:<42}{n:>5} (적음)')
    ss = [p(q(lambda r: r['s'] == s)) for s in sorted({r['s'] for r in R})]
    print(f"{nm:<42}{n:>5} {p(v):5.1f}%  그 팀 {1.91*p(v)-100:+5.1f} 상대 {1.91*(100-p(v))-100:+5.1f}  앞 {p(q(lambda r: r['s']<=2015)):4.1f} 뒤 {p(q(lambda r: r['s']>2015)):4.1f}  시즌 52.4↑ {sum(x>52.4 for x in ss)} · 47.6↓ {sum(x<47.6 for x in ss)}")
L = lambda r: r['v'][-1]; ok = lambda r: L(r)['c'] is not None
print('[직전 경기 — 기준점으로 본 강팀·약팀]')
for k in (5, 7, 9):
    S_ = lambda r: ok(r) and L(r)['c'] >= k; W_ = lambda r: ok(r) and L(r)['c'] <= -k
    line(f'강팀({k}↑ 역배) 상대 승', lambda r: S_(r) and L(r)['m'] > 0); line(f'강팀({k}↑) 상대 5점↓ 패', lambda r: S_(r) and -5 <= L(r)['m'] < 0)
    line(f'강팀({k}↑) 상대 승 또는 5점↓ 패', lambda r: S_(r) and L(r)['m'] >= -5)
    line(f'강팀({k}↑) 상대 15점↑ 패', lambda r: S_(r) and L(r)['m'] <= -15)
    line(f'약팀({k}↑ 정배) 상대 패', lambda r: W_(r) and L(r)['m'] < 0); line(f'약팀({k}↑) 상대 10점↑ 패', lambda r: W_(r) and L(r)['m'] <= -10)
    line(f'약팀({k}↑) 상대 5점↓ 승', lambda r: W_(r) and 0 < L(r)['m'] <= 5); line(f'약팀({k}↑) 상대 20점↑ 승', lambda r: W_(r) and L(r)['m'] >= 20)
print('[직전 경기 — 승률로 본 강팀(60%↑)·약팀(40%↓)]')
G = lambda r: L(r)['ow'] is not None and L(r)['ow'] >= .6; B = lambda r: L(r)['ow'] is not None and L(r)['ow'] <= .4
line('강팀 상대 승', lambda r: G(r) and L(r)['m'] > 0); line('강팀 상대 5점↓ 패', lambda r: G(r) and -5 <= L(r)['m'] < 0)
line('약팀 상대 10점↑ 패', lambda r: B(r) and L(r)['m'] <= -10); line('약팀 상대 패', lambda r: B(r) and L(r)['m'] < 0); line('약팀 상대 5점↓ 승', lambda r: B(r) and 0 < L(r)['m'] <= 5)
print('[최근 5경기 평균 — 기준점 대비 몇 점 잘했나 (상대 수준 반영)]')
def av(r): v = [x['m'] + x['c'] for x in r['v'] if x['c'] is not None]; return sum(v) / 5 if len(v) == 5 else None
for lo, hi in ((-99, -10), (-10, -6), (-6, -3), (-3, 3), (3, 6), (6, 10), (10, 99)): line(f'{lo}~{hi}', lambda r: av(r) is not None and lo <= av(r) < hi)
for nm, z in (('역배 7↑', lambda c: c >= 7), ('역배 0.5~6.5', lambda c: 0 < c < 7), ('정배 0.5~6.5', lambda c: -7 < c < 0), ('정배 7↑', lambda c: c <= -7)):
    line(f'−6↓ · 오늘 {nm}', lambda r: av(r) is not None and av(r) <= -6 and z(r['c'])); line(f'+6↑ · 오늘 {nm}', lambda r: av(r) is not None and av(r) >= 6 and z(r['c']))
print('[최근 5경기 안 버프·디버프 횟수 — 강팀(5↑) 승/5점↓ 패 = +1, 약팀(5↑) 패/5점↓ 승 = −1]')
def sc(r): return sum((x['c'] >= 5 and x['m'] >= -5) - (x['c'] <= -5 and x['m'] <= 5) for x in r['v'] if x['c'] is not None)
for k in (-3, -2, -1, 0, 1, 2, 3): line(f'점수 {k}' + ('↓' if k == -3 else '↑' if k == 3 else ''), lambda r: len(r['v']) == 5 and (sc(r) <= k if k == -3 else sc(r) >= k if k == 3 else sc(r) == k))
print('[약팀(7↑ 정배) 상대 신승 — 직전 신승·연장승 배지와 겹치는지]')
W7 = lambda r: ok(r) and L(r)['c'] <= -7; ot = lambda r: bool(r['X']['L']['ot']); m_ = lambda r: L(r)['m']
line('5점↓ 승 · 연장 아님', lambda r: W7(r) and 0 < m_(r) <= 5 and not ot(r)); line('1~3점 · 연장 아님', lambda r: W7(r) and 0 < m_(r) <= 3 and not ot(r)); line('4~5점 · 연장 아님', lambda r: W7(r) and 4 <= m_(r) <= 5 and not ot(r))
line('6~8점 승', lambda r: W7(r) and 6 <= m_(r) <= 8); line('9~12점 승', lambda r: W7(r) and 9 <= m_(r) <= 12)
line('약팀 아닌 상대 1~3점 승 · 연장 아님', lambda r: ok(r) and not W7(r) and 0 < m_(r) <= 3 and not ot(r))
line('연장승 · 약팀 상대', lambda r: W7(r) and m_(r) > 0 and ot(r)); line('연장승 · 약팀 아닌 상대', lambda r: ok(r) and not W7(r) and m_(r) > 0 and ot(r))
