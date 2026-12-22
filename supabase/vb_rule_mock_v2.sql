-- 배구 세트 수·총득점 추천 룰 v2 (2026-12-22) — src/lib/volleySets.ts와 같은 계산
--  세트 수 = 과거 5시즌 전체 배당대 로지스틱 곡선(계수 상수), 총득점 = 과거 5시즌 세트 수별 실제 분포 + 이번 시즌 득점 차이
--  이미 걸린 모의베팅은 예전 기준 그대로 (새 줄은 ctx.v = 2)
create table if not exists public.vb_total_hist (women boolean, sets int, pts int, n int, primary key (women, sets, pts));
alter table public.vb_total_hist enable row level security;
insert into public.vb_total_hist (women, sets, pts, n) values
(false,3,116,1),(false,3,121,2),(false,3,123,1),(false,3,124,3),(false,3,125,2),(false,3,126,1),(false,3,127,7),(false,3,128,2),(false,3,129,8),(false,3,130,8),(false,3,131,7),(false,3,132,9),
(false,3,133,12),(false,3,134,18),(false,3,135,16),(false,3,136,14),(false,3,137,15),(false,3,138,22),(false,3,139,10),(false,3,140,10),(false,3,141,9),(false,3,142,12),(false,3,143,9),(false,3,144,6),
(false,3,145,4),(false,3,146,4),(false,3,147,4),(false,3,148,4),(false,3,149,2),(false,3,150,2),(false,3,153,4),(false,3,154,4),(false,3,156,2),(false,3,157,1),(false,3,159,1),(false,3,165,1),
(false,4,164,1),(false,4,169,3),(false,4,170,1),(false,4,171,2),(false,4,172,8),(false,4,173,6),(false,4,174,3),(false,4,175,6),(false,4,176,6),(false,4,177,8),(false,4,178,9),(false,4,179,12),
(false,4,180,5),(false,4,181,10),(false,4,182,15),(false,4,183,15),(false,4,184,12),(false,4,185,6),(false,4,186,12),(false,4,187,12),(false,4,188,8),(false,4,189,8),(false,4,190,8),(false,4,191,6),
(false,4,192,4),(false,4,193,6),(false,4,194,1),(false,4,195,2),(false,4,196,4),(false,4,197,3),(false,4,199,3),(false,4,200,2),(false,4,201,1),(false,4,202,3),(false,4,203,1),(false,4,204,1),
(false,4,207,1),(false,4,208,3),(false,4,209,2),(false,4,210,1),(false,4,214,2),(false,4,215,1),(false,4,221,1),(false,5,163,1),(false,5,193,2),(false,5,195,1),(false,5,196,2),(false,5,197,1),
(false,5,198,1),(false,5,200,2),(false,5,201,3),(false,5,202,2),(false,5,203,1),(false,5,204,5),(false,5,205,9),(false,5,206,6),(false,5,207,3),(false,5,208,6),(false,5,209,5),(false,5,210,13),
(false,5,211,5),(false,5,212,7),(false,5,213,5),(false,5,214,9),(false,5,215,8),(false,5,216,14),(false,5,217,8),(false,5,218,4),(false,5,219,6),(false,5,220,6),(false,5,221,4),(false,5,222,7),
(false,5,223,4),(false,5,224,2),(false,5,225,1),(false,5,226,2),(false,5,227,2),(false,5,228,1),(false,5,229,1),(false,5,230,2),(false,5,231,1),(false,5,233,1),(false,5,237,2),(false,5,240,1),
(false,5,241,1),(false,5,245,1),(false,5,246,1),(true,3,90,1),(true,3,117,1),(true,3,118,2),(true,3,119,3),(true,3,120,3),(true,3,121,1),(true,3,122,6),(true,3,123,5),(true,3,124,7),
(true,3,125,4),(true,3,126,10),(true,3,127,14),(true,3,128,11),(true,3,129,9),(true,3,130,10),(true,3,131,9),(true,3,132,10),(true,3,133,10),(true,3,134,16),(true,3,135,10),(true,3,136,13),
(true,3,137,7),(true,3,138,16),(true,3,139,9),(true,3,140,5),(true,3,141,8),(true,3,142,7),(true,3,143,7),(true,3,144,6),(true,3,145,5),(true,3,146,4),(true,3,148,2),(true,3,149,3),
(true,3,150,1),(true,3,151,2),(true,3,155,3),(true,3,156,1),(true,3,157,1),(true,3,158,1),(true,4,158,1),(true,4,159,1),(true,4,160,1),(true,4,162,1),(true,4,163,3),(true,4,164,3),
(true,4,165,1),(true,4,166,3),(true,4,167,3),(true,4,168,2),(true,4,169,8),(true,4,170,4),(true,4,171,8),(true,4,172,4),(true,4,173,9),(true,4,174,7),(true,4,175,8),(true,4,176,8),
(true,4,177,7),(true,4,178,11),(true,4,179,10),(true,4,180,13),(true,4,181,13),(true,4,182,12),(true,4,183,10),(true,4,184,10),(true,4,185,7),(true,4,186,7),(true,4,187,9),(true,4,188,6),
(true,4,189,3),(true,4,190,3),(true,4,191,4),(true,4,192,3),(true,4,193,7),(true,4,194,1),(true,4,195,5),(true,4,196,1),(true,4,197,1),(true,4,198,2),(true,4,199,2),(true,4,202,1),
(true,4,203,1),(true,4,204,2),(true,4,206,1),(true,4,207,1),(true,4,212,1),(true,4,214,1),(true,4,216,1),(true,4,220,1),(true,5,184,1),(true,5,191,1),(true,5,192,2),(true,5,193,2),
(true,5,194,1),(true,5,196,4),(true,5,197,4),(true,5,198,3),(true,5,199,6),(true,5,200,4),(true,5,201,7),(true,5,202,4),(true,5,203,7),(true,5,204,7),(true,5,205,5),(true,5,206,6),
(true,5,207,2),(true,5,208,4),(true,5,209,1),(true,5,210,3),(true,5,211,10),(true,5,212,6),(true,5,213,6),(true,5,214,10),(true,5,215,3),(true,5,216,4),(true,5,217,3),(true,5,218,5),
(true,5,219,4),(true,5,220,2),(true,5,221,3),(true,5,222,2),(true,5,223,2),(true,5,226,1),(true,5,227,1),(true,5,229,1),(true,5,235,2),(true,5,241,1)
on conflict (women, sets, pts) do update set n = excluded.n;

