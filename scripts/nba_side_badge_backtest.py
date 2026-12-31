# NBA 홈/원정 × 플핸/마핸 × 지금 화면 배지(버프·디버프) 핸디 백테스트 (2026-12-31 사용자 요청 — 원정이 위험한가, 우리 쪽 버프/상대 디버프면 갈 만한가)
# 실행: python3 scripts/nba_side_badge_backtest.py <nba_archive_10Y.json>   기준점 = 오픈·마감 중간(NBA_LINE), 배당 1.91, 본전 52.4%
import sys, os, io, contextlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
with contextlib.redirect_stdout(io.StringIO()): import nba_quality_backtest as Q
R = Q.R; line = Q.line
def badges(r):
    x = r['X']; L = r['v'][-1]; c = L['c']; m = L['m']; ot = bool(x['L']['ot']); b = d = 0
    b += x['st'] >= 3; b += 2 <= x['rest'] < 9; d += x['st'] <= -3; d += x['rest'] == 0
    if c is not None: b += c >= 7 and m >= -5; d += c <= -7 and m <= -10
    if m > 0 and (ot or m <= 3 or (c is not None and c <= -7 and m <= 5)): d += 1   # 연장승·신승·약팀에 신승은 하나만
    return b, d
for r in R: r['b'], r['d'] = badges(r)
for i, r in enumerate(R): r['ob'], r['od'] = R[i ^ 1]['b'], R[i ^ 1]['d']
S = [('홈 마핸', lambda r: r['hm'] and r['c'] < 0), ('홈 플핸', lambda r: r['hm'] and r['c'] > 0), ('원정 마핸', lambda r: not r['hm'] and r['c'] < 0), ('원정 플핸', lambda r: not r['hm'] and r['c'] > 0)]
print('[홈/원정 × 플핸/마핸]')
for n, f in S: line(n, f)
for lo, hi in ((.5, 4), (4, 7), (7, 10), (10, 30)):
    for n, f in S: line(f'{n} {lo}~{hi-.5}', lambda r: f(r) and lo <= abs(r['c']) < hi)
K = [('둘 다 배지 없음', lambda r: r['b'] + r['d'] + r['ob'] + r['od'] == 0), ('우리 버프만 (디버프 없음)', lambda r: r['b'] and not r['d']), ('상대 디버프만 (버프 없음)', lambda r: r['od'] and not r['ob']),
     ('둘 중 하나 이상 · 반대 배지 없음', lambda r: (r['b'] or r['od']) and not r['d'] and not r['ob']), ('우리 버프 + 상대 디버프 · 반대 없음', lambda r: r['b'] and r['od'] and not r['d'] and not r['ob']),
     ('합계 차 1', lambda r: r['b'] - r['d'] - r['ob'] + r['od'] == 1), ('합계 차 2', lambda r: r['b'] - r['d'] - r['ob'] + r['od'] == 2), ('합계 차 3↑', lambda r: r['b'] - r['d'] - r['ob'] + r['od'] >= 3)]
for kn, k in K:
    print(f'[{kn}]'); line('전체', k)
    for n, f in S: line(n, lambda r: k(r) and f(r))
print('[상대가 강한 디버프(연장승·약팀에 신승) — 우리 쪽]')
def strong(r): L = r['v'][-1]; return L['m'] > 0 and (bool(r['X']['L']['ot']) or (L['c'] is not None and L['c'] <= -7 and L['m'] <= 5))
for r in R: r['sd'] = strong(r)
for i, r in enumerate(R): r['osd'] = R[i ^ 1]['sd']
G = lambda r: r['osd'] and not r['sd']
line('전체', G)
for n, f in S: line(n, lambda r: G(r) and f(r))
line('우리 다른 디버프 없음', lambda r: G(r) and not r['d'])
