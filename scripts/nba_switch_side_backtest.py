# NBA 홈정배/원정정배 따로 마핸→플핸 전환점 (2026-12-29 사용자 요청). 실행: python3 scripts/nba_switch_side_backtest.py <nba_archive_10Y.json>
# 2011-12~2021-22 마감 기준점, 핸디 1.91, 승 = 실제 마감 배당. 정수 기준점은 적특(0) 포함.
import json, sys
dec = lambda v: 1 + (v / 100 if v > 0 else 100 / -v)
R = []
for g in json.load(open(sys.argv[1])):
    try: m = int(g['home_final']) - int(g['away_final']); c = float(g['home_close_spread'])
    except Exception: continue
    if not 0 < abs(c) < 25: continue
    f = 1 if c < 0 else -1; o = None
    try:
        h, a = dec(float(g['home_close_ml'])), dec(float(g['away_close_ml']))
        if 1 < 1/h + 1/a < 1.12 and (abs(c) < 3 or (h < a) == (c < 0)): o = (h, a)
    except Exception: pass
    v = m * f - abs(c)
    R.append(dict(s=g['season'], f=f, z=abs(c), mi=0 if v == 0 else .91 if v > 0 else -1, pl=0 if v == 0 else .91 if v < 0 else -1,
                  fw=None if not o else (o[0 if f > 0 else 1] - 1 if m * f > 0 else -1), dw=None if not o else (o[1 if f > 0 else 0] - 1 if m * f < 0 else -1)))
def a(q, k): q = [r[k] for r in q if r[k] is not None]; return 100 * sum(q) / len(q) if q else 0
S = sorted({r['s'] for r in R})
B = [(1, 1.5), (2, 2.5), (3, 3.5), (4, 4.5), (5, 5.5), (6, 6.5), (7, 7.5), (8, 8.5), (9, 9.5), (10, 10.5), (11, 12.5), (13, 24.5)]
for f, nm in ((1, '홈정배'), (-1, '원정정배')):
    F = [r for r in R if r['f'] == f]; print('==', nm, len(F))
    for lo, hi in B:
        q = [r for r in F if lo <= r['z'] <= hi]; e = [r for r in q if r['s'] <= 2015]; l = [r for r in q if r['s'] > 2015]
        print(f"{lo}~{hi:<5}{len(q):>5} 마핸 {a(q,'mi'):+5.1f}({a(e,'mi'):+.0f}/{a(l,'mi'):+.0f}) 플핸 {a(q,'pl'):+5.1f}({a(e,'pl'):+.0f}/{a(l,'pl'):+.0f}) 정배승 {a(q,'fw'):+5.1f}({a(e,'fw'):+.0f}/{a(l,'fw'):+.0f}) 역배승 {a(q,'dw'):+5.1f}({a(e,'dw'):+.0f}/{a(l,'dw'):+.0f})")
    T = [0, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 12.5, 99]
    k = lambda t, r: r['mi'] if r['z'] <= t else r['pl']
    av = lambda q, t: 100 * sum(k(t, r) for r in q) / len(q)
    for t in T: print(f"  {t}까지 마핸 {av(F,t):+.2f}% 앞 {av([r for r in F if r['s']<=2015],t):+.1f} 뒤 {av([r for r in F if r['s']>2015],t):+.1f}")
    pick = {s: max(T, key=lambda t: av([r for r in F if r['s'] != s], t)) for s in S}
    print('  시즌 하나씩 빼고 고른 전환점', pick, f"그 시즌 성적 {100*sum(k(pick[r['s']], r) for r in F)/len(F):+.2f}%")
def comb(th, ta, q=R): return 100 * sum((r['mi'] if r['z'] <= (th if r['f'] > 0 else ta) else r['pl']) for r in q) / len(q)
print('== 합친 룰 (홈정배 전환점, 원정정배 전환점)')
for th, ta in ((3.5, 3.5), (6.5, 6.5), (6.5, 10.5), (6.5, 12.5), (6.5, 99), (5.5, 10.5), (99, 99), (0, 0), (0, 99), (99, 0)):
    print(th, ta, f"{comb(th,ta):+.2f}% 앞 {comb(th,ta,[r for r in R if r['s']<=2015]):+.1f} 뒤 {comb(th,ta,[r for r in R if r['s']>2015]):+.1f} 시즌 {' '.join(f'{comb(th,ta,[r for r in R if r[chr(115)]==s]):+.0f}' for s in S)}")
print('== 기준점 하나씩 (정수는 .5 올린 칸), 옆 칸 = 앞뒤 한 칸 포함')
import math
for f, nm in ((1, '홈정배'), (-1, '원정정배')):
    F = [r for r in R if r['f'] == f]; print(nm)
    for i in range(1, 18):
        L = i + .5; q = [r for r in F if math.floor(r['z']) == i or (i == 17 and r['z'] >= 17)]; w = [r for r in F if abs(math.floor(r['z']) - i) <= 1]
        n = sum(r['mi'] != 0 for r in q); m = sum(r['mi'] > 0 for r in q); es = [a([r for r in q if r['s'] == s], 'mi') > a([r for r in q if r['s'] == s], 'pl') for s in S if any(r['s'] == s for r in q)]
        print(f"{L:>5} n{n:>4} 마핸 {m} {100*m/n:.1f}% {a(q,'mi'):+.1f} | 플핸 {n-m} {100-100*m/n:.1f}% {a(q,'pl'):+.1f} | 옆칸 마 {a(w,'mi'):+.1f} 플 {a(w,'pl'):+.1f} | 마핸이 나은 시즌 {sum(es)}/{len(es)}")
print('== 양쪽 같은 전환점'); print(' '.join(f"{t}:{comb(t,t):+.2f}" for t in (1.5,2.5,3.5,4.5,5.5,6.5,7.5,8.5,9.5,10.5,12.5)))
pk = {s: max((2.5,3.5,4.5,5.5,6.5,7.5,8.5,9.5,10.5,12.5), key=lambda t: comb(t,t,[r for r in R if r['s'] != s])) for s in S}; print(pk)
for lo, hi in ((1,3.5),(4,6.5),(7,8.5),(9,10.5),(11,99)):
    q=[r for r in R if lo<=r['z']<=hi]; print(lo,hi,len(q),f"마핸 {a(q,'mi'):+.1f} 플핸 {a(q,'pl'):+.1f}")
