# NBA '반등·과열' 배지 후보 (2026-12-31 사용자 요청 — 의미 있어 보이는 배지): 부진한 큰 역배 · 연승 중인 큰 역배 · 연패 중인데 정배/박빙
# 실행: python3 scripts/nba_reversal_badge_backtest.py <nba_archive_10Y.json>   오픈·마감 중간 기준점, 배당 1.91, 본전 52.4%. 기준을 옆으로 옮겨도 버티는지 본다
import sys, os, io, contextlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
with contextlib.redirect_stdout(io.StringIO()): import nba_quality_backtest as Q
line = Q.line; X = lambda r: r['X']; sl = lambda r: X(r)['l5'] - X(r)['av']
print('[연승 중인 역배]')
for k in (3, 4, 5, 6):
    for z in (4, 5, 6, 7, 8, 9): line(f'{k}연승↑ · 역배 {z}↑', lambda r: X(r)['st'] >= k and r['c'] >= z)
print('[연패 중인데 정배·박빙]')
for k in (3, 4, 5, 6):
    for nm, a, b in (('정배 0.5~3.5', -3.5, -.5), ('정배 4~6.5', -6.5, -4), ('정배 0.5~6.5', -6.5, -.5), ('역배 0.5~3.5', .5, 3.5), ('역배 4~6.5', 4, 6.5), ('정배 7↑', -30, -7), ('역배 7↑', 7, 30)): line(f'{k}연패↑ · {nm}', lambda r: X(r)['st'] <= -k and a <= r['c'] <= b)
print('[부진한 역배 7↑ — 우리 다른 조건과]')
S = lambda r: X(r)['n'] >= 15 and sl(r) <= -8 and r['c'] >= 7
line('전체', S); line('홈', lambda r: S(r) and r['hm']); line('원정', lambda r: S(r) and not r['hm']); line('3연패↑', lambda r: S(r) and X(r)['st'] <= -3); line('백투백', lambda r: S(r) and X(r)['rest'] == 0)
print('[홈 연전 4경기째↑ 정배 7↑]')
for k in (3, 4, 5): line(f'{k}경기째↑', lambda r: r['hm'] and X(r)['loc'] >= k and r['c'] <= -7)
