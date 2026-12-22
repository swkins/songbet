# NBA 백투백·이동·연속 경기 피로 스팟 백테스트 (2026-12-22 사용자 요청 — 새크라멘토가 백투백 원정에서 크게 짐, 어떤 피로 조건을 추천에 넣을지).
# 실행: python3 scripts/nba_b2b_spot_backtest.py <nba_archive_10Y.json>
# 피로한 팀의 '상대' 쪽 핸디 적중률. 앞 2011-15 / 뒤 2016-21 (2019-20 버블·2020-21 제외). 본전 52.4% (−110).
# 2025-26은 사용자 시트 'NBA 백테스트 데이터'를 같은 json 꼴로 바꿔 인자로 넣어 따로 확인 (연장 기록 없음).
import sys, os, io, contextlib
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'nba_bigline_fatigue.py')).read().split('# ── 큰 기준점')[0]
exec(src)  # 데이터 읽기·feats·add_hist (정규시즌 + 피로 요소)
rec = {}; rows = []
hist.clear()
for g in games:
    h, a, s = g['h'], g['a'], g['s']
    fh, fa = feats(h, 1, g), feats(a, 0, g)
    ok = not (dt.date(2020, 7, 1) <= g['d'] <= dt.date(2020, 10, 30)) and s != 2020
    if ok and fh and fa:
        def wp(t): w, l, m = rec.get((s, t), (0, 0, 0)); return (w / (w + l), w + l, m / (w + l)) if w + l else (.5, 0, 0)
        for t, o, ft, fo, home in ((h, a, fh, fa, 1), (a, h, fa, fh, 0)):
            sg = 1 if home else -1
            m = (g['hs'] - g['as_']) * sg
            H = [x for x in hist.get(t, []) if x['s'] == s]
            prevhome = H[-1]['loc'] == t
            r = dict(s=s, d=g['d'], t=t, home=home, m=m, F=ft, O=fo, w=wp(t)[0], n=wp(t)[1], pm=wp(t)[2], ow=wp(o)[0], prevhome=prevhome, lastm=H[-1].get('m', 0))
            for k, sp in (('c', g['cs']), ('o', g['os_'])):
                r[k] = sp * sg if sp is not None and abs(sp) < 25 else None   # 피로 팀 기준 핸디 (+ = 역배)
            rows.append(r)
    add_hist(g)
    for t, sg in ((h, 1), (a, -1)):
        mm = (g['hs'] - g['as_']) * sg; hist[t][-1]['m'] = mm
        w, l, x = rec.get((s, t), (0, 0, 0)); rec[(s, t)] = (w + (mm > 0), l + (mm < 0), x + mm)
def st_(rs, k):   # 피로 팀 '상대' 쪽 적중
    v = [r['m'] + r[k] for r in rs if r[k] is not None]; w = sum(x < 0 for x in v); l = sum(x > 0 for x in v)
    return w + l, (100 * w / (w + l) if w + l else 0)
def line(nm, c):
    rs = [r for r in rows if c(r)]
    n, p = st_(rs, 'c'); n1, p1 = st_([r for r in rs if r['s'] <= 2015], 'c'); n2, p2 = st_([r for r in rs if r['s'] > 2015], 'c'); no, po = st_(rs, 'o')
    ss = [st_([r for r in rs if r['s'] == s], 'c') for s in sorted({r['s'] for r in rs})]
    up = sum(q > 52.4 for z, q in ss if z)
    print(f"{nm:<46}{n:>5} 상대쪽 {p:5.1f}% 수익 {p/100*1.909*100-100:+5.1f}% | 앞 {n1:>4} {p1:5.1f} 뒤 {n2:>4} {p2:5.1f} | 오픈 {po:5.1f} | 시즌+ {up}/{len(ss)}{' ◎' if min(p1, p2) > 52.4 else ''}{' ×' if max(p1, p2) < 47.6 and n else ''}")
