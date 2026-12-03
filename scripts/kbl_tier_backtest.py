# KBL·WKBL 체급 방식 백테스트 (2026-12-03 사용자 요청 — 득점 같은 양 말고 성공률 같은 효율로, V리그처럼)
# 데이터: player_game_stats (league, game_id, date, team, is_home, player_id, pos, min, pts, reb, ast, stl, blk, tov, fgm, fga, tpm, tpa, ftm, fta, foreign)
#   → rows.json (MCP execute_sql json_agg 결과를 저장한 것)
# 방법 (실제 쓰는 상황과 같게): 시즌마다 경기 순서대로, 그 경기 전까지 이번 시즌 누적 기록으로 선수 체급을 만들고
#   팀 전력 = 그날 뛴 선수 중 평균 출전시간 상위 8명의 체급을 평균 출전시간으로 가중 평균.
#   예측 마진 = 홈 이점 + 팀 레이팅 차(rk 0.05, 이번 시즌만) + k × 팀 전력 차. k는 2025-26 앞 절반으로 고르고 뒤 절반 + 2026-27로 확인.
#   '팀 전력만'(레이팅 없이)도 같이 — 체급 자체가 얼마나 맞는지.
# 체급 후보:
#   A 지금: 경기당 게임스코어 평균 (n/(n+3) 리그 평균 쪽으로)
#   B 36분당 게임스코어 (출전 분 m/(m+M) 당김)
#   C 포지션별 균형 점수(V리그 방식): 같은 리그·포지션 그룹 안 z점수(±3) 평균 —
#     트루 슈팅% · 36분당 리바운드·어시스트·스틸·블록 · 36분당 턴오버(−, 0.5배) [+ 공격 점유율 w배]
#     KBL 그룹 G·F·C, WKBL G·(F+C). 분 m/(m+M)으로 −0.6 쪽 당김.
import json, sys, math, statistics as stt
from collections import defaultdict

rows = json.load(open(sys.argv[1]))
HCA = {'KBL': 2.0, 'WKBL': 0.5}
def season_of(d): y, m = int(d[:4]), int(d[5:7]); return y + 1 if m >= 8 else y
G = {}
for r in rows:
    lg, gid, d, team, home, pid, pos, mins = r[:8]
    st = [float(x or 0) for x in r[8:20]]
    g = G.setdefault((lg, gid), {'lg': lg, 'd': d, 's': season_of(d), 'T': {}})
    t = g['T'].setdefault(team, {'home': home, 'pts': 0, 'pl': [], 'tot': [0.0] * 12, 'min': 0.0})
    t['pts'] += st[0]
    for i in range(12): t['tot'][i] += st[i]
    t['min'] += float(mins or 0)
    if (mins or 0) > 0: t['pl'].append((pid, pos, float(mins), st))
games = sorted([g for g in G.values() if len(g['T']) == 2], key=lambda g: (g['lg'], g['s'], g['d']))

def grp(lg, pos):
    p = (pos or 'F')[0]
    if lg == 'WKBL': return 'G' if p == 'G' else 'B'
    return {'G': 'G', 'F': 'F', 'C': 'C'}.get(p, 'F')

def gmsc(s):  # pts reb ast stl blk tov fgm fga tpm tpa ftm fta
    pts, reb, ast, stl, blk, tov, fgm, fga, tpm, tpa, ftm, fta = s
    return pts + .4 * fgm - .7 * fga - .4 * (fta - ftm) + .5 * reb + .7 * ast + stl + .7 * blk - tov

def tiers(P, lg, method, M=150, wu=0.0, ts_w=1.0, kw_ex=1.0, kw_vol=0.0, wmin=0.0):
    """P: {pid: {'n','min','s'(12 합),'gm'(게임스코어 합),'pos','tmin','tuse'}} → {pid: tier}"""
    out = {}
    if method == 'A':
        mu = stt.mean([v['gm'] / v['n'] for v in P.values()]) if P else 0
        for p, v in P.items(): out[p] = (v['gm'] + mu * 3) / (v['n'] + 3)
        return out
    if method == 'B':
        tot = sum(v['gm'] for v in P.values()) / max(1, sum(v['min'] for v in P.values())) * 36
        for p, v in P.items(): out[p] = (v['gm'] / v['min'] * 36 * v['min'] + tot * M) / (v['min'] + M)
        return out
    if method == 'E':   # 경기당, 득점 대신 '리그 평균 효율보다 더 낸 득점' + 나머지는 게임스코어 그대로
        S = [sum(v['s'][i] for v in P.values()) for i in range(12)]
        lts = S[0] / (2 * (S[7] + .44 * S[11])) if S[7] else .5
        val = {}
        for p, v in P.items():
            pts, reb, ast, stl, blk, tov, fgm, fga, tpm, tpa, ftm, fta = v['s']
            val[p] = (kw_ex * (pts - lts * 2 * (fga + .44 * fta)) + kw_vol * pts * .3 + .5 * reb + .7 * ast + stl + .7 * blk - tov) / v['n']
        mu = stt.mean(val.values())
        return {p: (val[p] * v['n'] + mu * 3) / (v['n'] + 3) for p, v in P.items()}
    # C
    met = {}
    for p, v in P.items():
        pts, reb, ast, stl, blk, tov, fgm, fga, tpm, tpa, ftm, fta = v['s']; m = v['min']
        tsa = fga + .44 * fta
        use = (fga + .44 * fta + tov) / v['tuse'] * (v['tmin'] / 5) / m if v['tuse'] and m else None   # 코트 위 공격 점유율
        met[p] = {'ts': pts / (2 * tsa) if tsa >= 5 else None, 'reb': reb / m * 36, 'ast': ast / m * 36, 'stl': stl / m * 36, 'blk': blk / m * 36,
                  'tov': tov / m * 36, 'use': use, 'mpg': m / v['n']}
    keys = [('ts', 1, ts_w), ('reb', 1, 1), ('ast', 1, 1), ('stl', 1, 1), ('blk', 1, 1), ('tov', -1, .5)] + ([('use', 1, wu)] if wu else []) + ([('mpg', 1, wmin)] if wmin else [])
    by = defaultdict(list)
    for p, v in P.items(): by[grp(lg, v['pos'])].append(p)
    for g, ps in by.items():
        Z = {}
        for k, _, _ in keys:
            xs = [met[p][k] for p in ps if P[p]['min'] >= 60 and met[p][k] is not None]
            Z[k] = (stt.mean(xs), stt.pstdev(xs) or 1) if len(xs) >= 3 else (0, 1)
        for p in ps:
            num = den = 0
            for k, d, w in keys:
                den += w
                if met[p][k] is not None: num += w * max(-3, min(3, d * (met[p][k] - Z[k][0]) / Z[k][1]))
            z = num / den; m = P[p]['min']
            out[p] = z * m / (m + M) - .6 * M / (m + M)
    return out

