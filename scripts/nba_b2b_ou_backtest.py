# NBA 백투백·피로 × 언오버 백테스트 (2026-12-29 사용자 요청 — 둘 다 백투백이면 수비가 무너져 오버가 많은가).
# 실행: python3 scripts/nba_b2b_ou_backtest.py <nba_archive_10Y.json>
# 2011-12~2021-22 (2019-20 버블·2020-21 제외). 앞 2011~2015 / 뒤 2016~. 오버 %는 같은 점수 뺀 값, 수익률은 배당 1.91.
import sys, os, json, collections
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'nba_bigline_fatigue.py')).read().split('# ── 큰 기준점')[0]
exec(src)
hist.clear()
tot = {}
for g in raw:
    h, a = FIX.get(str(g['home_team']), str(g['home_team'])), FIX.get(str(g['away_team']), str(g['away_team']))
    f = lambda k: float(g[k]) if g.get(k) is not None and 150 < float(g[k]) < 280 else None
    d = str(int(g['date'])); tot[(dt.date(int(d[:4]), int(d[4:6]), int(d[6:8])), h, a)] = (f('open_over_under'), f('close_over_under'))
off, dfn = collections.defaultdict(list), collections.defaultdict(list)
for g in games:
    s = g['s']
    off[s, g['h']].append(g['hs']); off[s, g['a']].append(g['as_']); dfn[s, g['h']].append(g['as_']); dfn[s, g['a']].append(g['hs'])
av = lambda x: sum(x) / len(x)
lg = {s: av([p for (z, t), v in off.items() if z == s for p in v]) for s in {k[0] for k in off}}
rows = []
for g in games:
    s = g['s']; fh, fa = feats(g['h'], 1, g), feats(g['a'], 0, g)
    ok = not (dt.date(2020, 7, 1) <= g['d'] <= dt.date(2020, 10, 30)) and s != 2020
    if ok and fh and fa:
        o, c = tot.get((g['d'], g['h'], g['a']), (None, None))
        if o and c and abs(o - c) > 15: o = c = None
        eh = av(off[s, g['h']]) + av(dfn[s, g['a']]) - lg[s]; ea = av(off[s, g['a']]) + av(dfn[s, g['h']]) - lg[s]
        rows.append(dict(s=s, H=fh, A=fa, t=g['hs'] + g['as_'], o=o, c=c, rh=g['hs'] - eh, ra=g['as_'] - ea, ot=g['ot']))
    add_hist(g)
def ou(rs, k):
    v = [r['t'] - r[k] for r in rs if r[k]]; w = sum(x > 0 for x in v); l = sum(x < 0 for x in v)
    return w + l, 100 * w / (w + l) if w + l else 0
def line(nm, f):
    rs = [r for r in rows if f(r)]; n, p = ou(rs, 'c'); no, po = ou(rs, 'o')
    a, b = ou([r for r in rs if r['s'] <= 2015], 'c'), ou([r for r in rs if r['s'] > 2015], 'c')
    m = av([r['rh'] + r['ra'] for r in rs]); mc = av([r['c'] - r['o'] for r in rs if r['c'] and r['o']])
    best = max(p, 100 - p); ss = [ou([r for r in rs if r['s'] == s], 'c')[1] for s in sorted({r['s'] for r in rs})]
    print(f"{nm:<34}{n:>5} 총점(전력 대비) {m:+5.1f} | 마감 오버 {p:4.1f}% (앞 {a[1]:4.1f}/{a[0]} 뒤 {b[1]:4.1f}/{b[0]}) 유리쪽 {'오버' if p >= 50 else '언더'} {best*1.91-100:+5.1f}% | 오픈 오버 {po:4.1f}% | 선 이동 {mc:+.2f} | 오버 우세 시즌 {sum(x > 50 for x in ss)}/{len(ss)} | ±{50/n**.5:.1f}")
