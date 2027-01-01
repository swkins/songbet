# 부진 반등·연패 반등 배지 재확인 (2027-01-02) — 조건을 옆으로 옮겨도 유지되나. python3 scripts/nba_reversal_check.py <nba_archive_10Y.json>, 2011-21 중간 기준점·1.91
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_star_backtest as T
S = T.S; R = T.R; X = S.X
W = lambda nm, f: T.show(nm, [r for r in R if f(r)])
SZ = [('정배 7↑', -40, -6.9), ('정배 .5~6.5', -6.9, 0), ('역배 .5~3.5', 0.1, 3.8), ('역배 4~6.5', 3.8, 6.9), ('역배 7~9.5', 6.9, 9.9), ('역배 10↑', 9.9, 40)]
if __name__ == '__main__':
    print('[부진: 최근5 − 시즌 평균]')
    for nm, lo, hi in SZ + [('전체', -40, 40), ('역배 7↑', 6.9, 40)]:
        for a, b in ((-99, -12), (-12, -8), (-8, -5), (-99, -8), (-5, 5), (5, 99)): W(f'{nm} {a}~{b}', lambda r: X(r)['n'] >= 15 and lo < r['c'] < hi and a < S.sl(r) <= b)
    print('[연패 수]')
    for nm, lo, hi in SZ + [('전체', -40, 40)]:
        for k in (1, 2, 3, 4, 5, 6): W(f'{nm} {k}연패{"↑" if k == 6 else ""}', lambda r: lo < r['c'] < hi and (X(r)['st'] == -k or (k == 6 and X(r)['st'] <= -6)))
        W(f'{nm} 4연패↑', lambda r: lo < r['c'] < hi and X(r)['st'] <= -4)
    print('[추천에서 뺐을 때]')
    zs = lambda r: (r['c'] < 0) == bool(T.FAV[T.cell(r)])
    A = [r for r in R if T.cell(r)]
    def picks(sc): return [r for r in A if sc(r) > sc(r['opp']) or (sc(r) == sc(r['opp']) and zs(r))]
    cur = picks(lambda r: r['sc']); T.show('지금', cur); ids = {id(r) for r in cur}
    for nm, sc in (('부진 반등 뺌', lambda r: r['sc'] - bool(S.slump(r))), ('연패 반등 뺌', lambda r: r['sc'] - bool(S.reb(r))), ('둘 다 뺌', lambda r: r['sc'] - bool(S.slump(r)) - bool(S.reb(r)))):
        p = picks(sc); T.show(nm, p); T.show('   바뀐 경기, 지금 추천 쪽', [r['opp'] for r in p if id(r) not in ids])
