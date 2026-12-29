# NBA 핸디 크기별 역배 플핸 (2026-12-29 사용자 요청 — 5.5 이상 모두 플핸). 실행: python3 scripts/nba_dog_size_backtest.py <nba_archive_10Y.json>
# 2011-12~2021-22 정규시즌, 실제 마감·오픈 기준점, 적특 제외. 수익률은 배당 1.91.
import json, sys
R = []
for g in json.load(open(sys.argv[1])):
    try: m = int(g['home_final']) - int(g['away_final']); c = float(g['home_close_spread']); o = float(g['home_open_spread'])
    except Exception: continue
    if abs(c) < 25 and abs(o) < 25 and c: R.append((g['season'], c, o, m, str(int(g['date']))))
def dog(r, k=1): v = r[3] + r[k]; return None if v == 0 or r[k] == 0 else (v > 0) == (r[k] > 0)
def pr(nm, f, k=1):
    q = [(r[0], dog(r, k)) for r in R if f(r)]; q = [x for x in q if x[1] is not None]; n = len(q); w = sum(x[1] for x in q)
    p = lambda z: 100 * sum(x[1] for x in z) / max(1, len(z)); S = sorted({x[0] for x in q})
    print(f"{nm:<24}{w}/{n} {100*w/n:.1f}% {191*w/n-100:+.1f}% | 앞 {p([x for x in q if x[0]<=2015]):.1f} 뒤 {p([x for x in q if x[0]>2015]):.1f} | 플러스 시즌 {sum(p([x for x in q if x[0]==s])>52.36 for s in S)}/{len(S)}")
for k, t in ((1, '마감'), (2, '오픈')):
    print('==', t)
    for nm, lo, hi in (('5.5↑ 전부', 5.5, 99), ('5.5 미만', 0, 5.4), ('1~3.5', 1, 3.5), ('4~5', 4, 5), ('5.5~6.5', 5.5, 6.5), ('7~8.5', 7, 8.5), ('9~10.5', 9, 10.5), ('11~12.5', 11, 12.5), ('13↑', 13, 99), ('7↑ 전부', 7, 99)):
        pr(nm, lambda r: lo <= abs(r[k]) <= hi, k)
    pr('5.5↑ 홈정배(원정 플핸)', lambda r: r[k] <= -5.5, k); pr('5.5↑ 원정정배(홈 플핸)', lambda r: r[k] >= 5.5, k)
print('== 흐름 (오픈→마감) 5.5↑ 플핸')
mv = lambda r: (r[1] - r[2]) * (1 if r[1] < 0 else -1)   # + = 역배 쪽으로 움직임 (정배 핸디 줄어듦)
for nm, f in (('역배 쪽 1점↑', lambda r: mv(r) >= 1), ('그대로·0.5', lambda r: abs(mv(r)) < 1), ('정배 쪽 1점↑', lambda r: mv(r) <= -1)): pr(nm, lambda r: abs(r[1]) >= 5.5 and f(r))
print('== 5.5~6.5 흐름 따라가기 (마감 기준점, 움직인 경기만)')
for lo, hi in ((5.5, 6.5), (4, 5)):
    q = [(dog(r), mv(r) > 0) for r in R if lo <= abs(r[1]) <= hi and mv(r) and dog(r) is not None]
    w = sum(a == b for a, b in q); print(lo, hi, f'{w}/{len(q)} {100*w/len(q):.1f}% {191*w/len(q)-100:+.1f}%')
print('== 전환점 하나: T까지 정배 마핸, 그 위 역배 플핸 (마감)')
for T in (0, 1.5, 2.5, 3.5, 4.5, 5, 6.5):
    q = [(r[0], dog(r) == (abs(r[1]) > T)) for r in R if dog(r) is not None]; p = lambda z: 191 * sum(x[1] for x in z) / len(z) - 100
    S = sorted({x[0] for x in q}); print(T, f"{sum(x[1] for x in q)}/{len(q)} {p(q):+.1f}% | 앞 {p([x for x in q if x[0]<=2015]):+.1f} 뒤 {p([x for x in q if x[0]>2015]):+.1f} | 시즌 {min(p([x for x in q if x[0]==s]) for s in S):+.1f}~{max(p([x for x in q if x[0]==s]) for s in S):+.1f}")
h = [r for r in R if r[1] != r[2]]; print('움직인 경기', len(h), '홈 쪽', round(100*sum(r[1] < r[2] for r in h)/len(h), 1), '정배 쪽', round(100*sum(mv(r) < 0 for r in h)/len(h), 1))
print('== 황금 구간이 이어지나: 홈정배/원정정배 × 크기 칸, 3.5까지 마핸·위 플핸')
BD = ((1, 1.5), (2, 2.5), (3, 3.5), (4, 4.5), (5, 5.5), (6, 6.5), (7, 8.5), (9, 10.5), (11, 12.5), (13, 24.5))
def cell(r): return (r[1] < 0, next(i for i, (a, b) in enumerate(BD) if a <= abs(r[1]) <= b))
Q = [(r[0], cell(r), dog(r) == (abs(r[1]) > 3.5)) for r in R if dog(r) is not None and abs(r[1]) >= 1]
roi = lambda z: 191 * sum(x[2] for x in z) / len(z) - 100
for hf in (True, False):
    for i, b in enumerate(BD):
        z = [x for x in Q if x[1] == (hf, i)]; e = [x for x in z if x[0] <= 2015]; l = [x for x in z if x[0] > 2015]
        print('홈정배' if hf else '원정정배', b, '마핸' if b[1] <= 3.5 else '플핸', f"{sum(x[2] for x in z)}/{len(z)} {roi(z):+.1f}% 앞 {roi(e):+.1f} 뒤 {roi(l):+.1f}")
top = []; rest = []
for s in sorted({x[0] for x in Q})[3:]:
    pre = {c: roi([x for x in Q if x[0] < s and x[1] == c]) for c in {x[1] for x in Q}}; best = sorted(pre, key=pre.get)[-5:]
    for x in Q:
        if x[0] == s: (top if x[1] in best else rest).append(x)
print('이전 시즌들 상위 5칸 → 그 시즌', len(top), f'{roi(top):+.1f}%', '| 나머지', len(rest), f'{roi(rest):+.1f}%')
