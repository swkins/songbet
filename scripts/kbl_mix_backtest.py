# KBL 추천 V5(src/lib/krLine.ts kblMix) ②③④ — 과거 421경기 (2027-01-02 사용자 요청). ①(기준점 1점↑)은 과거 기준점 기록이 없어 못 본다. 실행: 저장소 맨 위에서 python3 scripts/kbl_mix_backtest.py
import sys, io, contextlib
sys.argv = ['x', 'scripts/kbl_b365_flow.txt']
with contextlib.redirect_stdout(io.StringIO()): exec(open('scripts/kbl_flow_backtest.py').read().replace('__file__', "'scripts/kbl_flow_backtest.py'"))
def why(r): return ('②정배' if F(r) == r['fav'] else '②역배(약함)') if abs(r['mv']) >= 2 else '③' if r['b'] > 2.5 else '④홈정배 원정 승' if r['fav'] == 1 else '④원정 마핸'
def side(r): w = why(r); return F(r) if w[0] == '②' else -r['fav'] if w == '③' else -1
def pay(r, s): return r['od'](s) * r['win'](s) - 1 if why(r) == '④홈정배 원정 승' else 1.9 * r['cov'](s) - 1
def rep(n, v): print(f'{n:18s} {len(v)}건 적중 {sum(x > 0 for _, x in v)} {100 * sum(x for _, x in v) / len(v):+.1f}%', {s: round(100 * sum(x for q, x in v if q == s) / max(1, sum(q == s for q, _ in v))) for s in (2025, 2026, 2027)})
V = [(why(r), r['s'], pay(r, side(r))) for r in R]
rep('전체', [v[1:] for v in V]); rep('지금 룰(④홈정배 패스)', [v[1:] for v in V if '홈정배' not in v[0]]); rep('약한 것도 빼고', [v[1:] for v in V if '홈정배' not in v[0] and '약함' not in v[0]]); rep('약한 것만 빼고', [v[1:] for v in V if '약함' not in v[0]])
for w in sorted({v[0] for v in V}): rep(w, [v[1:] for v in V if v[0] == w])
