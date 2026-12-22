# NBA 박빙(기준점 3.5 이하) 일반승 요인별 백테스트 (2026-12-22 사용자 요청 — v4 근거). 실제 마감 승 배당, 앞 2011-15 / 뒤 2016-21.
# 실행: python3 scripts/nba_close_ml_backtest.py nba_archive_10Y.json <지도 저장 폴더> → 2025-26 json(승 배당 없음)은 기준점별 평균 배당으로 추정
import sys,json,pickle,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import nba_b2b_spot_backtest as M
S=sys.argv[2]
arc='home_close_ml' in open(sys.argv[1]).read(5000)
dec=lambda a:None if not isinstance(a,(int,float)) or abs(a)<100 else (1+a/100 if a>0 else 1+100/-a)
FIX=M.FIX; ml={}
if arc:
    for g in json.load(open(sys.argv[1])):
        h=FIX.get(str(g['home_team']),str(g['home_team'])); ml[(int(float(g['date'])),h)]=(dec(g['home_close_ml']),dec(g['away_close_ml']))
R=M.rows; G=[]; hist={}; acc={}
for i in range(0,len(R),2):
    h,a=R[i],R[i+1]
    H=hist.setdefault((h['s'],h['t']),[]);A=hist.setdefault((a['s'],a['t']),[])
    g=dict(s=h['s'],m=h['m'],c=h['c'],o=h['o'],h=h,a=a,f5h=sum(H[-5:])/5 if len(H)>=5 else None,f5a=sum(A[-5:])/5 if len(A)>=5 else None)
    st=lambda X:(lambda n:n)(next((k for k,x in enumerate(reversed(X)) if (x>0)!=(X[-1]>0)),len(X))*(1 if X[-1]>0 else -1)) if X else 0
    g['sh'],g['sa']=st(H),st(A); H.append(h['m']);A.append(a['m'])
    if g['c'] is None or g['c']==0 or abs(g['c'])>3.5 or g['m']==0: continue
    if arc:
        d=int(h['d'].strftime('%Y%m%d')); q=ml.get((d,h['t'])) or (None,None)
        if not q[0] or not q[1] or not 1<1/q[0]+1/q[1]<1.09: continue
        g['q']=q; acc.setdefault(g['c'],[]).append(q)
    G.append(g)
if arc: pickle.dump({k:(sum(x[0] for x in v)/len(v),sum(x[1] for x in v)/len(v)) for k,v in acc.items()},open(S+'/mlmap.pkl','wb'))
else:
    mp=pickle.load(open(S+'/mlmap.pkl','rb'))
    for g in G: g['q']=mp[min(mp,key=lambda k:abs(k-g['c']))]
print('경기',len(G))
def rep(nm,f):
    T=[]
    for g in G:
        p=f(g)
        if p is None: continue
        T.append((g['s'],g['q'][0 if p else 1],(g['m']>0)==p))
    if not T: print(nm,0);return
    r=lambda t:100*sum((o-1 if w else -1) for _,o,w in t)/len(t) if t else 0
    ss=sorted({t[0] for t in T}); sd=(sum(((o-1 if w else -1)-r(T)/100)**2 for _,o,w in T))**.5/len(T)*100
    print(f"{nm:<32}{len(T):>5} {100*sum(w for *_,w in T)/len(T):5.1f}% @{sum(o for _,o,_ in T)/len(T):.2f} {r(T):+5.1f}±{sd:.0f} 앞{r([t for t in T if t[0]<=2015]):+5.1f} 뒤{r([t for t in T if t[0]>2015]):+5.1f} +시즌{sum(r([t for t in T if t[0]==s])>0 for s in ss)}/{len(ss)}")
fav=lambda g:g['c']<0
mv=lambda g:g['o']-g['c'] if g['o'] is not None else 0 # + 홈쪽
def hi(x,y,t=0): return None if x is None or y is None or abs(x-y)<=t else x>y
rep('홈 전부',lambda g:True);rep('원정 전부',lambda g:False);rep('정배 전부',fav);rep('역배 전부',lambda g:not fav(g))
rep('홈정배 승',lambda g:True if fav(g) else None);rep('원정정배 승',lambda g:None if fav(g) else False);rep('홈역배 승',lambda g:None if fav(g) else True);rep('원정역배 승',lambda g:False if fav(g) else None)
print('- 배당')
for lo,x in ((1.9,2.05),(2.05,2.2),(2.2,2.35),(2.35,2.5),(2.5,9),(2.1,9),(2.2,9),(2.3,9)):
    def f(g,ha=None):
        d=not fav(g);o=g['q'][0 if d else 1]
        return d if lo<=o<x and (ha is None or d==ha) else None
    rep(f'역배 {lo}~{x}',f)
    if x==9: rep(f'  홈역배 {lo}~',lambda g:f(g,True));rep(f'  원정역배 {lo}~',lambda g:f(g,False))
