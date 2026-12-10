# NBA 총점 이동 따라가기 구간별 백테스트 (2026-12-10) — 데이터: flancast90/sportsbookreview-scraper nba_archive_10Y.json (오픈→마감 총점, 마감 기준점으로 채점)
# 사용: python3 scripts/nba_ou_move_backtest.py <nba_archive_10Y.json 경로>
import json,sys,collections
d=json.load(open(sys.argv[1]))
rows=[]
for g in d:
    try:
        o=float(g['open_over_under']);c=float(g['close_over_under']);t=int(g['home_final'])+int(g['away_final'])
    except: continue
    if not(150<o<280 and 150<c<280) or abs(c-o)>15: continue
    rows.append((g['season'],c-o,c,t))
print('games',len(rows))
def band(m):
    a=abs(m)
    if a==0: return '0'
    for lo,hi,n in [(0.5,1,'0.5~1'),(1.5,2,'1.5~2'),(2.5,3,'2.5~3'),(3.5,4,'3.5~4'),(4.5,5,'4.5~5'),(5.5,7,'5.5~7'),(7.5,99,'7.5+')]:
        if lo<=a<=hi+0.4: return n
    return '?'
def stat(sel):
    w=l=p=0
    for s,m,c,t in sel:
        if m==0: continue
        side=1 if m>0 else -1
        r=(t-c)*side
        if r>0:w+=1
        elif r<0:l+=1
        else:p+=1
    n=w+l
    return n,w,(w/n*100 if n else 0),(w*0.909-l)/n*100 if n else 0
order=['0.5~1','1.5~2','2.5~3','3.5~4','4.5~5','5.5~7','7.5+']
for lab,f in [('전체',lambda s:True),('2011-16',lambda s:s<=2016),('2017-21',lambda s:s>=2017)]:
    print('==',lab)
    for b in order:
        sel=[r for r in rows if f(r[0]) and band(r[1])==b]
        n,w,h,roi=stat(sel); print(f'{b:7} n={n:5} 적중 {h:5.1f}% ROI(-110) {roi:+5.1f}%')
print('== 시즌별 2.5~5')
for s in sorted(set(r[0] for r in rows)):
    sel=[r for r in rows if r[0]==s and band(r[1]) in ('2.5~3','3.5~4','4.5~5')]
    n,w,h,roi=stat(sel); print(s,n,f'{h:.1f}%',f'{roi:+.1f}%')