def run(lg, method, **kw):
    X = []; season = None
    for g in games:
        if g['lg'] != lg: continue
        if g['s'] != season: season = g['s']; R, P = {}, {}
        (h, th), (a, ta) = sorted(g['T'].items(), key=lambda kv: not kv[1]['home'])
        T = tiers(P, lg, method, **kw) if P else {}
        def strength(t):
            c = sorted([(P[p]['min'] / P[p]['n'], T[p]) for p, *_ in t['pl'] if p in P and P[p]['n'] >= 1], reverse=True)[:8]
            return sum(w * x for w, x in c) / sum(w for w, _ in c) if c else None
        Sh, Sa = strength(th), strength(ta)
        m = th['pts'] - ta['pts']
        base = HCA[lg] + R.get(h, 0) - R.get(a, 0)
        if Sh is not None and Sa is not None: X.append((g['s'], g['d'], base, Sh - Sa, m))
        e = m - base
        R[h] = R.get(h, 0) + .05 * e / 2; R[a] = R.get(a, 0) - .05 * e / 2
        for t, o in ((th, ta), (ta, th)):
            tuse = t['tot'][7] + .44 * t['tot'][11] + t['tot'][5]
            for p, pos, mins, s in t['pl']:
                v = P.setdefault(p, {'n': 0, 'min': 0.0, 's': [0.0] * 12, 'gm': 0.0, 'pos': pos, 'tmin': 0.0, 'tuse': 0.0})
                v['n'] += 1; v['min'] += mins; v['gm'] += gmsc(s); v['pos'] = pos
                for i in range(12): v['s'][i] += s[i]
                v['tmin'] += t['min'] * mins / max(1, t['min']) * 5   # 그 선수가 뛴 시간 동안의 팀 분(×5명)
                v['tuse'] += tuse * mins / max(1, t['min']) * 5
    return X

def split(X, lg):
    s0 = min(x[0] for x in X); first = sorted([x for x in X if x[0] == s0], key=lambda x: x[1])
    half = first[len(first) // 2][1]
    tr = [x for x in X if x[0] == s0 and x[1] < half]; te = [x for x in X if not (x[0] == s0 and x[1] < half)]
    return tr, te

def mae(xs, k, use_rate): return sum(abs(x[4] - ((x[2] if use_rate else HCA_[0]) + k * x[3])) for x in xs) / len(xs)
def acc(xs, k, use_rate): return sum(1 for x in xs if ((x[2] if use_rate else HCA_[0]) + k * x[3]) * x[4] > 0) / len(xs)
HCA_ = [0]

def report(lg, name, X):
    HCA_[0] = HCA[lg]
    tr, te = split(X, lg)
    out = []
    for use_rate in (False, True):
        ks = [i * .05 for i in range(0, 801)]
        k = min(ks, key=lambda k: mae(tr, k, use_rate))
        out.append((mae(te, k, use_rate), acc(te, k, use_rate), k))
    print(f'{lg} {name:34s} 팀 전력만 MAE {out[0][0]:.3f} 적중 {out[0][1]*100:.1f}% (k {out[0][2]:.2f}) | 레이팅+전력 {out[1][0]:.3f} {out[1][1]*100:.1f}% (k {out[1][2]:.2f}) | 확인 {len(te)}경기')

if __name__ == '__main__':
    for lg in ('KBL', 'WKBL'):
        Xr = run(lg, 'A'); HCA_[0] = HCA[lg]; tr, te = split(Xr, lg)
        print(f'{lg} 레이팅만 MAE {mae(te, 0, True):.3f} 적중 {acc(te, 0, True)*100:.1f}%')
        report(lg, 'A 지금 (경기당 게임스코어)', Xr)
        for M in (100, 200):
            report(lg, f'B 36분당 게임스코어 M{M}', run(lg, 'B', M=M))
        for M in (100, 150, 250):
            for wu in (0, .5, 1):
                report(lg, f'C 균형 M{M} 점유율{wu}', run(lg, 'C', M=M, wu=wu))
        for wmin in (1, 2, 3):
            report(lg, f'C 균형 M150 점유율0.5 + 출전시간{wmin}', run(lg, 'C', M=150, wu=.5, wmin=wmin))
        for ex, vol in ((1, 0), (1, .5), (1.5, 0), (2, 0)):
            report(lg, f'E 경기당 효율득점{ex} 득점양{vol}', run(lg, 'E', kw_ex=ex, kw_vol=vol))
