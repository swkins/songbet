-- V리그 참고용 배지 근거 (2026-12-31) — vb_hist_games 5시즌 1,245경기, 다음 경기 실제 승률 vs 마감 배당 확률(마진 뺌)
with t as (
 select league,season,game_date d,game_id,home team,true h,home_odds o,away_odds oo,home_sets s,away_sets os from vb_hist_games
 union all select league,season,game_date,game_id,away,false,away_odds,home_odds,away_sets,home_sets from vb_hist_games),
a as (select *,(s>os)::int w,(1/o)/(1/o+1/oo) p,row_number() over tw rn,lag(s) over tw s1,lag(os) over tw os1,d-lag(d) over tw-1 rest,
  sum((o>=2.5 and s>os)::int) over l3 up3,sum((o>=2.5 and s=2)::int) over l3 near3,sum((o<=1.4 and s<os)::int) over l3 bad3
  from t window tw as (partition by league,season,team order by d,game_id), l3 as (partition by league,season,team order by d,game_id rows between 3 preceding and 1 preceding)),
b as (select *,coalesce(rn-1-max(case when w=0 then rn end) over pw,rn-1) wst,coalesce(rn-1-max(case when w=1 then rn end) over pw,rn-1) lst
  from a window pw as (partition by league,season,team order by rn rows between unbounded preceding and 1 preceding)),
c as (select b.*,x.k from b, lateral (values ('3연승',wst=3),('4연승+',wst>=4),('3연패',lst=3),('4연패+',lst>=4),
  ('풀세트 뒤 2일 이하 휴식',rest<=2 and s1+os1=5),('풀세트 아님, 2일 이하',rest<=2 and s1+os1<5),('풀세트 뒤 3일 휴식',rest=3 and s1+os1=5),
  ('강팀 잡음 1번',up3=1),('강팀 잡음 2번+',up3>=2),('강팀에 풀세트 패 1번',near3=1),('약팀에 짐 1번',bad3=1)) x(k,c) where x.c)
select k,count(*) n,round(100*avg(w),1) win,round((100*avg(p))::numeric,1) fair,round(((avg(w)-avg(p))/sqrt(avg(p*(1-p))/count(*)))::numeric,1) z,round((100*avg(w*o-1))::numeric,1) roi from c group by k order by k;
