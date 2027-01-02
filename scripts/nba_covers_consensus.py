# Covers 컨센서스(대중 %) 2025-26 핸디 성적 (2027-01-02 사용자 질문). 실행: python3 scripts/nba_covers_consensus.py <NBA 백테스트 데이터.xlsx>
# 시트의 대중 %는 경기 마감 때 값, 기준점 = 오픈·마감 중간(정수 적특 뺌), 1.91 (본전 52.4%)
import sys, openpyxl
R = [r for r in openpyxl.load_workbook(sys.argv[1], data_only=True, read_only=True)['2025-26'].iter_rows(min_row=2, values_only=True) if None not in (r[0], r[5], r[6], r[7], r[12], r[14])]
def rec(rows, side, which):   # side(r) = 걸 쪽 'h'|'a'|None
    w = n = 0
    for r in rows:
        s = side(r)
        if not s: continue
        c = {'mid': (r[6] + r[7]) / 2, 'open': r[6], 'close': r[7]}[which]
        v = r[5] + c
        if v == 0: continue
        n += 1; w += (v > 0) == (s == 'h')
    return f'{w}/{n} {w/n*100:.1f}% ({(w/n*1.91-1)*100:+.1f}%)' if n else '-'
pub = lambda r: 'h' if r[12] > 50 else 'a' if r[12] < 50 else None
top = lambda r: max(r[12], 100 - r[12])
fav = lambda r: 'h' if r[7] < 0 else 'a' if r[7] > 0 else None
print('경기', len(R))
half = sorted(R, key=lambda r: r[0]); A, B = half[:len(half)//2], half[len(half)//2:]
for nm, lo, hi in (('전부', 50, 101), ('50~54', 50, 55), ('55~59', 55, 60), ('60~64', 60, 65), ('65~69', 65, 70), ('70↑', 70, 101), ('60↑', 60, 101), ('65↑', 65, 101)):
    f = lambda X: [r for r in X if lo <= top(r) < hi]
    print(f'컨센서스 따라 {nm}: 중간 {rec(f(R), pub, "mid")} | 마감 {rec(f(R), pub, "close")} | 앞 {rec(f(A), pub, "mid")} 뒤 {rec(f(B), pub, "mid")}')
for nm, c in (('정배 쪽', lambda r: pub(r) == fav(r)), ('역배 쪽', lambda r: pub(r) != fav(r)), ('홈 쪽', lambda r: pub(r) == 'h'), ('원정 쪽', lambda r: pub(r) == 'a')):
    X = [r for r in R if pub(r) and c(r)]
    print(f'컨센서스가 {nm}: {len(X)}경기 전부 {rec(X, pub, "mid")} | 60↑ {rec([r for r in X if top(r) >= 60], pub, "mid")}')