create or replace function public.vb_rule_dist2(p_women boolean, p_home numeric, p_away numeric) returns numeric[] language sql immutable as $$
  with v as (select ln(greatest(p_home, p_away) / least(p_home, p_away)) x),
  p as (select case when p_women then 1 / (1 + exp(0.753144 - 0.370263 * x)) else 1 / (1 + exp(0.870670 - 0.606864 * x)) end p3,
               case when p_women then 1 / (1 + exp(0.758699 + 0.567463 * x)) else 1 / (1 + exp(0.682632 + 0.565572 * x)) end p5 from v)
  select array[round(p3, 4), round(1 - p3 - p5, 4), round(p5, 4)] from p
$$;

create or replace function public.vb_place_rule(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql as $$
declare
  ml record; w boolean := p_league like '%여자%'; fo numeric; d numeric[]; pl numeric; po numeric; sh numeric; ctx jsonb; n0 int; n1 int;
begin
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'vb';
  select home_odds, away_odds into ml from public.odds_snapshots
    where game_id = p_gid and fetched_at <= p_asof and home_odds > 1 and away_odds > 1
    order by (source = 'pinnacle') desc, fetched_at desc limit 1;
  if ml is null then return 0; end if;
  fo := least(ml.home_odds, ml.away_odds);
  d := public.vb_rule_dist2(w, ml.home_odds, ml.away_odds);
  pl := public.vb_pts_line(fo);
  -- 이번 시즌 득점 차이 (같은 세트 수 과거 평균 대비, n/(n+60)로 줄임)
  select coalesce(sum(s.home_pts + s.away_pts - m.mu), 0) / (count(*) + 60) into sh
    from public.vb_set_scores s
    join (select sets, sum(pts * n)::numeric / sum(n) mu from public.vb_total_hist where women = w group by sets) m on m.sets = s.home_sets + s.away_sets
    where s.league = p_league and s.game_date < (p_start at time zone 'Asia/Seoul')::date;
  select sum(d[q.sets - 2] * q.o) into po
    from (select sets, sum(n) filter (where pts + sh > pl)::numeric / sum(n) o from public.vb_total_hist where women = w group by sets) q;
  ctx := jsonb_build_object('v', 2, 'fav_odds', fo, 'dist', d, 'pts_line', pl, 'p_over', round(po, 3), 'shift', round(sh, 2),
    'rec_o35', public.vb_rec_odds(1 - d[1]), 'rec_u45', public.vb_rec_odds(1 - d[3]), 'asof', p_asof);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_u45_rule', 'total', 'under', 4.5, public.vb_rec_odds(1 - d[3]), ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_o35_rule', 'total', 'over', 3.5, public.vb_rec_odds(1 - d[1]), ctx);
  if po >= 1 / 1.85 then
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_rec', 'pts', 'over', pl, 1.85, ctx);
  elsif 1 - po >= 1 / 1.85 then
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_rec', 'pts', 'under', pl, 1.85, ctx);
  end if;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'vb';
  return n1 - n0;
end $$;
