# CBA 룰 조정안 비교 (2027-01-02 사용자 요청) — 실제 기준점, 시즌 하나씩 빼고 고르기 + 2021-22~2023-24(흐름 자료 없음, 추정 기준점)로 큰 홈 마핸 확인
import itertools, re, os
from statistics import NormalDist
from cba_flow_backtest import load, rule, st, S, here, q
N = NormalDist(); R = load()
def mk(t0, t1, big, hh, nb, aw):
    # t0 과열 시작, t1 이상은 hh 처리(홈 마핸 big 이상이면 계속 원정), nb = 보통 경기 홈 마핸 big 이상, aw = 원정정배로 시작 & 원정 쪽 5%p↑
    def f(r):
        if r['mv'] >= t0:
            return 'a' if r['mv'] < t1 or r['hl'] <= -big else hh
        if r['hl'] <= -big and r['mv'] > -3: return nb
        if r['po'] < .5 and r['mv'] <= -5: return aw
        return 'h'
    return f
g = dict(지금=mk(8,999,99,None,'h','h'))
rule('지금 (과열 8↑ 원정, 나머지 홈)', R, g['지금'])
rule('늘 홈', R, lambda r: 'h')
for b in (8.5, 9, 10.5): 
    rule(f'① 과열12↑: 홈 마핸 {b}↑만 원정, 나머지 패스', R, mk(8,12,b,None,'h','h'))
    rule(f'① 과열12↑: 홈 마핸 {b}↑만 원정, 나머지 홈', R, mk(8,12,b,'h','h','h'))
    rule(f'② 보통 홈 마핸 {b}↑ 패스', R, mk(8,999,b,None,None,'h')); rule(f'② 보통 홈 마핸 {b}↑ 원정', R, mk(8,999,b,None,'a','h'))
rule('③ 원정정배로 시작 & 원정 쪽 5↑ 패스', R, mk(8,999,99,None,'h',None)); rule('③ … 원정', R, mk(8,999,99,None,'h','a'))
rule('①+② 패스', R, mk(8,12,9,None,None,'h')); rule('①+②+③ 패스', R, mk(8,12,9,None,None,None)); rule('①홈 ②원정 ③원정 (전 경기)', R, mk(8,12,9,'h','a','a')); rule('①홈 ②홈 ③원정 (전 경기)', R, mk(8,12,9,'h','h','a')); rule('①홈 ②홈 ③홈 (전 경기)', R, mk(8,12,9,'h','h','h'))
print('-- 시즌 하나 빼고 고른 조합을 그 시즌에')
G = [(c, mk(*c)) for c in itertools.product((6,8,10), (12,15,999), (9,11,99), (None,'h'), ('h',None,'a'), ('h',None,'a'))]
def sc(f, rs):
    p = [(r, f(r)) for r in rs]; p = [x for x in p if x[1]]; return sum((.9 if r['hc'] == (k == 'h') else -1) for r, k in p), len(p)
tp = tn = bp = bn = 0
for s in S:
    tr = [r for r in R if r['s'] != s]; te = [r for r in R if r['s'] == s]
    c, f = max(G, key=lambda x: sc(x[1], tr)[0]); a, n = sc(f, te); b, m = sc(g['지금'], te); tp += a; tn += n; bp += b; bn += m
    print(s, c, f'고른 것 {a/n*100:+.1f}% ({n}) · 지금 {b/m*100:+.1f}% ({m})')
print(f'합 고른 것 {tp/tn*100:+.1f}% ({tn}) · 지금 {bp/bn*100:+.1f}% ({bn})')
# 기준점 식: 실제 기준점에 맞춤
xs = [(N.inv_cdf(min(max(r['pc'], .03), .97)), -r['hl']) for r in R if abs(r['hl']) < 22]; k = sum(x*y for x, y in xs)/sum(x*x for x, _ in xs)
err = sum(abs(k*x-y) for x, y in xs)/len(xs); print(f'-- 추정 기준점 퍼짐 {k:.1f}, 평균 오차 {err:.2f}점')
L = []
for m in re.findall(r'\[([\d.]+),([\d.]+),(\d+),(\d+),(20\d\d)\]', open(here+'/../src/data/cbaGames.ts').read()):
    h, a, x, y, s = map(float, m); p = q(h, a); ln = k*N.inv_cdf(min(max(p, .02), .98)); b = round(abs(ln)-.5)+.5; b = max(b, 1.5); sg = 1 if p >= .5 else -1
    L.append(dict(s=int(s), hl=-sg*b, hc=x-y > sg*b, hw=x > y, ch=h, ca=a))
