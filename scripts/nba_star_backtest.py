# NBA v10 = 배지 점수(v8 배지에서 '홈 연전' 뺌 — 2027-01-02, v9까지는 넣음) + 기준점 구간 → 무조건 한쪽 · ★3단계 (2027-01-01 사용자 요청)
# 실행: python3 scripts/nba_star_backtest.py <nba_archive_10Y.json>   2011-21 오픈·마감 중간 기준점, 배당 1.91, 본전 52.4%
import sys, os, io, contextlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
with contextlib.redirect_stdout(io.StringIO()): import nba_score_backtest as S
R = S.R   # r['sc'] = v8 배지 점수, r['opp'] = 상대 줄, r['c'] = 이 팀 중간 기준점(+ = 역배)
if '--v9' not in sys.argv:
    for r in R: r['sc'] += bool(S.stand(r))   # 홈 연전 -1 되돌림
Z = [(.5, 3.75), (3.75, 6.99), (7, 9.99), (10, 40)]
def cell(r):   # (정배가 홈/원정, 크기 칸)
    a = abs(r['c']); return next((('홈' if r['hm'] == (r['c'] < 0) else '원정', i) for i, (lo, hi) in enumerate(Z) if lo <= a < hi), None)
def st(rs):
    q = [x for x in (r['m'] + r['c'] for r in rs) if x]; n = len(q); p = 100 * sum(x > 0 for x in q) / n if n else 0
    return n, p, 1.91 * p - 100
def show(nm, rs):
    n, p, e = st(rs); ss = [st([r for r in rs if r['s'] == s]) for s in sorted({r['s'] for r in rs})]
    a, b = st([r for r in rs if r['s'] <= 2015]), st([r for r in rs if r['s'] > 2015])
    print(f'{nm:<36}{n:>6} {p:5.1f}% {e:+5.1f}%  앞 {a[2]:+5.1f} 뒤 {b[2]:+5.1f}  본전↑ 시즌 {sum(x[2] > 0 for x in ss)}/{len(ss)}')
d = lambda r: r['sc'] - r['opp']['sc']
FAV = {('홈', 0): 1, ('홈', 1): 1, ('홈', 2): 0, ('홈', 3): 0, ('원정', 0): 1, ('원정', 1): 1, ('원정', 2): 1, ('원정', 3): 1}   # 과거에 나았던 쪽 (1 = 정배 마핸)
GOOD = {('홈', 0), ('홈', 3), ('원정', 0), ('원정', 1)}
if __name__ == '__main__':
    print('[구간 × 배지 점수]')
    for c in FAV:
        nm = f'{c[0]}정배 {Z[c[1]][0]:g}~'
        for fav in (True, False):
            rs = [r for r in R if cell(r) == c and (r['c'] < 0) == fav]
            show(f"{nm} {'마핸' if fav else '플핸'} 전체", rs); show('    배지 좋음', [r for r in rs if d(r) > 0]); show('    배지 같음', [r for r in rs if not d(r)])
    zs = lambda r: (r['c'] < 0) == bool(FAV[cell(r)])
    A = [r for r in R if cell(r)]
    rules = {'A 배지 쪽, 같으면 구간': lambda r: d(r) > 0 or (d(r) == 0 and zs(r)),
             'B A + 7↑ 마핸은 배지로 안 고름(구간 쪽)': lambda r: (lambda pick: pick(r))(lambda r: (zs(r) if (r['c'] <= -7 and d(r) > 0) or (r['c'] >= 7 and d(r) < 0) else d(r) > 0 or (d(r) == 0 and zs(r)))),
             'C 늘 구간 쪽': zs}
    for nm, f in rules.items():
        P = [r for r in A if f(r)]; print('==', nm); show('전부', P)
        gz = lambda r: zs(r) and cell(r) in GOOD
        star = lambda r: max(1, min(3, 1 + gz(r) + (d(r) > 0) - (d(r) < 0)))
        for s in (3, 2, 1): show('★' * s, [r for r in P if star(r) == s])
        show('  배지 좋음 · 구간 좋음', [r for r in P if d(r) > 0 and gz(r)]); show('  배지 좋음 · 구간 나쁨', [r for r in P if d(r) > 0 and not gz(r)])
        show('  배지 같음 · 구간 좋음', [r for r in P if d(r) == 0 and gz(r)]); show('  배지 같음 · 구간 나쁨', [r for r in P if d(r) == 0 and not gz(r)])