B = lambda r: (r['H']['b2b'], r['A']['b2b'])
L = [('전 경기', lambda r: 1), ('둘 다 쉼', lambda r: B(r) == (0, 0)), ('홈만 백투백', lambda r: B(r) == (1, 0)), ('원정만 백투백', lambda r: B(r) == (0, 1)), ('둘 다 백투백', lambda r: B(r) == (1, 1)),
 ('  + 한 팀이라도 800km↑ 이동', lambda r: B(r) == (1, 1) and max(r['H']['km'], r['A']['km']) >= .8), ('  + 둘 다 800km↑ 이동', lambda r: B(r) == (1, 1) and min(r['H']['km'], r['A']['km']) >= .8),
 ('  + 둘 다 300km↑ 이동', lambda r: B(r) == (1, 1) and min(r['H']['km'], r['A']['km']) >= .3),
 ('  + 둘 다 6일 4경기', lambda r: B(r) == (1, 1) and r['H']['g4in6'] and r['A']['g4in6']), ('  + 전날 연장 있음', lambda r: B(r) == (1, 1) and (r['H']['b2b_ot'] or r['A']['b2b_ot'])),
 ('  + 총점 기준점 낮음(<200)', lambda r: B(r) == (1, 1) and r['c'] and r['c'] < 200), ('  + 총점 기준점 215↑', lambda r: B(r) == (1, 1) and r['c'] and r['c'] >= 215),
 ('둘 다 6일 4경기 (백투백 무관)', lambda r: r['H']['g4in6'] and r['A']['g4in6']), ('둘 다 7일 5경기', lambda r: r['H']['g5in7'] and r['A']['g5in7']), ('한 팀이라도 7일 5경기', lambda r: r['H']['g5in7'] or r['A']['g5in7']),
 ('원정 백투백 + 800km↑', lambda r: r['A']['b2b'] and r['A']['km'] >= .8), ('원정 백투백 + 1500km↑', lambda r: r['A']['b2b'] and r['A']['km'] >= 1.5), ('한 팀이라도 백투백+전날 연장', lambda r: r['H']['b2b_ot'] or r['A']['b2b_ot']),
 ('원정 5연전↑', lambda r: r['A']['road_n'] >= 5), ('원정 7일 이동 5000km↑', lambda r: r['A']['km7'] >= 5), ('덴버·유타 원정 백투백', lambda r: r['A']['alt'] and r['A']['b2b']),
 ('긴 원정 뒤 첫 홈', lambda r: r['H']['home_after_trip']), ('둘 다 3일↑ 휴식', lambda r: r['H']['rest3p'] and r['A']['rest3p']), ('둘 다 2일↑ 휴식', lambda r: r['H']['rest'] >= 2 and r['A']['rest'] >= 2)]
for n, f in L: line(n, f)
print('\n득점(전력 대비): 백투백 팀이 넣은 점수 / 내준 점수 (쉰 상대와 할 때)')
for nm, f, x, y in [('홈 백투백', (1, 0), 'rh', 'ra'), ('원정 백투백', (0, 1), 'ra', 'rh'), ('둘 다 백투백 (홈 / 원정 득점)', (1, 1), 'rh', 'ra'), ('둘 다 쉼 (홈 / 원정 득점)', (0, 0), 'rh', 'ra')]:
    rs = [r for r in rows if B(r) == f]; print(f"  {nm}: {av([r[x] for r in rs]):+.1f} / {av([r[y] for r in rs]):+.1f}  연장 {100*av([r['ot'] for r in rs]):.1f}% ({len(rs)})")
print('\n둘 다 백투백 시즌별 마감 오버'); print(' '.join(f"{s}:{ou([r for r in rows if r['s']==s and B(r)==(1,1)],'c')[1]:.0f}%({ou([r for r in rows if r['s']==s and B(r)==(1,1)],'c')[0]})" for s in sorted({r['s'] for r in rows})))
