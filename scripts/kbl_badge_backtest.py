# KBL 참고용 배지 백테스트 (2026-12-31 사용자 요청 — NBA처럼 연승·연패 등). 배지는 추천이 아니라 참고용
# 실행: python3 scripts/kbl_badge_backtest.py <경기 목록> scripts/kbl_b365_flow.txt
#  경기 목록 = 'YYMMDD,홈,원정,홈점수,원정점수;…' (v_team_games KBL 홈 쪽 줄, 2025-26·2026-27) — 배당은 날짜·점수로 맞춤
#  핸디 기준점 = 오픈·마감 승률의 중간으로 추정(kr_rule_backtest.py와 같은 식), 배당 1.90 가정(본전 52.6%). 지난 시즌 마감은 BetExplorer
import sys, os, io, math
from datetime import date
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kr_rule_backtest.py')).read().split("G = {'KBL'")[0]
exec(src)
be = {}
for h, a, x, y, s in K: be.setdefault((s, x, y), []).append((h, a))
od = {}
for r in open(sys.argv[2]).read().strip().split(';'):
    d, *v = r.split(','); od[(d, int(v[0]), int(v[1]))] = tuple(map(float, v[2:]))
G = []; miss = 0
for r in open(sys.argv[1]).read().strip().split(';'):
    d, h, a, x, y = r.split(','); x, y = int(x), int(y)
    if {h, a} & {'상무', 'KT', 'LG', '삼성', '정관장', '현대모비스'}: continue   # D리그
    D = date(2000 + int(d[:2]), int(d[2:4]), int(d[4:])); s = D.year + (D.month >= 9)
    o = od.get((D.isoformat(), x, y)); ln = None
    if o:
        oh, oa, ch, ca = o
        if s == 2026: m = be.get((s, x, y)); ch, ca = m[0] if m and len(m) == 1 else (None, None)
        if ch:
            q = lambda a, b: (1 / a) / (1 / a + 1 / b); p = (q(oh, oa) + q(ch, ca)) / 2; f = 1 if p >= .5 else -1
            b = max(math.floor(C * L(inv(max(p, 1 - p, .5001)))) + .5, 1.5); ln = -b * f   # 홈 기준
    if ln is None: miss += 1
    G.append((s, D, h, a, x - y, ln))
print('경기', len(G), '배당 없음', miss)
H = {}; R = []
for s, D, h, a, m, ln in G:
    row = []
    for t, sg, home in ((h, 1, True), (a, -1, False)):
        v = H.get((s, t), []); w = l = 0
        for x in reversed(v):
            if x['m'] > 0 and not l: w += 1
            elif x['m'] < 0 and not w: l += 1
            else: break
        row.append(dict(s=s, home=home, m=m * sg, ln=None if ln is None else ln * sg, v=v[:], w=w, l=l, rest=(D - v[-1]['d']).days - 1 if v else 9, d=D))
    row[0]['o'], row[1]['o'] = row[1], row[0]
    for t, r in zip((h, a), row): H.setdefault((s, t), []).append(r); R.append(r)
R = [r for r in R if r['ln'] is not None and r['v']]
def st(nm, f):
    z = [r for r in R if f(r)]; n = len(z)
    if not n: return print(nm, 0)
    c = lambda q: sum(r['m'] + r['ln'] > 0 for r in q); w = c(z)
    print(f"{nm:<30}{n:>4} 핸디 {w/n*100:5.1f}% (z {(w-n/2)/math.sqrt(n/4):+.1f}) 승 {sum(r['m']>0 for r in z)/n*100:4.0f}% | " + ' '.join(f"{s}:{c([r for r in z if r['s']==s])}/{sum(r['s']==s for r in z)}" for s in (2026, 2027)) + f" | 역배 {c([r for r in z if r['ln']>0])}/{sum(r['ln']>0 for r in z)}")
st('전체', lambda r: True); st('홈', lambda r: r['home'])
for k in (2, 3, 4, 5): st(f'{k}연승↑', lambda r: r['w'] >= k); st(f'{k}연패↑', lambda r: r['l'] >= k)
st('3연승', lambda r: r['w'] == 3); st('3연패', lambda r: r['l'] == 3)
b2 = lambda r: r['rest'] == 0
st('백투백', b2); st('백투백, 상대 아님', lambda r: b2(r) and not b2(r['o'])); st('백투백 원정, 상대 아님', lambda r: b2(r) and not b2(r['o']) and not r['home'])
st('하루 휴식', lambda r: r['rest'] == 1)
for k in (2, 3, 4): st(f'{k}일↑ 휴식', lambda r: k <= r['rest'] <= 8)
st('상대보다 2일↑ 더 쉼', lambda r: r['rest'] - r['o']['rest'] >= 2 and r['rest'] <= 8)
wk = lambda r: sum((r['d'] - x['d']).days <= 7 for x in r['v']) + 1
st('8일 4경기↑', lambda r: wk(r) >= 4)
st('직전 3점↓ 승', lambda r: 0 < r['v'][-1]['m'] <= 3); st('직전 3점↓ 패', lambda r: -3 <= r['v'][-1]['m'] < 0)
st('직전 20점↑ 승', lambda r: r['v'][-1]['m'] >= 20); st('직전 20점↑ 패', lambda r: r['v'][-1]['m'] <= -20)
def cnt(r, f): return sum(x['ln'] is not None and f(x) for x in r['v'][-3:])
for T in (4.5, 5.5):
    for nm, f in (('강팀 잡음', lambda x: x['ln'] >= T and x['m'] > 0), ('강팀에 아깝게 짐', lambda x: x['ln'] >= T and -5 <= x['m'] < 0), ('약팀에 짐', lambda x: x['ln'] <= -T and x['m'] < 0), ('약팀에 겨우 이김', lambda x: x['ln'] <= -T and 0 < x['m'] <= 5)):
        st(f'{nm} {T} 1번', lambda r: cnt(r, f) == 1); st(f'{nm} {T} 2번↑', lambda r: cnt(r, f) >= 2)
av = lambda v: sum(x['m'] for x in v) / len(v)
st('부진(5경기 8점↓)', lambda r: len(r['v']) >= 12 and av(r['v'][-5:]) - av(r['v']) <= -8); st('상승(5경기 8점↑)', lambda r: len(r['v']) >= 12 and av(r['v'][-5:]) - av(r['v']) >= 8)
st('홈 연전 3↑', lambda r: r['home'] and len(r['v']) > 1 and all(x['home'] for x in r['v'][-2:])); st('원정 연전 3↑', lambda r: not r['home'] and len(r['v']) > 1 and not any(x['home'] for x in r['v'][-2:]))