if __name__ == '__main__':
    B = lambda r: r['F']['b2b'] and not r['O']['b2b']
    BR = lambda r: B(r) and not r['home']
    D9 = lambda r: r['c'] is not None and r['c'] >= 9
    stay = lambda r: r['o'] is not None and r['c'] is not None and r['c'] <= r['o']
    for title, L in [
     ('① 피로 하나씩 (피로 팀 전체)', [
      ('백투백(상대는 아님)', B), ('백투백 홈', lambda r: B(r) and r['home']), ('백투백 원정', BR),
      ('백투백 원정 (어제도 원정)', lambda r: BR(r) and not r['prevhome']), ('백투백 원정 (어제 홈)', lambda r: BR(r) and r['prevhome']),
      ('백투백 원정 <800km', lambda r: BR(r) and r['F']['km'] < .8), ('백투백 원정 800~1500', lambda r: BR(r) and .8 <= r['F']['km'] < 1.5), ('백투백 원정 1500km↑', lambda r: BR(r) and r['F']['km'] >= 1.5),
      ('백투백 원정 + 4일 3경기↑/6일 4경기', lambda r: BR(r) and r['F']['g4in6']), ('백투백 원정 + 7일 5경기', lambda r: BR(r) and r['F']['g5in7']),
      ('백투백 원정 + 원정 3연전↑', lambda r: BR(r) and r['F']['road_n'] >= 3), ('백투백 원정 + 원정 4연전↑', lambda r: BR(r) and r['F']['road_n'] >= 4), ('백투백 원정 + 원정 5연전↑', lambda r: BR(r) and r['F']['road_n'] >= 5),
      ('백투백 + 전날 연장', lambda r: B(r) and r['F']['b2b_ot']), ('백투백 원정 + 7일 이동 4000km↑', lambda r: BR(r) and r['F']['km7'] >= 4),
      ('백투백 원정 + 상대 2일↑ 휴식', lambda r: BR(r) and r['O']['rest'] >= 2),
      ('백투백 아님 · 원정 5연전↑', lambda r: not r['F']['b2b'] and r['F']['road_n'] >= 5), ('백투백 아님 · 7일 5경기', lambda r: not r['F']['b2b'] and r['F']['g5in7'] and not r['O']['g5in7']),
      ('7일 이동 5000km↑ (상대 <2500)', lambda r: r['F']['km7'] >= 5 and r['O']['km7'] < 2.5)]),
     ('② 약팀(승률) × 백투백 — 새크라멘토형', [
      ('승률 .250 미만 (10경기↑) 전체', lambda r: r['n'] >= 10 and r['w'] < .25), ('  백투백 아님', lambda r: r['n'] >= 10 and r['w'] < .25 and not r['F']['b2b']),
      ('  백투백', lambda r: r['n'] >= 10 and r['w'] < .25 and B(r)), ('  백투백 원정', lambda r: r['n'] >= 10 and r['w'] < .25 and BR(r)),
      ('승률 .350 미만 백투백 원정', lambda r: r['n'] >= 10 and r['w'] < .35 and BR(r)), ('  +어제도 원정', lambda r: r['n'] >= 10 and r['w'] < .35 and BR(r) and not r['prevhome']),
      ('승률 .350 미만 백투백 원정 9점↑', lambda r: r['n'] >= 10 and r['w'] < .35 and BR(r) and D9(r)), ('승률 .350↑ 백투백 원정 9점↑', lambda r: r['n'] >= 10 and r['w'] >= .35 and BR(r) and D9(r)),
      ('승률 .350 미만 백투백 원정 원정3↑', lambda r: r['n'] >= 10 and r['w'] < .35 and BR(r) and r['F']['road_n'] >= 3)]),
     ('②-2 후보 룰: 약팀 + 백투백 원정 + 상대 휴식 + 역배 9점↑ (승률 기준 바꿔 보기)', [
      (f'승률 {w} 미만', lambda r, w=w: r['n'] >= 10 and r['w'] < w and BR(r) and D9(r)) for w in (.2, .225, .25, .275, .3, .35)] + [
      ('비교: 승률 .300 미만 원정 9점↑ 백투백 아님', lambda r: r['n'] >= 10 and r['w'] < .3 and not r['F']['b2b'] and not r['home'] and D9(r)),
      ('승률 .300~.350', lambda r: r['n'] >= 10 and .3 <= r['w'] < .35 and BR(r) and D9(r)),
      ('.300 미만 · 지금 피로 예외에 안 걸리는 경기', lambda r: r['n'] >= 10 and r['w'] < .3 and BR(r) and D9(r) and not (stay(r) and r['F']['km'] >= .8))]),
     ('③ 핸디 크기 × 백투백 원정 역배', [(f'{lo}~{hi-.5}', lambda r, lo=lo, hi=hi: BR(r) and r['c'] is not None and lo <= r['c'] < hi) for lo, hi in ((.5, 4), (4, 7), (7, 9), (9, 11), (11, 13), (13, 25))]),
     ('④ 지금 피로 예외 (9점↑ · 정배 쪽으로 안 커짐) 이동 거리별', [
      ('지금 룰 800km↑', lambda r: B(r) and D9(r) and stay(r) and r['F']['km'] >= .8), ('800km 미만', lambda r: B(r) and D9(r) and stay(r) and r['F']['km'] < .8),
      ('  300km 미만', lambda r: B(r) and D9(r) and stay(r) and r['F']['km'] < .3), ('  300~800km', lambda r: B(r) and D9(r) and stay(r) and .3 <= r['F']['km'] < .8),
      ('이동 상관없이', lambda r: B(r) and D9(r) and stay(r)), ('이동 상관없이 원정만', lambda r: BR(r) and D9(r) and stay(r)),
      ('원정 · 어제도 원정', lambda r: BR(r) and D9(r) and stay(r) and not r['prevhome']), ('원정 · 어제 홈', lambda r: BR(r) and D9(r) and stay(r) and r['prevhome']),
      ('원정 · 원정3연전↑', lambda r: BR(r) and D9(r) and stay(r) and r['F']['road_n'] >= 3),
      ('원정 · 6일4경기', lambda r: BR(r) and D9(r) and stay(r) and r['F']['g4in6']), ('원정 · 승률 .350 미만', lambda r: BR(r) and D9(r) and stay(r) and r['w'] < .35 and r['n'] >= 10),
      ('800 미만 · 승률 .350 미만', lambda r: BR(r) and D9(r) and stay(r) and r['w'] < .35 and r['n'] >= 10 and r['F']['km'] < .8),
      ('800 미만 · 어제도 원정', lambda r: BR(r) and D9(r) and stay(r) and not r['prevhome'] and r['F']['km'] < .8),
      ('핸디 커짐 · 백투백 9점↑', lambda r: B(r) and D9(r) and not stay(r)),
      ('비교: 백투백 아님 9점↑ 안 커짐', lambda r: not r['F']['b2b'] and not r['O']['b2b'] and D9(r) and stay(r))]),
     ('⑤ 피로 팀이 정배', [
      ('정배 백투백 3.5 이하', lambda r: B(r) and r['c'] is not None and -3.5 <= r['c'] < 0), ('정배 백투백 원정 3.5 이하', lambda r: BR(r) and r['c'] is not None and -3.5 <= r['c'] < 0),
      ('정배 백투백 4~6.5', lambda r: B(r) and r['c'] is not None and -7 < r['c'] <= -4), ('정배 백투백 7~10.5', lambda r: B(r) and r['c'] is not None and -11 < r['c'] <= -7), ('정배 백투백 11↑', lambda r: B(r) and r['c'] is not None and r['c'] <= -11),
      ('역배 백투백 3.5 이하 (정배 마핸)', lambda r: B(r) and r['c'] is not None and 0 < r['c'] <= 3.5), ('역배 백투백 4~6.5', lambda r: B(r) and r['c'] is not None and 4 <= r['c'] < 7)])]:
        print('\n' + title); [line(n, c) for n, c in L]
    # 대패 비율: 백투백 원정 역배가 실제로 더 크게 지나
    print('\n⑥ 20점 이상 대패 비율')
    for nm, c in [('약팀(.350↓) 원정 9점↑ 백투백', lambda r: r['w'] < .35 and r['n'] >= 10 and BR(r) and D9(r)), ('약팀(.350↓) 원정 9점↑ 휴식 있음', lambda r: r['w'] < .35 and r['n'] >= 10 and not r['F']['b2b'] and not r['home'] and D9(r))]:
        rs = [r for r in rows if c(r)]; print(f"  {nm}: {len(rs)}경기 평균 {sum(r['m'] for r in rs)/len(rs):+.1f} (핸디 평균 {-sum(r['c'] for r in rs)/len(rs):+.1f}) · 20점↑ 패 {100*sum(r['m'] <= -20 for r in rs)/len(rs):.1f}%")
