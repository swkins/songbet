# 송모델 V2 vs 팀 체급(100점) — 같은 경기·같은 기준점 (2027-01-02 사용자 요청) — python3 scripts/kr_power_vs_song.py <팀 기록 txt> <KBL 출전시간 txt>
#  V2 계수는 이 자료로 고른 것이라 V2가 조금 유리한 비교
import sys, math
bx, mn = sys.argv[1:3]; P = {}; sys.argv = ['x', bx]; exec(open('scripts/kr_power_backtest.py').read().split("if __name__ == '__main__'")[0], P)
M = {}; sys.argv = ['x', mn]; exec(open('scripts/kr_song_backtest.py').read().split('if __name__')[0], M)
np, ND, nm, ln, date, defaultdict = (P[k] for k in ('np', 'ND', 'nm', 'ln', 'date', 'defaultdict')); B = {}
for l in open(bx): f = l.split('|'); B[f[0], f[1], nm(f[2])] = (float(f[8]), float(f[9]))
def rows(lg, hca):
    X = [v for k, v in B.items() if k[0] == lg]; tp = sum(v[0] for v in X) / sum(v[1] for v in X); G = P['load'](lg); S = defaultdict(list); H = defaultdict(list); C = {}; R = []
    for d, h, a, m, oh, oa in G:
        s = d.year + (d.month >= 9); Q = [q for q in S[s] if q[0] < d]; n = lambda t: sum(t in q[1:3] for q in Q); A, Z = H[s, h], H[s, a]
        if oh: p = oa / (oh + oa); e = P['SD'][lg] * ND.inv_cdf(p)
        if oh and min(n(h), n(a)) >= 6 and min(len(A), len(Z)) >= 3:
            if (s, d) not in C: C[s, d] = P['rate'](Q, d, 40, 2, hca, 99)
            r = C[s, d]; cl = lambda L: sum((1 if q[1] > 0 else -1) for q in L if abs(q[1]) <= 5) / (sum(abs(q[1]) <= 5 for q in L) + 4); th = lambda L: (lambda v: sum(v) / len(v) if v else 0)([q[3] for q in L if q[3] is not None][-2:]); b2 = lambda L: float((d - L[-1][2]).days == 1)
            adj = -.19 * (b2(A) - b2(Z)) - .3 * (cl(A) - cl(Z)) - .02 * (th(A) - th(Z)) - (.59 * (M['out'](h, d) - M['out'](a, d)) if lg == 'KBL' else 0); z = .018 * (M['wm']([q[0] for q in A]) - M['wm']([q[0] for q in Z])) + adj
            q = P['O'].get((str(d), m)) if lg == 'KBL' else None; L = ln(p); mid = (ln(q[1] / (q[0] + q[1])) + L) / 2 if q else None; lo = math.log(p / (1 - p)); pw = hca + r[h] - r[a]; sg = lambda x: 1 / (1 + math.exp(-x)); E = P['SD'][lg]
            R.append(dict(s=s, m=m, L=L, mid=mid, oh=oh, oa=oa, p=p, v2=z / .13, pvv=sg(lo + z), pw=pw - e, ppw=ND.cdf(pw / E), pa=pw + adj / .13 - e, ppa=ND.cdf((pw + adj / .13) / E)))
        b, c = B.get((lg, str(d), h)), B.get((lg, str(d), a)); u = (b[0] - c[0] - tp * (b[1] - c[1])) * 3 if b and c else None
        if oh: A.append((m - e, m, d, u)); Z.append((e - m, -m, d, -u if u is not None else None))
        S[s].append((d, h, a, m, oh, oa))
    return R
def hc(R, k, line='L', lo=0):
    v = []
    for r in R:
        L = r[line]
        if L is None or r['m'] == L or abs(r[k]) < lo or r[k] == 0: continue
        side = r[k] > 0; v.append((r['m'] > L) == side)
    return f'{sum(v)}/{len(v)} {100 * np.mean(v):.1f}%' if v else '-'
def ml(R, k):
    v = [((r['oh'] if r[k] > 0 else r['oa']) * ((r['m'] > 0) == (r[k] > 0)) - 1) for r in R if (r['oh'] if r[k] > 0 else r['oa']) >= 1.3]; return f'{100 * np.mean(v):+.1f}%({len(v)})'
for lg, hca in (('KBL', 2.5), ('WKBL', 1.5)):
    R = rows(lg, hca); y = np.array([r['m'] > 0 for r in R]); ll = lambda k: -np.mean(np.log([r[k] if t else 1 - r[k] for r, t in zip(R, y)])); print(f'\n{lg} {len(R)}경기 · 배당만 로그 손실 {ll("p"):.4f}')
    for n, k, pk in (('송모델 V2', 'v2', 'pvv'), ('체급', 'pw', 'ppw'), ('체급+조정', 'pa', 'ppa')):
        t = sorted(abs(r[k]) for r in R)[int(len(R) * .75)]; ss = ' '.join(f'{s}:{hc([r for r in R if r["s"] == s], k)}' for s in sorted({r['s'] for r in R}))
        print(f'  {n}: 로그 손실 {ll(pk):.4f} | 마감 {hc(R, k)} 상위25%({t:.1f}점↑) {hc(R, k, "L", t)} | 중간 {hc(R, k, "mid")} 상위25% {hc(R, k, "mid", t)} | 승 {ml(R, k)} | 시즌 {ss}')
    D = [r for r in R if r['v2'] * r['pw'] < 0]; E = [r for r in R if r['v2'] * r['pw'] > 0]; print('  둘이 다른 쪽: V2', hc(D, 'v2'), '체급', hc(D, 'pw'), '· 중간 V2', hc(D, 'v2', 'mid'), '체급', hc(D, 'pw', 'mid'), '| 같은 쪽', hc(E, 'v2'), '중간', hc(E, 'v2', 'mid'))
