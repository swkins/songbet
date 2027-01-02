# NBA 작은 플핸 vs 역배 일반승 (2027-01-02 사용자 요청 — +1.5·+2.5는 역배 승으로): 2011-21 실제 마감 기준점·승 배당, 플핸 1.91 가정, 정수는 .5 올린 칸
# 실행: python3 scripts/nba_dog_ml_backtest.py nba_archive_10Y.json
import sys, json
dec = lambda a: None if not isinstance(a, (int, float)) or abs(a) < 100 else (1+a/100 if a > 0 else 1+100/-a)
B = {}
for g in json.load(open(sys.argv[1])):
    try: sp, hs, as_ = float(g['home_close_spread']), float(g['home_final']), float(g['away_final'])
    except (TypeError, ValueError, KeyError): continue
    h, a = dec(g['home_close_ml']), dec(g['away_close_ml'])
    if not h or not a or not 1 < 1/h+1/a < 1.09 or sp == 0 or abs(sp) > 7: continue
    if (sp < 0) != (h < a): continue
    k = 'a' if sp < 0 else 'h'; ab = abs(sp); bk = ab+.5 if ab == int(ab) else ab; m = (hs-as_)*(1 if k == 'h' else -1)
    B.setdefault(bk, []).append((int(g['season']), k, h if k == 'h' else a, m > 0, m+bk > 0))
def rep(nm, T):
    n = len(T); s = sorted({t[0] for t in T}); r = lambda t: 100*sum(o*w for _, _, o, w, _ in t)/len(t)-100; c = lambda t: 191*sum(x[4] for x in t)/len(t)-100
    print(f"{nm:<16}{n:>5} 승 {100*sum(t[3] for t in T)/n:4.1f}% @{sum(t[2] for t in T)/n:.2f} {r(T):+5.1f}% | 플핸 {100*sum(t[4] for t in T)/n:4.1f}% {c(T):+5.1f}% | 승이 나은 시즌 {sum(r([t for t in T if t[0]==x]) > c([t for t in T if t[0]==x]) for x in s)}/{len(s)}")
for b in sorted(B):
    rep(f'+{b}', B[b])
    for k, n in (('h', '홈'), ('a', '원정')): rep(f'   {n} +{b}', [t for t in B[b] if t[1] == k])
for c in (2.5, 3.5, 4.5): rep(f'+{c} 이하 누적', [t for b in B if b <= c for t in B[b]])
T = [t for b in (2.5, 3.5) for t in B[b] if t[1] == 'a']
rep('원정 +2.5·3.5', T)
for nm, f in (('  앞 ~2015', lambda s: s <= 2015), ('  뒤 2016~', lambda s: s > 2015)): rep(nm, [t for t in T if f(t[0])])