print('- 흐름')
for t in (.5,1,1.5,2,3): rep(f'기준점 {t}+ 따라가기',lambda g:(mv(g)>0) if abs(mv(g))>=t else None)
rep('1+ 역배쪽 따라',lambda g:(mv(g)>0) if abs(mv(g))>=1 and (mv(g)>0)!=fav(g) else None)
rep('1+ 정배쪽 따라',lambda g:(mv(g)>0) if abs(mv(g))>=1 and (mv(g)>0)==fav(g) else None)
rep('안움직임 역배',lambda g:not fav(g) if abs(mv(g))<.5 else None)
rep('정배 뒤바뀜 새정배 승',lambda g:fav(g) if g['o'] and g['o']*g['c']<0 else None)
print('- 피로')
F=lambda g,k:(g['h']['F'][k],g['a']['F'][k])
def b(g,ha=None,k='b2b'):
    x,y=F(g,k)
    if bool(x)==bool(y): return None
    p=bool(y)   # 홈이 쉰 쪽이면 True
    return p if ha is None or p==ha else None
rep('백투백 상대쪽',b);rep('  원정이 백투백→홈',lambda g:b(g,True));rep('  홈이 백투백→원정',lambda g:b(g,False))
rep('백투백 팀에 걸기',lambda g:None if b(g) is None else not b(g))
rep('  백투백 상대쪽=정배',lambda g:b(g) if b(g)==fav(g) else None);rep('  백투백 상대쪽=역배',lambda g:b(g) if b(g) is not None and b(g)!=fav(g) else None)
rep('6일4경기 상대쪽',lambda g:b(g,None,'g4in6'));rep('7일5경기 상대쪽',lambda g:b(g,None,'g5in7'))
rep('휴식 2일+ 더 많은 쪽',lambda g:hi(*F(g,'rest'),1) if max(F(g,'rest'))<8 else None)
for d in (1.5,2.5,3.5): rep(f'원정 이동 {d}천km+→홈',lambda g:True if F(g,'km')[1]>=d else None)
rep('원정 이동 500km미만→원정',lambda g:False if F(g,'km')[1]<.5 else None)
rep('7일 이동 3천km+ 적은 쪽',lambda g:None if hi(*F(g,'km7'),3) is None else not hi(*F(g,'km7'),3))
rep('원정4연전+→홈',lambda g:True if F(g,'road_n')[1]>=4 else None);rep('원정4연전+→원정',lambda g:False if F(g,'road_n')[1]>=4 else None);rep('긴원정 뒤 첫 홈→원정',lambda g:False if F(g,'home_after_trip')[0] else None)
rep('전날 연장 백투백 상대쪽',lambda g:b(g,None,'b2b_ot'))
print('- 전력')
ok=lambda g:min(g['h']['n'],g['a']['n'])>=10
rep('승률 높은 쪽',lambda g:hi(g['h']['w'],g['a']['w']) if ok(g) else None);rep('승률 .15+ 높은 쪽',lambda g:hi(g['h']['w'],g['a']['w'],.15) if ok(g) else None)
rep('득실 높은 쪽',lambda g:hi(g['h']['pm'],g['a']['pm']) if ok(g) else None);rep('득실 5+ 높은 쪽',lambda g:hi(g['h']['pm'],g['a']['pm'],5) if ok(g) else None)
model=lambda g:g['h']['pm']-g['a']['pm']+2.5
rep('전력+홈 vs 기준점 2점+ 유리',lambda g:(model(g)+g['c']>0) if ok(g) and abs(model(g)+g['c'])>=2 else None)
rep('  4점+ 유리',lambda g:(model(g)+g['c']>0) if ok(g) and abs(model(g)+g['c'])>=4 else None)
rep('역배인데 득실 높음',lambda g:(not fav(g)) if ok(g) and hi(g['h']['pm'],g['a']['pm'])==(not fav(g)) else None)
rep('최근5 득실 높은 쪽',lambda g:hi(g['f5h'],g['f5a']));rep('최근5 10+ 높은 쪽',lambda g:hi(g['f5h'],g['f5a'],10));rep('최근5 10+ 낮은 쪽',lambda g:None if hi(g['f5h'],g['f5a'],10) is None else not hi(g['f5h'],g['f5a'],10))
rep('4연승+ 쪽',lambda g:hi(g['sh']>=4,g['sa']>=4));rep('4연패+ 쪽',lambda g:hi(g['sh']<=-4,g['sa']<=-4))
print('- 조합')
fl=lambda g:(mv(g)>0) if abs(mv(g))>=1 and (mv(g)>0)!=fav(g) else None
rep('역배쪽흐름 & 배당2.2+',lambda g:fl(g) if fl(g) is not None and g['q'][0 if fl(g) else 1]>=2.2 else None)
rep('역배쪽흐름 & 홈역배',lambda g:True if fl(g) else None);rep('역배쪽흐름 & 원정역배',lambda g:False if fl(g) is False else None)
rep('역배쪽흐름 & 역배 백투백아님',lambda g:fl(g) if fl(g) is not None and not F(g,'b2b')[0 if fl(g) else 1] else None)
rep('역배2.2+ & 정배 백투백',lambda g:(not fav(g)) if g['q'][0 if not fav(g) else 1]>=2.2 and b(g)==(not fav(g)) else None)
rep('원정역배 & 흐름 정배쪽 아님',lambda g:False if fav(g) and mv(g)<=0 else None)
