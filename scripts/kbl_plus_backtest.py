# KBL·WKBL 무지성 역배 플핸 백테스트 (2026-12-25 사용자 요청 — 몇 점 플핸부터 롤링용으로 나은지)
#  과거 5시즌 KBL은 승패 배당만 있어서 기준점을 추정한다: 기준점 = S × 정규분포 역함수(마진 뺀 정배 승률), S는 이번 시즌 피나클 승패·핸디 쌍으로 맞춤.
#  → 가장 가까운 .5 기준점에서 역배 플핸 적중률. 배당은 1.85~1.95 가정 (기본 1.90). WKBL 과거 배당 자료는 없음 → 이번 시즌 피나클만.
import re, sys, math, random
from statistics import NormalDist
N = NormalDist(); inv = N.inv_cdf
K = [tuple(map(float, x)) for x in re.findall(r'\[([\d.]+),([\d.]+),(\d+),(\d+),(\d+)\]', open('src/data/kblGames.ts').read())]
# 이번 시즌: 리그|날짜|홈점수-원정점수|4시간 전 기준점|마지막 기준점|홈 승 배당,원정 승 배당(마지막) — 피나클, 2026-12-03~24
NOW = """K|1203|82-79|-3|-2| K|1203|81-73||1.5| K|1204|93-94|-1.5|-1.5| K|1204|85-69|-4.5|-4.5| K|1205|68-91|3|4| K|1205|58-73|-3.5|-4.5| K|1205|65-82|-4|-4| K|1206|101-102|-2.5|-2| K|1206|82-69|1|1| K|1206|79-74|-5|-5| K|1207|85-61|-3|-3| K|1208|86-70|-9.5|-10.5| K|1209|78-86|2|1| K|1210|86-81|1|1| K|1211|87-81|-1|-3.5| K|1212|94-81|-6.5|-6.5| K|1212|81-76|-4|-4| K|1212|73-92|2|2| K|1213|69-64|-3.5|-1| K|1213|96-88|4|4| K|1213|79-100|-2.5|1| K|1214|83-69|-6|-5.5| K|1215|75-92|-3.5|-3|1.69,2.18 K|1216|90-80|3|2.5|2.11,1.75 K|1217|67-70|3|3.5|2.36,1.61 K|1218|71-79|3|2.5|2.13,1.73 K|1219|85-83|-3.5|-5|1.41,2.94 K|1219|80-96|-4.5|-2|1.72,2.14 K|1219|90-101|-1|-1|1.85,1.97 K|1220|92-99|-2|1|1.97,1.85 K|1220|82-76|4.5|4|2.45,1.56 K|1220|69-72|1|1.5|1.99,1.83 K|1221|86-90|3.5|5|2.64,1.5 K|1222|99-96|1.5|2|2.11,1.75 K|1223|105-99|5|3.5|2.3,1.63 K|1224|101-84|-1.5|1|2.06,1.82 K|1224|70-85|-2.5|-3.5|1.65,2.34
W|1204|58-77|3.5|4| W|1205|74-56|3.5|3| W|1205|63-59|-8|-8.5| W|1206|69-73|-3.5|-3.5| W|1207|77-62|-4.5|-3| W|1209|53-69|-1.5|-2.5| W|1211|66-78|6.5|6.5| W|1212|54-63|3|3| W|1212|64-71|-3.5|-3| W|1213|83-62|7|7| W|1214|72-61|-4|-3.5| W|1216|59-73|-6.5|-6.5|1.38,3.2 W|1218|81-86|-2|-3|1.69,2.24 W|1219|81-63|-3.5|-4.5|1.52,2.58 W|1219|77-80|5.5|5.5|3.09,1.38 W|1220|58-68|-6|-6|1.39,3.06 W|1221|47-72|2|2|2.09,1.76 W|1223|73-62|-6.5|-7.5|1.31,3.65"""
now = []
for r in NOW.split():
    lg, d, sc, l4, lc, ml = r.split('|'); h, a = map(int, sc.split('-'))
    now.append((lg, d, h - a, float(l4) if l4 else None, float(lc), tuple(map(float, ml.split(','))) if ml else None))
