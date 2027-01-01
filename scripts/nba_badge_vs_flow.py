# 배지가 겹치면 나은가 · 배지 vs 배당 흐름 (2027-01-02 사용자 질문) — python3 scripts/nba_badge_vs_flow.py <nba_archive_10Y.json>, 2011-21, 1.91
# 흐름은 오픈→마감 이동이라 거는 시점엔 다 모르는 값 (중간 기준점 성적은 부풀려짐), r['o'] = 오픈 · r['c'] = 중간
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_star_backtest as T
S = T.S; R = T.R; X = S.X
W = lambda nm, f: T.show(nm, [r for r in R if f(r)])
B = {'부진반등': S.slump, '연패반등': S.reb, '백투백': lambda r: X(r)['rest'] == 0, '연장승': S.otw, '겨우이김': S.close3, '약팀겨우': S.weakc, '약팀대패': lambda r: S.q3(r, S.T3) >= 1, '강팀x2': lambda r: S.q3(r, S.T1) >= 2}
bad = [k for k in B if '반등' not in k]
for r in R:
    r['B'] = {k for k, f in B.items() if f(r)}; r['nb'] = sum(k in r['B'] for k in bad)
d = T.d; mv = lambda r: 2 * (r['o'] - r['c'])   # + = 이 팀 쪽으로 움직임
if __name__ == '__main__':
    print('[배지 점수 차]')
    for k in (1, 2): W(f'{k}점 차', lambda r: d(r) == k)
    W('3점 차↑', lambda r: d(r) >= 3); W('상대 디버프 2개↑ · 나 0', lambda r: r['opp']['nb'] >= 2 and not r['nb']); W('상대 디버프 1개 · 나 0', lambda r: r['opp']['nb'] == 1 and not r['nb'])
    W('상대 백투백만 (1점 차)', lambda r: d(r) == 1 and r['opp']['B'] == {'백투백'} and not r['B']); W('백투백 말고 다른 배지로 1점↑', lambda r: sum(k != '백투백' for k in r['opp']['B'] & set(bad)) - sum(k != '백투백' for k in r['B'] & set(bad)) >= 1)
    W('상대 백투백 + 다른 디버프', lambda r: '백투백' in r['opp']['B'] and r['opp']['nb'] >= 2 and not r['nb'])
    print('[배당 흐름, 중간 기준점]')
    W('흐름 쪽 전체', lambda r: mv(r) > 0); W('흐름 쪽 1점↑', lambda r: mv(r) >= 1); W('흐름 쪽 2점↑', lambda r: mv(r) >= 2)
    print('[배지 × 흐름]')
    for nm, lo in (('배지 1점↑', 1), ('배지 2점↑', 2)):
        W(nm + ' · 흐름 같은 쪽', lambda r: d(r) >= lo and mv(r) > 0); W(nm + ' · 안 움직임', lambda r: d(r) >= lo and mv(r) == 0); W(nm + ' · 흐름 반대', lambda r: d(r) >= lo and mv(r) < 0)
    W('배지 같음 · 흐름 쪽', lambda r: d(r) == 0 and mv(r) > 0)
    for r in R: r['mid'] = r['c']
    print('[같은 쪽을 마감 기준점으로 = 흐름을 다 보고 늦게 걸 때]')
    for r in R: r['m0'] = mv(r)
    for r in R: r['c'] = 2 * r['mid'] - r['o']
    W('흐름 쪽 전체', lambda r: r['m0'] > 0); W('흐름 쪽 2점↑', lambda r: r['m0'] >= 2); W('배지 1점↑', lambda r: d(r) >= 1); W('배지 2점↑', lambda r: d(r) >= 2)
    W('배지 1점↑ · 흐름 같은 쪽', lambda r: d(r) >= 1 and r['m0'] > 0); W('배지 1점↑ · 흐름 반대', lambda r: d(r) >= 1 and r['m0'] < 0)
