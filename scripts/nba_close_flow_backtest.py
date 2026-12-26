# NBA 박빙(3.5 이하) 배당 흐름 조합 백테스트 (2026-12-26 사용자 요청 — v5 근거). 실행: python3 scripts/nba_close_flow_backtest.py nba_archive_10Y.json <임시 폴더>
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

mv=lambda g:g['o']-g['c'] if g['o'] is not None else 0
dog=lambda g:not fav(g)
def hc(nm,f):
    T=[]
    for g in G:
        p=f(g)
        if p is None: continue
        v=g['m']+g['c']
        if v==0: continue
        T.append((g['s'],1.91,(v>0)==p))
    n=len(T);w=sum(t[2] for t in T);print(f"   핸디 {nm:<30}{n:>5} {100*w/n:5.1f}% {100*(1.91*w/n-1):+5.1f}")
def both(nm,f): rep(nm,f);hc(nm,f)
def D(lo,hi_,t): # t=1 dog-side
    return lambda g:(mv(g)>0) if lo<=abs(mv(g))<hi_ and ((mv(g)>0)!=fav(g))==t else None
for lo,h in((.5,1),(1,2),(2,99),(1,99),(.5,99)):
    both(f'역배쪽 {lo}~{h} 따라',D(lo,h,True)); both(f'정배쪽 {lo}~{h} 따라',D(lo,h,False)); rep(f'  정배쪽 {lo}~{h} 반대(역배승)',lambda g:dog(g) if D(lo,h,False)(g) is not None else None)
z=lambda g:abs(mv(g))<.5
both('안움직임 역배',lambda g:dog(g) if z(g) else None);both('안움직임 정배',lambda g:fav(g) if z(g) else None);both('안움직임 원정',lambda g:False if z(g) else None)
def combo(t,favf,els):
    def f(g):
        m=mv(g)
        if abs(m)>=t: 
            if (m>0)==fav(g) and favf=='x': return els(g)
            return m>0
        return els(g)
    return f
print('== 전 경기 합산')
for t in(.5,1):
  for n,e in(('역배',dog),('원정',lambda g:False),('정배',fav)):
    both(f'흐름 {t}+ 양쪽 따라, 나머지 {n}',combo(t,'f',e)); both(f'역배쪽 {t}+만 따라, 나머지 {n}',combo(t,'x',e))
both('전부 역배',dog);both('전부 원정',lambda g:False)