nv = lambda h, a: (1 / h) / (1 / h + 1 / a)
# 피나클 승패·핸디 동시 기록 (이번 시즌 12/3~24, 기준점별 평균: 리그, 기준점, 경기 수, 정배 승률, 정배 커버 확률 — 마진 뺌)
PAIR = [('K',1,4,.5175,.5065),('K',1.5,4,.5159,.4935),('K',2,6,.5411,.4959),('K',2.5,3,.5599,.5025),('K',3,5,.5637,.4892),('K',3.5,10,.5926,.4975),('K',4,5,.6220,.5078),('K',4.5,2,.6238,.4865),('K',5,3,.6615,.5068),('K',5.5,1,.6823,.5),('K',6,1,.6823,.483),
 ('W',1,1,.5066,.4948),('W',2,2,.5457,.5053),('W',3,1,.5732,.5),('W',3.5,1,.6012,.5069),('W',4.5,1,.6271,.4934),('W',5.5,1,.6818,.5167),('W',6,2,.6925,.4979),('W',6.5,2,.7125,.5110),('W',7.5,1,.7359,.4909)]
def fit(lgs):  # 공정 기준점(양쪽 50%) = A + B × inv(정배 승률)
    P = [(inv(p), l + (c - .5) / .035, n) for g, l, n, p, c in PAIR if g in lgs]
    w = sum(n for *_, n in P); mx = sum(x*n for x,_,n in P)/w; my = sum(y*n for _,y,n in P)/w
    B = sum(n*(x-mx)*(y-my) for x,y,n in P)/sum(n*(x-mx)**2 for x,_,n in P); return my - B*mx, B
def stat(v, odds=1.90):
    if not v: return '-'
    p = sum(v) / len(v); return f'{sum(v):3d}/{len(v):3d} {p*100:5.1f}% 1.85 {(p*1.85-1)*100:+6.1f} · 1.90 {(p*1.9-1)*100:+6.1f} · 1.95 {(p*1.95-1)*100:+6.1f} (±{196*math.sqrt(p*(1-p)/len(v)):.0f}%p)'
SK = fit('KW'); print('기준점 환산식 (KBL+WKBL)', SK, 'KBL만', fit('K'))
def line(S, p): return S[0] + S[1] * inv(max(p, 1 - p))
def rows(S):
    o = []
    for h, a, hs, as_, s in K:
        if h == a: continue
        p = nv(h, a); fh = p > .5; L = line(S, p); fm = (hs - as_) * (1 if fh else -1)
        o.append((L, math.floor(L) + .5, fm, fh, int(s)))
    return o
for S in (fit('K'), (SK[0], SK[1]*.93), SK, (SK[0], SK[1]*1.07)):
    R = rows(S); print(f'\n== 과거 5시즌 KBL {len(R)}경기, 식 {S[0]:.2f} + {S[1]:.1f}z — 추정 기준점별 역배 플핸 · 정배 평균 점수차')
    for b in (.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5):
        v = [r for r in R if (r[1] == b if b < 7.5 else r[1] >= b)]
        print(f'+{b}{"↑" if b==7.5 else " "}', stat([r[2] < r[1] for r in v]), f'예상 {sum(r[0] for r in v)/len(v):.1f} 실제 {sum(r[2] for r in v)/len(v):.1f}')
R = rows(SK)
print('\n== 묶음 · 시즌별 (적중 / 경기)')
for nme, f in {'0.5~1.5': lambda b: b <= 1.5, '2.5~3.5': lambda b: 2.5 <= b <= 3.5, '2.5~4.5': lambda b: 2.5 <= b <= 4.5, '3.5~4.5': lambda b: 3.5 <= b <= 4.5, '4.5~6.5': lambda b: 4.5 <= b <= 6.5, '2.5↑': lambda b: b >= 2.5, '3.5↑': lambda b: b >= 3.5, '4.5↑': lambda b: b >= 4.5, '전체': lambda b: True}.items():
    v = [r for r in R if f(r[1])]
    print(f'{nme:8s}', stat([r[2] < r[1] for r in v]), '|', ' '.join(f'{s%100}:{100*sum(r[2]<r[1] for r in v if r[4]==s)/max(1,sum(r[4]==s for r in v)):.0f}%({sum(r[4]==s for r in v)})' for s in range(2022, 2027)))
    for hn, fh in (('역배 홈', False), ('역배 원정', True)): print('    ', hn, stat([r[2] < r[1] for r in v if r[3] == fh]))
