# NBA 구간 고정 룰 vs 배당 흐름 (2026-12-29 사용자 요청) — 같은 경기에 나란히. 실행: python3 scripts/nba_zone_vs_flow_backtest.py <nba_archive_10Y.json>
# 흐름 = 오픈→마감 기준점이 움직인 쪽(과거엔 중간·일반승 흐름 기록이 없음). 핸디 1.91·마감 기준점, 승 = 실제 마감 배당.
# 지금 룰(v7 근사, 피로 예외 뺌) = 7↑ 역배 플핸 · 4~6.5 흐름 핸디 · 3.5↓ 흐름 쪽 일반승(안 움직이면 원정). 구간 룰 = 3.5까지 정배 마핸, 위 역배 플핸.
import json, sys
dec = lambda v: 1 + (v / 100 if v > 0 else 100 / -v)
R = []
for g in json.load(open(sys.argv[1])):
    try: m = int(g['home_final']) - int(g['away_final']); c = float(g['home_close_spread']); o = float(g['home_open_spread']); mh, ma = float(g['home_close_ml']), float(g['away_close_ml'])
    except Exception: continue
    if not (0 < abs(c) < 25 and abs(o) < 25 and abs(mh) >= 100 and abs(ma) >= 100): continue
    h, a = dec(mh), dec(ma)
    if not 1 < 1 / h + 1 / a < 1.12 or (abs(c) >= 3 and (h < a) != (c < 0)): continue
    R.append((g['season'], c, o, m, h, a))
def hc(r, s): v = (r[3] + r[1]) * s; return 0 if v == 0 else .91 if v > 0 else -1   # s = +1 홈
def ml(r, s): return (r[4] if s > 0 else r[5]) - 1 if r[3] * s > 0 else -1
fl = lambda r: (r[2] > r[1]) - (r[2] < r[1]); fav = lambda r: 1 if r[1] < 0 else -1
zone = lambda r: hc(r, fav(r) if abs(r[1]) <= 3.5 else -fav(r))
def now(r):
    s = fl(r); z = abs(r[1])
    if z >= 7: return hc(r, -fav(r))
    if z > 3.5: return hc(r, s) if s else hc(r, 1)
    return ml(r, s or -1)
def show(nm, q, F):
    if not q: return
    S = sorted({r[0] for r in q}); a = lambda f, z: 100 * sum(map(f, z)) / len(z)
    print(f"{nm:<20}{len(q):>6} | " + ' | '.join(f"{n} {a(f,q):+.1f}% (앞 {a(f,[r for r in q if r[0]<=2015]):+.1f} 뒤 {a(f,[r for r in q if r[0]>2015]):+.1f})" for n, f in F) + (f" | 구간이 나은 시즌 {sum(a(F[-1][1],[r for r in q if r[0]==s])>a(F[0][1],[r for r in q if r[0]==s]) for s in S)}/{len(S)}"))
flow = lambda r: hc(r, fl(r))
mvd = [r for r in R if fl(r)]
show('움직인 경기 전부', mvd, [('흐름', flow), ('구간', zone)])
show('1점↑ 움직임', [r for r in mvd if abs(r[2]-r[1]) >= 1], [('흐름', flow), ('구간', zone)])
show('2점↑ 움직임', [r for r in mvd if abs(r[2]-r[1]) >= 2], [('흐름', flow), ('구간', zone)])
d = [r for r in mvd if hc(r,1) and fl(r) != (fav(r) if abs(r[1]) <= 3.5 else -fav(r))]; show('둘이 반대인 경기', d, [('흐름', flow), ('구간', zone)])
show('전 경기', R, [('지금 룰', now), ('구간', zone)])
for nm, lo, hi in (('  3.5↓', 0, 3.5), ('  4~6.5', 4, 6.5), ('  7↑', 7, 99)): show(nm, [r for r in R if lo <= abs(r[1]) <= hi], [('지금 룰', now), ('구간', zone)])
print('== 구간별 대안 (흐름 없이)')
def alt(nm, q, F):
    S = sorted({r[0] for r in q})
    for n, f in F:
        a = lambda z: 100 * sum(map(f, z)) / len(z); w = sum(f(r) > 0 for r in q)
        print(f"{nm} {n:<14}{w}/{len(q)} {a(q):+.1f}% 앞 {a([r for r in q if r[0]<=2015]):+.1f} 뒤 {a([r for r in q if r[0]>2015]):+.1f} 플러스 시즌 {sum(a([r for r in q if r[0]==s])>0 for s in S)}/{len(S)}")
c = [r for r in R if abs(r[1]) <= 3.5]; m = [r for r in R if 4 <= abs(r[1]) <= 6.5]
alt('3.5↓', c, [('지금(흐름 승)', now), ('원정 승', lambda r: ml(r, -1)), ('홈 승', lambda r: ml(r, 1)), ('역배 승', lambda r: ml(r, -fav(r))), ('정배 승', lambda r: ml(r, fav(r))), ('정배 마핸', lambda r: hc(r, fav(r))), ('역배 플핸', lambda r: hc(r, -fav(r))), ('원정 핸디', lambda r: hc(r, -1))])
alt('4~6.5', m, [('지금(흐름)', now), ('역배 플핸', lambda r: hc(r, -fav(r))), ('정배 마핸', lambda r: hc(r, fav(r))), ('원정 핸디', lambda r: hc(r, -1)), ('홈 핸디', lambda r: hc(r, 1)), ('정배 승', lambda r: ml(r, fav(r)))])
alt('전체', R, [('지금', now), ('구간', zone), ('원정승/플핸', lambda r: ml(r, -1) if abs(r[1]) <= 3.5 else hc(r, -fav(r)))])
