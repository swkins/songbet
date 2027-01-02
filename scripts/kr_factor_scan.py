# 농구 송모델에 넣을 요소 찾기 (2027-01-02 사용자 요청) — python3 scripts/kr_factor_scan.py <팀 경기 기록 txt>
#  경기마다 (실제 점수차 − 마감 배당 예상 점수차)를 두 팀 요소 차이로 설명되나. z 2↑가 눈여겨볼 값, 앞·뒤 절반이 같은 방향이어야 함
#  기록 줄 = 리그|날짜|팀|상대|H/A|pts|fgm|fga|tpm|tpa|ftm|fta|reb|ast|stl|tov|팀 분|최다 분|선수:분:득점 …
import sys, math
from collections import defaultdict
from datetime import date
import numpy as np
ns = {}; a0 = sys.argv[:]; sys.argv = ['x']; exec(open('scripts/kr_song_backtest.py').read().split('if __name__')[0], ns); sys.argv = a0
nm, ND, SD = ns['nm'], ns['ND'], ns['SD']
B = {}
for l in open(sys.argv[1]):
    f = l.rstrip('\n').split('|'); v = list(map(float, f[5:18])); B[f[0], f[1], nm(f[2])] = v + [{p.split(':')[0]: tuple(map(float, p.split(':')[1:])) for p in f[18].split()}]
W4 = [4, 3, 2, 1]
def wm(v, w=W4): v = v[::-1][:len(w)]; return sum(a * b for a, b in zip(w, v)) / sum(w[:len(v)]) if v else 0.
mean = lambda v: float(np.mean(v)) if len(v) else 0.
def team(H, d, home, opp, avg):
    r = [q['r'] for q in H]; q = H[-1]; n = lambda k: sum((d - x['d']).days <= k for x in H); F = {}
    F['경기력 최근4 (4321)'] = wm(r); F['경기력 최근2'] = wm(r, [2, 1]); F['경기력 최근6'] = wm(r, [6, 5, 4, 3, 2, 1]); F['경기력 최근10'] = mean(r[-10:]); F['경기력 시즌 전체'] = mean(r)
    F['경기력 15점 상한'] = wm([max(-15, min(15, x)) for x in r]); F['직전 경기만'] = r[-1]; F['최근4 − 시즌(상승세)'] = mean(r[-4:]) - mean(r)
    F['같은 장소(홈/원정) 최근4'] = mean([x['r'] for x in H if x['h'] == home][-4:])
    F['백투백'] = float((d - q['d']).days == 1); F['쉰 날(4일까지)'] = float(min(4, (d - q['d']).days)); F['5일 3경기째'] = float(n(4) >= 2); F['7일 4경기째'] = float(n(6) >= 3); F['오래 쉼 6일↑'] = float((d - q['d']).days >= 6)
    k = 0
    for x in H[::-1]:
        if x['h']: break
        k += 1
    F['원정 3연전째↑'] = float(not home and k >= 2); F['이동(장소 바뀜)'] = float(x['h'] != home) if False else float(q['h'] != home)
    s = 0; w = q['m'] > 0
    for x in H[::-1]:
        if (x['m'] > 0) != w: break
        s += 1
    F['3연승↑'] = float(w and s >= 3); F['3연패↑'] = float(not w and s >= 3); F['직전 15점↑ 대승'] = float(q['m'] >= 15); F['직전 15점↑ 대패'] = float(q['m'] <= -15); F['직전 5점↓ 승'] = float(0 < q['m'] <= 5); F['직전 5점↓ 패'] = float(-5 <= q['m'] < 0)
    F['접전 운 최근4'] = wm([(1. if x['m'] > 0 else -1.) * (abs(x['m']) <= 5) for x in H]); F['시즌 접전 운'] = mean([(1. if x['m'] > 0 else -1.) for x in H if abs(x['m']) <= 5])
    z = [x for x in H if x['o'] == opp]; F['지난 맞대결 경기력'] = z[-1]['r'] if z else 0.; F['지난 맞대결 패(복수전)'] = float(bool(z) and z[-1]['m'] < 0); F['들쭉날쭉(편차)'] = float(np.std(r[-8:])); F['직전 상대 강함'] = -q['e']
    T = [x['b'] for x in H if x['b']]
    if len(T) >= 4 and all(x['b'] for x in H[-4:]):
        R = [x for x in H if x['b']]; me = lambda g, L: wm([g(x) for x in R[-4:]])
        tp = avg['tp']; ft = avg['ft']; own = lambda x: 3 * (x['b'][3] - tp * x['b'][4]); op = lambda x: 3 * (x['c'][3] - tp * x['c'][4])
        F['＊3점 운(내 팀)'] = wm([own(x) for x in R]); F['＊3점 운(상대가 넣은)'] = wm([op(x) for x in R]); F['＊3점 운 합'] = F['＊3점 운(내 팀)'] - F['＊3점 운(상대가 넣은)']
        F['＊3점 운 뺀 경기력'] = wm([x['r'] - own(x) + op(x) for x in R]); F['＊상대 자유투 운'] = wm([x['c'][5] - ft * x['c'][6] for x in R])
        F['＊리바운드 차'] = wm([x['b'][7] - x['c'][7] for x in R]); F['＊턴오버 차(적을수록+)'] = wm([x['c'][10] - x['b'][10] for x in R]); F['＊야투 시도 차'] = wm([x['b'][2] - x['c'][2] + .44 * (x['b'][6] - x['c'][6]) for x in R]); F['＊2점 성공률 차'] = wm([100 * ((x['b'][1] - x['b'][3]) / max(1, x['b'][2] - x['b'][4]) - (x['c'][1] - x['c'][3]) / max(1, x['c'][2] - x['c'][4])) for x in R]); F['＊어시스트 차'] = wm([x['b'][8] - x['c'][8] for x in R]); F['＊3점 시도 차'] = wm([x['b'][4] - x['c'][4] for x in R])
        F['＊직전 연장'] = float(R[-1]['b'][11] > 212); F['＊주전 최다 출전 분(직전)'] = R[-1]['b'][12]
        P = [x['b'][13] for x in R[-6:]]; c = defaultdict(list)
        for p in P[:-1]:
            for k2, (mi, pt) in p.items(): c[k2].append((mi, pt))
        top = sorted(c, key=lambda k2: -sum(x[1] for x in c[k2]))[:3]; F['＊득점 1~3위 직전 결장 수'] = float(sum(P[-1].get(k2, (0, 0))[0] < 8 for k2 in top)); F['＊득점 1위 직전 결장'] = float(P[-1].get(top[0], (0, 0))[0] < 8) if top else 0.
        F['＊득점 1~3위 최근3 평균 분'] = mean([sum(p.get(k2, (0, 0))[0] for k2 in top) / 3 for p in P[-3:]]); F['＊득점 1위 비중'] = mean([max((v[1] for v in p.values()), default=0) / max(1, sum(v[1] for v in p.values())) for p in P])
    return F