print('\n== 기준점보다 반 점~1점 더/덜 받을 때 (2.5~4.5 구간)')
for d in (-1, 0, 1): print(d, stat([r[2] < r[1] + d for r in R if 2.5 <= r[1] <= 4.5]))
print('\n== 추정 기준점 2.5 미만: 역배 승 vs 정배 승 (실제 배당)')
D = [(h, a, hs, as_) for h, a, hs, as_, s in K if h != a and line(SK, nv(h, a)) < 2]
for nme, f in (('역배', lambda h, a: h > a), ('정배', lambda h, a: h < a), ('홈', lambda h, a: True), ('원정', lambda h, a: False)):
    pr = [((h if f(h, a) else a) if (hs > as_) == f(h, a) else 0) - 1 for h, a, hs, as_ in D]; print(nme, len(pr), f'{sum(x>-1 for x in pr)/len(pr)*100:.1f}% {sum(pr)/len(pr)*100:+.1f}%')
if len(sys.argv) > 1:   # NBA 2011-21 실제 마감 기준점 (scripts/nba_backtest.py 자료)
    sys.path.insert(0, 'scripts'); import nba_backtest as nb
    print('\n== NBA 10시즌 실제 마감 기준점별 플핸 (정수는 그 기준점, 적특 뺌)')
    G = nb.load(sys.argv[1])
    for b in [x / 2 for x in range(2, 16)]:
        v = [(-(g['hs'] - g['as_']) if g['spc'] < 0 else g['hs'] - g['as_']) for g in G if abs(g['spc']) == b]; print(b, stat([x + b > 0 for x in v if x + b]))
print('\n== 이번 시즌 피나클 실제 기준점 (정수는 +.5 받음)')
for lg in 'KW':
    for t, i in (('4시간 전', 3), ('마감', 4)):
        for nme, lo, hi in (('+2 이하', 0, 2.4), ('2.5~3.5', 2.5, 3.5), ('4~5', 4, 5), ('5.5↑', 5.5, 99), ('2.5↑', 2.5, 99)):
            v = [r for r in now if r[0] == lg and r[i] and lo <= abs(r[i]) <= hi]
            L = lambda x: x if x % 1 else x + .5
            print(lg, t, nme, stat([-r[2] * (-1 if r[i] > 0 else 1) + L(abs(r[i])) > 0 for r in v]))
print('\n== 홈 역배 / 원정 역배 플핸 시즌별 · 환산식 흔들기')
for S in (SK, (SK[0], SK[1]*.93), (SK[0], SK[1]*1.07)):
    R = rows(S)
    for hn, fh in (('역배 홈', False), ('역배 원정', True)):
        for lo, hi in ((2.5, 3.5), (3.5, 4.5), (2.5, 4.5), (2.5, 6.5), (3.5, 6.5)):
            v = [r for r in R if r[3] == fh and lo <= r[1] <= hi]
            print(f'{S[1]:.1f}z {hn} {lo}~{hi}', stat([r[2] < r[1] for r in v]), '|', ' '.join(f'{sum(r[2]<r[1] for r in v if r[4]==s)}/{sum(r[4]==s for r in v)}' for s in range(2022, 2027)))
for r in now:
    if abs(r[3] or r[4]) >= 2.5: L = r[3] or r[4]; print(r[0], r[1], '홈역배' if L > 0 else '원정역배', L, r[2], 'O' if r[2]*(1 if L>0 else -1) + (abs(L) if L % 1 else abs(L)+.5) > 0 else 'X')
