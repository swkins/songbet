-- ※ vb_rule_dist·vb_place_rule은 2026-12-22 supabase/vb_rule_mock_v2.sql로 바뀜 (이 파일의 두 함수는 예전 기록)
-- 배구 세트 수·총득점 추천 룰 모의베팅 (2026-12-20 사용자 요청 — 베팅 모드 배구 슬립 추천과 같은 기준)
--  세트 수 확률 = 과거 V리그 5시즌 정배 배당 구간별 실제 비율 (src/lib/volleySets.ts setCountProb와 같은 값)
--  추천 배당 = 본전 × 1.03, 0.05 단위 올림, 최소 1.30 → 사이트 배당을 모르니 "추천 배당에 걸었다"고 가정한 수익
--  총득점 = 세트 수 확률 × 그 경기 전까지 이번 시즌 세트 수별 총득점(정규 근사), 사이트 기준점 = vb_pts_line, 배당 1.85 가정
--  시점·채점은 기존 배구 모의베팅(timing 'vb', grade_vb_mock_bets)과 같다.

create or replace function public.vb_rule_dist(p_women boolean, p_fav numeric) returns numeric[] language sql immutable as $$
  select case
    when not p_women and p_fav < 1.25 then array[0.4615, 0.3718, 0.1667]
    when not p_women and p_fav < 1.50 then array[0.4008, 0.3471, 0.2521]
    when not p_women and p_fav < 1.75 then array[0.3784, 0.3198, 0.3018]
    when not p_women                  then array[0.2273, 0.4545, 0.3182]
    when p_fav < 1.25 then array[0.4592, 0.3980, 0.1429]
    when p_fav < 1.50 then array[0.3853, 0.3761, 0.2385]
    when p_fav < 1.75 then array[0.3281, 0.3203, 0.3516]
    else array[0.3699, 0.4247, 0.2055] end
$$;

create or replace function public.vb_rec_odds(p numeric) returns numeric language sql immutable as $$
  select greatest(1.30, ceil(1.03 / p * 20 - 0.000001) / 20)
$$;

create or replace function public.vb_place_rule(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql as $$
declare
  ml record; fo numeric; d numeric[]; pl numeric; po numeric := 0; k int; mu numeric; sd numeric; cnt int;
  ok boolean := true; ctx jsonb; n0 int; n1 int;
begin
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'vb';
  select home_odds, away_odds into ml from public.odds_snapshots
    where game_id = p_gid and fetched_at <= p_asof and home_odds > 1 and away_odds > 1
    order by (source = 'pinnacle') desc, fetched_at desc limit 1;
  if ml is null then return 0; end if;
  fo := least(ml.home_odds, ml.away_odds);
  d := public.vb_rule_dist(p_league like '%여자%', fo);
  pl := public.vb_pts_line(fo);
  for k in 3..5 loop
    select avg(home_pts + away_pts), stddev(home_pts + away_pts), count(*) into mu, sd, cnt
      from public.vb_set_scores where league = p_league and home_sets + away_sets = k
        and game_date < (p_start at time zone 'Asia/Seoul')::date;
    if cnt < 3 then ok := false; exit; end if;
    sd := greatest(coalesce(sd, 0), case when cnt < 8 then 10 else 6 end);
    po := po + d[k - 2] * (1 - public.phi_approx((pl - mu) / sd));
  end loop;
  ctx := jsonb_build_object('fav_odds', fo, 'dist', d, 'pts_line', pl, 'p_over', case when ok then round(po, 3) end,
    'rec_o35', public.vb_rec_odds(1 - d[1]), 'rec_u45', public.vb_rec_odds(1 - d[3]), 'asof', p_asof);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_u45_rule', 'total', 'under', 4.5, public.vb_rec_odds(1 - d[3]), ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_o35_rule', 'total', 'over', 3.5, public.vb_rec_odds(1 - d[1]), ctx);
  if ok and po >= 1 / 1.85 then
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_rec', 'pts', 'over', pl, 1.85, ctx);
  elsif ok and 1 - po >= 1 / 1.85 then
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_rec', 'pts', 'under', pl, 1.85, ctx);
  end if;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'vb';
  return n1 - n0;
end $$;

-- 기존 타이머 함수에 룰 모의베팅 추가
create or replace function public.run_vb_mock_bets() returns int language plpgsql as $$
declare g record; n int := 0;
begin
  for g in
    select distinct on (x->>'id') s.league, x->>'id' gid, (x->>'start')::timestamptz st, x->'home'->>'name' home, x->'away'->>'name' away
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.sport = 'volleyball' and s.league like 'V리그%' and coalesce(x->>'start', '') <> ''
      and (x->>'start')::timestamptz between now() + interval '4 hours' and now() + interval '4 hours 30 minutes'
      and not exists (select 1 from public.mock_bets b where b.game_id = x->>'id' and b.timing = 'vb')
    order by x->>'id', s.game_date desc
  loop
    n := n + public.vb_place_game(g.league, g.gid, g.st, g.home, g.away, now());
    n := n + public.vb_place_rule(g.league, g.gid, g.st, g.home, g.away, now());
  end loop;
  return n;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('vb_u45_rule', '4.5 세트 언더 · 추천 배당에 건다고 가정', 'total', 'assume', '정배 배당 구간별 과거 5시즌 확률, 추천 배당 = 본전×1.03', 600),
 ('vb_o35_rule', '3.5 세트 오버 · 추천 배당에 건다고 가정 (비교)', 'total', 'assume', null, 601),
 ('vb_pts_rec',  '총득점 추천 쪽 · 사이트 기준점(추정) 1.85', 'pts', 'assume', '세트 수 확률 × 이번 시즌 세트 수별 총득점', 602)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

-- 소급: 이미 배구 모의베팅이 걸린 경기 (그때 시점 asof)
select public.vb_place_rule(b.league, b.game_id, b.start_at, b.home, b.away, coalesce((b.ctx->>'asof')::timestamptz, b.placed_at))
from (select distinct on (game_id) * from public.mock_bets where timing = 'vb' and strategy = 'vb_fav_win' order by game_id) b;
select public.grade_vb_mock_bets();
