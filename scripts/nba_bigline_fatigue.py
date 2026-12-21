# NBA 큰 기준점(정배 7점↑) × 피로 백테스트 (2026-12-21 사용자 요청 — 역배가 백투백·이동 피로일 때 마핸으로 바꿀 수 있는지). 실행: python3 scripts/nba_bigline_fatigue.py <nba_archive_10Y.json> close|open
# NBA 피로 요소 백테스트 (2026-11-26 사용자 요청 — 백투백·장거리 이동·연장·일정 밀집·원정 연전을 더 정밀하게).
# 데이터 = sportsbookreview 아카이브 2011-12~2021-22 정규시즌 (nba_backtest.py와 같은 파일, 날짜·팀·쿼터 점수·오픈/마감 핸디).
#  연장 = 최종 점수 ≠ 쿼터 합. 마감 핸디는 |값| < 25만 (약 930줄은 총점이 잘못 들어가 있음). 2019-20 버블(2020-07 이후)·2020-21은 이동이 비정상이라 따로 표시.
# 두 가지를 본다:
#  ① 실제 효과: 팀 레이팅(지금 앱과 같은 방식, 이번 시즌만 rk 0.05·early 4·홈 2.5)으로 낸 예상 마진의 오차를 피로 요소 차이로 회귀
#     → 우리 모델(시장 안 씀)에 넣을 크기
#  ② 시장 반영: 실제 마진 + 마감 홈 핸디(= 시장 대비 오차)를 같은 요소로 회귀 → 0 근처면 시장이 이미 반영 (베팅 신호 아님)
# 앞 5시즌(2011-15)으로 계수, 뒤(2016-18, 2021)로 확인 — MAE 비교.
import json, math, sys, datetime as dt, statistics as st
ARENA = {  # 닉네임 → (위도, 경도, UTC 대비 시차, 해발 m)
 'Hawks': (33.757, -84.396, 0, 300), 'Celtics': (42.366, -71.062, 0, 0), 'Nets': (40.683, -73.976, 0, 0), 'Hornets': (35.225, -80.839, 0, 230),
 'Bulls': (41.881, -87.674, -1, 180), 'Cavaliers': (41.497, -81.688, 0, 200), 'Mavericks': (32.79, -96.81, -1, 140), 'Nuggets': (39.749, -105.008, -2, 1600),
 'Pistons': (42.341, -83.055, 0, 190), 'Warriors': (37.768, -122.388, -3, 0), 'Rockets': (29.751, -95.362, -1, 15), 'Pacers': (39.764, -86.155, 0, 220),
 'Clippers': (34.043, -118.267, -3, 90), 'Lakers': (34.043, -118.267, -3, 90), 'Grizzlies': (35.138, -90.051, -1, 80), 'Heat': (25.781, -80.188, 0, 0),
 'Bucks': (43.045, -87.917, -1, 190), 'Timberwolves': (44.979, -93.276, -1, 250), 'Pelicans': (29.949, -90.082, -1, 0), 'Knicks': (40.751, -73.993, 0, 0),
 'Thunder': (35.463, -97.515, -1, 360), 'Magic': (28.539, -81.384, 0, 30), 'Seventysixers': (39.901, -75.172, 0, 0), 'Suns': (33.446, -112.071, -2, 330),
 'Trailblazers': (45.532, -122.667, -3, 15), 'Kings': (38.58, -121.5, -3, 10), 'Spurs': (29.427, -98.438, -1, 200), 'Raptors': (43.643, -79.379, 0, 80),
 'Jazz': (40.768, -111.901, -2, 1300), 'Wizards': (38.898, -77.021, 0, 0)}
FIX = {'NewJersey': 'Nets', 'Golden State': 'Warriors', 'LA Clippers': 'Clippers', 'Oklahoma City': 'Thunder'}
def km(a, b):
    r = math.pi / 180; dl = (b[0] - a[0]) * r; dg = (b[1] - a[1]) * r
    x = math.sin(dl / 2) ** 2 + math.cos(a[0] * r) * math.cos(b[0] * r) * math.sin(dg / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))

raw = json.load(open(sys.argv[1]))
games = []
for g in raw:
    h, a = FIX.get(str(g['home_team']), str(g['home_team'])), FIX.get(str(g['away_team']), str(g['away_team']))
    if h not in ARENA or a not in ARENA: continue
    try:
        hs, as_ = int(g['home_final']), int(g['away_final'])
        q = lambda s: sum(int(g[f'{s}_{k}']) for k in ('1stQtr', '2ndQtr', '3rdQtr', '4thQtr'))
        ot = (hs != q('home')) or (as_ != q('away'))
    except Exception: continue
    d = dt.date(int(str(int(g['date']))[:4]), int(str(int(g['date']))[4:6]), int(str(int(g['date']))[6:8]))
    games.append(dict(s=g['season'], d=d, h=h, a=a, hs=hs, as_=as_, ot=ot, cs=(g.get('home_close_spread') if g.get('home_close_spread') is not None and abs(g['home_close_spread']) < 25 else None), os_=g.get('home_open_spread')))