def load(lg):
    G = []
    for l in open('scripts/kr_line_games.txt'):
        f = l.strip().split('|')
        if f[0] == lg and f[6] != '-': G.append((date.fromisoformat(f[1]), nm(f[2]), nm(f[3]), int(f[4]) - int(f[5]), float(f[6]), float(f[7])))
    G.sort(key=lambda g: g[0]); X = [v for k, v in B.items() if k[0] == lg]; avg = {'tp': sum(v[3] for v in X) / sum(v[4] for v in X), 'ft': sum(v[5] for v in X) / sum(v[6] for v in X)}; H = defaultdict(list); R = []
    for d, h, a, m, oh, oa in G:
        s = d.year + (d.month >= 9); p = oa / (oh + oa); e = SD[lg] * ND.inv_cdf(p); A, C = H[s, h], H[s, a]
        if min(len(A), len(C)) >= 3: R.append(dict(s=s, d=d, m=m, e=e, oh=oh, oa=oa, p=p, h=team(A, d, True, a, avg), a=team(C, d, False, h, avg)))
        b, c = B.get((lg, str(d), h)), B.get((lg, str(d), a)); b, c = (b, c) if b and c else (None, None)
        A.append(dict(d=d, r=m - e, m=m, e=e, h=True, o=a, b=b, c=c)); C.append(dict(d=d, r=e - m, m=-m, e=-e, h=False, o=h, b=c, c=b))
    return R
def zz(x, y): x = x - 0; b = (x @ y) / (x @ x); return b, b / math.sqrt(((y - b * x) ** 2).sum() / (len(x) - 1) / (x @ x))
if __name__ == '__main__':
    for lg in ('KBL', 'WKBL'):
        R = load(lg); hb = mean([r['m'] - r['e'] for r in R]); print(f'\n{lg} {len(R)}경기 (홈이 배당보다 {hb:+.2f}점)'); rows = []
        for k in dict.fromkeys(k for r in R for k in r['h']):
            Q = [r for r in R if k in r['h'] and k in r['a']]; x = np.array([r['h'][k] - r['a'][k] for r in Q]); y = np.array([r['m'] - r['e'] - hb for r in Q])
            if (x != 0).sum() < 20: continue
            b, z = zz(x, y); n = len(Q) // 2; z1 = zz(x[:n], y[:n])[1] if (x[:n] != 0).sum() > 5 else 0; z2 = zz(x[n:], y[n:])[1] if (x[n:] != 0).sum() > 5 else 0
            c = x != 0; t = np.quantile(abs(x[c]), .5) if len(set(abs(x[c]))) > 3 else 0; c = c & (abs(x) >= t); w = int(((y + hb)[c] * np.sign(b * x[c]) > 0).sum()); rows.append((abs(z), f'  {k:20s} {int((x != 0).sum()):5d}경기 계수 {b:+.3f} z {z:+.1f} (앞 {z1:+.1f} 뒤 {z2:+.1f}) 좋은 쪽 핸디 {w}/{c.sum()} {100 * w / c.sum():.0f}%'))
        for _, s in sorted(rows, reverse=True): print(s)