for lo, hi, n in ((-99,-12.6,'홈 마핸 13↑'),(-12.6,-8.6,'홈 마핸 9~12.5'),(-8.6,-4.6,'홈 마핸 5~8.5'),(-4.6,0,'홈 마핸 ~4.5'),(0,4.6,'홈 플핸 ~4.5'),(4.6,8.6,'홈 플핸 5~8.5'),(8.6,99,'홈 플핸 9↑'),(-99,99,'전체')):
    f = [r for r in L if lo < r['hl'] <= hi]; o = [r for r in f if r['s'] <= 2024]; w = sum(r['hc'] for r in o)
    print(f"{n:<16} 21-22~23-24 {w}/{len(o)} {w/len(o)*100:.1f}% | 시즌별", ' '.join(f"{100*sum(r['hc'] for r in f if r['s']==s)/max(1,sum(r['s']==s for r in f)):.0f}" for s in range(2022,2027)))
print('-- 큰 마핸은 추정을 실제에 맞춰 다시 (BetExplorer 배당 ↔ 실제 기준점, 같은 경기 점수로 연결, 최근접 40경기 중앙값)')
be = [(float(h), float(a), int(x), int(y), int(s)) for h, a, x, y, s in re.findall(r'\[([\d.]+),([\d.]+),(\d+),(\d+),(20\d\d)\]', open(here+'/../src/data/cbaGames.ts').read())]
key = {}
for r in R: key.setdefault((r['s'], int(r['m']), int(r['tot'])), []).append(r)
P = []
for h, a, x, y, s in be:
    k2 = key.get((s, x-y, x+y))
    if k2 and len(k2) == 1: P.append((N.inv_cdf(q(h, a)), k2[0]['hl'], k2[0]['hc']))
import statistics as T
def est(h, a):
    z = N.inv_cdf(q(h, a)); near = sorted(P, key=lambda t: abs(t[0]-z))[:40]; v = T.median(t[1] for t in near); return (1 if v > 0 else -1)*(round(abs(v)-.5)+.5)
E = [(s, est(h, a), x-y) for h, a, x, y, s in be]
print('맞춘 경기', len(P), '홈 커버', sum(p[2] for p in P)/len(P))
for lo, hi, n in ((-99,-12.6,'홈 마핸 13↑'),(-12.6,-8.6,'홈 마핸 9~12.5'),(-8.6,-4.6,'홈 마핸 5~8.5'),(-4.6,0,'홈 마핸 ~4.5'),(0,4.6,'홈 플핸 ~4.5'),(4.6,8.6,'홈 플핸 5~8.5'),(8.6,99,'홈 플핸 9↑'),(-99,99,'전체')):
    f = [(s, m+l > 0) for s, l, m in E if lo < l <= hi]; o = [w for s, w in f if s <= 2024]
    print(f"{n:<16} 21-22~23-24 {sum(o)}/{len(o)} {sum(o)/len(o)*100:.1f}% | 시즌별", ' '.join(f"{100*sum(w for s,w in f if s==t)/max(1,sum(s==t for s,_ in f)):.0f}" for t in range(2022,2027)))
print('-- 경계 옮겨 보기: 과열 상한 t1 (그 위는 홈, 홈 마핸 9↑면 원정) / 원정정배로 시작 & 원정 쪽 하한')
for t in (10,11,12,13,15): rule(f't1={t}', R, mk(8,t,9,'h','h','h'))
for t in (6,7,8,9,10): rule(f't0={t}', R, mk(t,12,9,'h','h','h'))
for t in (2,3,4,5,6,8,10): st(f'원정정배로 시작 & 원정 쪽 {t}↑ → 원정', [r for r in R if r['po'] < .5 and r['mv'] <= -t], 'a')
st('과열12↑ & 홈 마핸 9↑ → 원정', [r for r in R if r['mv'] >= 12 and r['hl'] <= -9], 'a'); st('과열12↑ & 그 밖 → 홈', [r for r in R if r['mv'] >= 12 and r['hl'] > -9]); st('과열 8~12 → 원정', [r for r in R if 8 <= r['mv'] < 12], 'a')