games.sort(key=lambda x: (x['d'], x['h']))

# 팀별 지난 경기 기록 → 각 경기의 팀별 피로 요소
hist = {}
def feats(team, home, g):
    H = [x for x in hist.get(team, []) if x['s'] == g['s']]
    here = ARENA[g['h']]
    f = {}
    if not H: return None
    last = H[-1]; rest = (g['d'] - last['d']).days - 1
    f['b2b'] = 1 if rest == 0 else 0; f['rest'] = rest; f['dist'] = 0
    f['rest1'] = 1 if rest == 1 else 0
    f['rest3p'] = 1 if rest >= 3 else 0
    prev = ARENA[last['loc']]
    dist = km(prev, here); tz = here[2] - prev[2]
    f['km'] = dist / 1000                                  # 직전 경기장 → 오늘 (1000km 단위)
    f['b2b_km'] = f['b2b'] * dist / 1000                   # 백투백 이동 (전날 밤 비행)
    f['tz_east'] = max(0, tz) ; f['tz_west'] = max(0, -tz) # 동쪽(시계 빨라짐)·서쪽 시차
    f['ot1'] = 1 if (rest <= 1 and last['ot']) else 0      # 직전 경기 연장 (2일 안)
    f['b2b_ot'] = f['b2b'] * (1 if last['ot'] else 0)
    n4 = sum(1 for x in H if 0 < (g['d'] - x['d']).days <= 4)
    n6 = sum(1 for x in H if 0 < (g['d'] - x['d']).days <= 6)
    f['g4in6'] = 1 if n4 >= 3 or n6 >= 3 else 0            # 오늘 포함 6일 4경기(=지난 6일 3경기)
    f['g5in7'] = 1 if sum(1 for x in H if 0 < (g['d'] - x['d']).days <= 7) >= 4 else 0
    rt = 0
    for x in reversed(H):
        if x['loc'] == team_home_name(team): break
        rt += 1
    f['road_n'] = 0 if home else rt + 1                     # 원정이면 연전 몇 번째 (1 = 첫 원정)
    f['road3p'] = 1 if (not home and rt + 1 >= 3) else 0
    f['road5p'] = 1 if (not home and rt + 1 >= 5) else 0
    f['home_after_trip'] = 1 if (home and rt >= 3) else 0   # 긴 원정 끝나고 첫 홈
    k7 = 0; seq = [x for x in H if (g['d'] - x['d']).days <= 7] 
    locs = [x['loc'] for x in seq] + [g['h']]
    for i in range(1, len(locs)): k7 += km(ARENA[locs[i - 1]], ARENA[locs[i]])
    f['km7'] = k7 / 1000
    f['alt'] = 1 if (not home and here[3] >= 1000) else 0   # 고지대 원정 (덴버·유타)
    f['b2b_road'] = f['b2b'] * (0 if home else 1)
    return f
def team_home_name(team): return team
def add_hist(g):
    for t, home in ((g['h'], 1), (g['a'], 0)):
        hist.setdefault(t, []).append({'s': g['s'], 'd': g['d'], 'loc': g['h'], 'ot': g['ot']})
# ── 큰 기준점(정배 7점↑) × 피로 ──
rows = []
for g in games:
    h, a = g['h'], g['a']
    fh, fa = feats(h, 1, g), feats(a, 0, g)
    bubble = dt.date(2020, 7, 1) <= g['d'] <= dt.date(2020, 10, 30)
    if fh and fa and not bubble and g['s'] != 2020:
        for kind, sp in (('close', g['cs']), ('open', g['os_'])):
            if sp is None or abs(sp) >= 25 or abs(sp) < 7: continue
            homeFav = sp < 0; L = abs(sp)
            fm = (g['hs'] - g['as_']) * (1 if homeFav else -1)
            res = 1 if fm > L else (-1 if fm < L else 0)
            rows.append(dict(kind=kind, s=g['s'], L=L, home=homeFav, res=res,
                             F=fh if homeFav else fa, D=fa if homeFav else fh))
    add_hist(g)
def stat(rs):
    w = sum(1 for r in rs if r['res'] == 1); l = sum(1 for r in rs if r['res'] == -1)
    n = w + l
    return n, (w / n * 100 if n else 0), ((w * .9091 - l) / n * 100 if n else 0)
def line(name, cond, kind='close'):
    rs = [r for r in rows if r['kind'] == kind and cond(r)]
    n, p, roi = stat(rs); e = [r for r in rs if r['s'] <= 2015]; t = [r for r in rs if r['s'] >= 2016]
    n1, p1, _ = stat(e); n2, p2, _ = stat(t)
    mark = '◎' if p1 > 52.4 and p2 > 52.4 and n >= 60 else ('×' if p1 < 47.6 and p2 < 47.6 and n >= 60 else '')
    print(f"{name:<44} {n:>5}  마핸 {p:5.1f}%  수익 {roi:+5.1f}%  | 앞 {n1:>4} {p1:5.1f}  뒤 {n2:>4} {p2:5.1f} {mark}")
