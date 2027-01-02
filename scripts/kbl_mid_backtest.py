# KBL 배당 움직임 × 처음/중간/마감 기준점 (2027-01-02 사용자 요청 — 중간 기준으로). 실행: 저장소 맨 위에서 python3 scripts/kbl_mid_backtest.py
# 기준점 = 그 시점 승패 배당으로 추정(홈 부호 포함), 중간 = 처음과 마감의 평균(정수면 적특 뺌). 움직임 = 처음 → 마감 승률 차이라 거는 시점엔 다 안 보인다(미리 본 셈 → 따라가기는 부풀려짐). 1.90 가정
import sys, io, contextlib
import numpy as np
sys.argv = ['x', 'scripts/kbl_b365_flow.txt']
src = open('scripts/kbl_flow_backtest.py').read().replace('__file__', "'scripts/kbl_flow_backtest.py'").replace("R.append(dict(s=s,", "R.append(dict(po=po, pc=pc, s=s,")
with contextlib.redirect_stdout(io.StringIO()): exec(src)
R.sort(key=lambda r: r['d']); N = len(R)
def ln(p): return max(1.5, math.floor(C * L(inv(max(p, 1 - p, .5001)))) + .5) * (1 if p >= .5 else -1)   # + = 홈 정배
for i, r in enumerate(R):
    a, b = ln(r['po']), ln(r['pc']); r.update(i=i, L=dict(처음=a, 중간=(a + b) / 2, 마감=b))
def go(nm, c, side):
    print(nm)
    for k in ('처음', '중간', '마감'):
        o = []
        for lo, hi in ((0, N), (0, N // 2), (N // 2, N)):
            v = []
            for r in R[lo:hi]:
                l = r['L'][k]
                if not c(r) or l == 0 or r['m'] == l: continue
                v.append((r['m'] > l) == (side(r, l) > 0))
            o.append(f"{sum(v)}/{len(v)} {100 * np.mean(v):.1f}% {190 * np.mean(v) - 100:+.1f}%" if v else '-')
        print(f'   {k}: {o[0]} | 앞 {o[1]} | 뒤 {o[2]}')
sg_ = lambda l: 1 if l > 0 else -1
dog, fav, flow = (lambda r, l: -sg_(l)), (lambda r, l: sg_(l)), (lambda r, l: F(r))
if __name__ == '__main__':
    for t in (1, 2, 3, 4): go(f'안 움직임 {t}%p 미만 → 역배', lambda r: abs(r['mv']) < t, dog)
    M = lambda r: abs(r['mv']) >= 2
    go('움직임 2%p↑ → 움직인 쪽', M, flow); go('움직임 2%p↑ → 반대쪽', M, lambda r, l: -F(r)); go('움직임 2%p↑ → 정배', M, fav); go('움직임 2%p↑ → 역배', M, dog)
    go('  정배 쪽으로 움직임 → 정배', lambda r: M(r) and F(r) == sg_(r['L']['중간']), fav); go('  역배 쪽으로 움직임 → 역배', lambda r: M(r) and F(r) != sg_(r['L']['중간']), dog); go('전 경기 역배', lambda r: True, dog)
