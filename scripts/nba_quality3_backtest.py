# NBA 최근 3경기 안 '상대 수준 대비 결과' 횟수 × 다음 경기 핸디 (2026-12-31 사용자 요청 — 직전 한 경기 말고 세 경기, 여러 번이면 x2)
# 실행: python3 scripts/nba_quality3_backtest.py <nba_archive_10Y.json>   오픈·마감 중간 기준점, 배당 1.91, 본전 52.4%
import sys, os, io, contextlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
with contextlib.redirect_stdout(io.StringIO()): import nba_quality_backtest as Q
F = {'강팀 잡음': lambda x: x['c'] >= 7 and x['m'] > 0, '강팀에 아깝게 짐': lambda x: x['c'] >= 7 and -5 <= x['m'] < 0,
     '약팀에 대패': lambda x: x['c'] <= -7 and x['m'] <= -10, '약팀에 겨우 이김': lambda x: x['c'] <= -7 and 0 < x['m'] <= 5}
for nm, f in F.items():
    g = lambda r, w: [x['c'] is not None and f(x) for x in r['v'][-w:]]
    print(f'[{nm}]')
    Q.line('직전 경기', lambda r: g(r, 1)[-1])
    Q.line('2경기 전에만', lambda r: len(r['v']) >= 3 and g(r, 3) == [False, True, False]); Q.line('3경기 전에만', lambda r: len(r['v']) >= 3 and g(r, 3) == [True, False, False])
    for k in (1, 2, 3): Q.line(f'최근 3경기 중 {k}번', lambda r: sum(g(r, 3)) == k)
    Q.line('최근 3경기 1번↑', lambda r: sum(g(r, 3)) >= 1); Q.line('최근 5경기 2번↑', lambda r: sum(g(r, 5)) >= 2)