import sys as _s
kind = _s.argv[2] if len(_s.argv) > 2 else 'close'
B = [('7~8.5', 7, 9), ('9~10.5', 9, 11), ('11~12.5', 11, 13), ('13↑', 13, 99)]
def band(c):
    for nm, lo, hi in [('전체', 7, 99)] + B:
        line(f"  {nm}", lambda r, lo=lo, hi=hi: lo <= r['L'] < hi and c(r), kind)
CONDS = [
 ('전체', lambda r: True),
 ('정배 홈', lambda r: r['home']), ('정배 원정', lambda r: not r['home']),
 ('역배 백투백 & 정배 아님', lambda r: r['D']['b2b'] and not r['F']['b2b']),
 ('정배 백투백 & 역배 아님', lambda r: r['F']['b2b'] and not r['D']['b2b']),
 ('둘 다 백투백', lambda r: r['F']['b2b'] and r['D']['b2b']),
 ('역배 백투백 + 전날 이동 800km↑', lambda r: r['D']['b2b'] and r['D']['km'] >= .8 and not r['F']['b2b']),
 ('역배 백투백 원정(정배 홈)', lambda r: r['D']['b2b'] and not r['F']['b2b'] and r['home']),
 ('휴식 정배가 2일+ 더', lambda r: r['F']['rest'] - r['D']['rest'] >= 2),
 ('휴식 정배가 1일 더', lambda r: r['F']['rest'] - r['D']['rest'] == 1),
 ('휴식 같음', lambda r: r['F']['rest'] == r['D']['rest']),
 ('휴식 역배가 1일+ 더', lambda r: r['D']['rest'] - r['F']['rest'] >= 1),
 ('역배 6일 4경기(밀집)·정배 아님', lambda r: r['D']['g4in6'] and not r['F']['g4in6']),
 ('정배 6일 4경기·역배 아님', lambda r: r['F']['g4in6'] and not r['D']['g4in6']),
 ('역배 원정 3연전째+', lambda r: r['D']['road_n'] >= 3),
 ('역배 원정 5연전째+', lambda r: r['D']['road_n'] >= 5),
 ('정배 원정 3연전째+', lambda r: r['F']['road_n'] >= 3),
 ('역배 덴버·유타 원정', lambda r: r['D']['alt']),
 ('역배 직전 이동 1500km↑ (오늘)', lambda r: r['D']['km'] >= 1.5 and r['F']['km'] < .8),
 ('정배 직전 이동 1500km↑', lambda r: r['F']['km'] >= 1.5 and r['D']['km'] < .8),
 ('역배 7일 이동 4000km↑', lambda r: r['D']['km7'] >= 4),
 ('역배 시차 동쪽 2시간+', lambda r: r['D']['tz_east'] >= 2),
 ('역배 직전 연장', lambda r: r['D']['ot1'] and not r['F']['ot1']),
 ('정배 직전 연장', lambda r: r['F']['ot1'] and not r['D']['ot1']),
 ('정배 휴식 3일+', lambda r: r['F']['rest3p']),
 ('정배 긴 원정 끝 첫 홈', lambda r: r['F']['home_after_trip']),
]
print(f"기준 = {kind} 핸디, 정배 7점↑, 손익분기 52.4% (−110). ◎ 앞(2011-15)·뒤(2016-21) 둘 다 52.4%↑, × 둘 다 47.6%↓")
for nm, c in CONDS:
    print(nm); band(c)
print('\n── 묶음 확인 ──')
for nm, c in [
 ('역배 백투백(정배 아님) 11점↑', lambda r: r['L'] >= 11 and r['D']['b2b'] and not r['F']['b2b']),
 ('역배 백투백+전날 800km↑ 11점↑', lambda r: r['L'] >= 11 and r['D']['b2b'] and r['D']['km'] >= .8 and not r['F']['b2b']),
 ('역배 백투백+전날 800km↑ 9점↑', lambda r: r['L'] >= 9 and r['D']['b2b'] and r['D']['km'] >= .8 and not r['F']['b2b']),
 ('역배 백투백+800km↑ 11점↑ 정배 홈', lambda r: r['L'] >= 11 and r['home'] and r['D']['b2b'] and r['D']['km'] >= .8 and not r['F']['b2b']),
 ('역배 백투백(정배 아님) 7~10.5', lambda r: r['L'] < 11 and r['D']['b2b'] and not r['F']['b2b']),
 ('정배 백투백(역배 아님) 11점↑', lambda r: r['L'] >= 11 and r['F']['b2b'] and not r['D']['b2b']),
 ('휴식 정배 2일+ 더 11점↑', lambda r: r['L'] >= 11 and r['F']['rest'] - r['D']['rest'] >= 2),
 ('정배 원정 9~10.5', lambda r: 9 <= r['L'] < 11 and not r['home']),
]:
    line(nm, c, kind)
    rs = [r for r in rows if r['kind'] == kind and c(r)]
    print('     시즌별', ' '.join(f"{s % 100:02d}:{stat([r for r in rs if r['s'] == s])[1]:.0f}%({stat([r for r in rs if r['s'] == s])[0]})" for s in sorted({r['s'] for r in rs})))
