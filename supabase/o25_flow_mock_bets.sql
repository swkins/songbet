-- 축구 2.5 오버 배당 흐름 (2026-12-09 사용자 요청 — 배당 흐름 추천 + 모의베팅)
-- 룰: 지금 피나클 2.5 오버 배당 1.30~1.64 & 오픈 대비 오버 확률(마진 뺀 값, 비례) 4%p 이상 상승 → 2.5 오버
--      4~5%p ★★★ · 5%p 이상 ★ (롤링용). 3%p 기준은 3~4%p 구간이 본전이라 안 씀.
-- 근거: football-data 17개 리그 2021-22~2025-26 (bt_fd2y, 피나클 1~3일 전 → 마감, 마감 배당 기준)
--      마감 1.30~1.64 & 4%p+ 813경기 적중 70.0% +4.1% (시즌 +5 +2 +5 +4 +1) · 4~5%p 317경기 73.8% +9.5% · 5%p+ +0.6%
--      3%p+ 1,281경기 +2.6% (25-26 −4) · 3~4%p 468경기 +0.1%.
-- 모의베팅: 시점 'h5'(경기 5시간 전, 그때까지 받은 피나클 기록), 오픈 = 시작 24시간 전 마지막 기록 + [72h] 판(키 '_72').
--   fl_s_o25_up4 = 4%p 이상 전부 · fl_s_o25_up45 = 4~5%p만 (★★★).
-- 지우는 SQL은 넣지 않는다.

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('fl_s_o25_up4','2.5 오버 1.30~1.64 & 오버 확률 4%p+ 상승 → 2.5 오버','total','fd2 백테스트 (813경기 +4.1%, 5시즌 모두 +)','4~5%p ★★★ · 5%p+ ★',349),
 ('fl_s_o25_up45','2.5 오버 1.30~1.64 & 오버 확률 4~5%p 상승 → 2.5 오버','total','fd2 백테스트 (317경기 +9.5%)','★★★ 구간만',350)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

insert into public.mock_strategies (key, label, market, source, note, sort)
select key || '_72', '[72h] ' || label, market, source, '오픈 = 시작 72시간 전 (축구만)' || case when note <> '' then ' · ' || note else '' end, sort + 100
from public.mock_strategies where key in ('fl_s_o25_up4', 'fl_s_o25_up45')
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

create or replace function public.fl_place_soccer_o25(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz) returns int
language plpgsql security definer set search_path = public as $$
declare
  mid bigint; t0 record; t1 record; ot timestamptz; dt numeric; ctx jsonb; n int := 0;
  oh int := coalesce(nullif(current_setting('fl.open_h', true), '')::int, 24);
  bt timestamptz := least(p_start - make_interval(hours => oh), p_asof);
begin
  select matchup_id into mid from public.pin_matchups where game_id = p_gid order by last_seen desc limit 1;
  if mid is null then return 0; end if;
  ot := coalesce((select max(fetched_at) from public.pin_odds where matchup_id = mid and market = 'total' and line = 2.5 and p1 > 1 and p3 > 1 and fetched_at <= bt),
                 (select min(fetched_at) from public.pin_odds where matchup_id = mid and market = 'total' and line = 2.5 and p1 > 1 and p3 > 1 and fetched_at <= p_asof));
  if ot is null then return 0; end if;
  select p1, p3 into t0 from public.pin_odds where matchup_id = mid and market = 'total' and line = 2.5 and fetched_at >= ot and fetched_at <= p_asof and p1 > 1 and p3 > 1 order by fetched_at limit 1;
  select p1, p3 into t1 from public.pin_odds where matchup_id = mid and market = 'total' and line = 2.5 and fetched_at <= p_asof and p1 > 1 and p3 > 1 order by fetched_at desc limit 1;
  if t0 is null or t1 is null then return 0; end if;
  dt := public.fl_nv(t1.p1, t1.p3) - public.fl_nv(t0.p1, t0.p3);
  if t1.p1 < 1.30 or t1.p1 >= 1.65 or dt < 0.04 then return 0; end if;
  ctx := jsonb_build_object('asof', p_asof, 'open_h', oh, 'dt', round(dt, 4), 'over_open', t0.p1, 'over_now', t1.p1, 'under_now', t1.p3,
    'stars', case when dt < 0.05 then 3 else 1 end);
  perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_o25_up4', 'total', 'over', 2.5, t1.p1, ctx); n := n + 1;
  if dt < 0.05 then
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_o25_up45', 'total', 'over', 2.5, t1.p1, ctx); n := n + 1;
  end if;
  return n;
end $$;
revoke all on function public.fl_place_soccer_o25(text, text, timestamptz, text, text, timestamptz) from public, anon, authenticated;

-- 실행: 기존 흐름·정배 방법 뒤에 2.5 오버도 (24시간·72시간 판)
create or replace function public.run_flow_mock_bets(p_back interval default null) returns int
language plpgsql security definer set search_path = public as $$
declare g record; n int := 0; asof timestamptz;
begin
  for g in
    select distinct on (x->>'id') s.sport, s.league, x->>'id' gid, (x->>'start')::timestamptz st, x->'home'->>'name' home, x->'away'->>'name' away
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.sport in ('soccer', 'basketball', 'volleyball') and coalesce(x->>'start', '') <> ''
      and case when p_back is null then (x->>'start')::timestamptz > now() + interval '4 hours' and (x->>'start')::timestamptz <= now() + interval '5 hours'
               else (x->>'start')::timestamptz > now() - p_back and (x->>'start')::timestamptz <= now() + interval '5 hours' end
      and not exists (select 1 from public.mock_bets b where b.game_id = x->>'id' and b.timing = 'h5' and (s.sport <> 'soccer' or b.strategy like 'fl\_%\_72'))
    order by x->>'id', s.game_date desc
  loop
    asof := case when p_back is null then now() else least(now(), g.st - interval '5 hours') end;
    if g.sport = 'soccer' then
      perform set_config('fl.open_h', '24', true);
      n := n + public.fl_place_soccer(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_fav(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_o25(g.league, g.gid, g.st, g.home, g.away, asof);
      perform set_config('fl.open_h', '72', true);   -- 같은 방법을 오픈 = 72시간 전으로 한 번 더 (키 '_72')
      n := n + public.fl_place_soccer(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_fav(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_o25(g.league, g.gid, g.st, g.home, g.away, asof);
      perform set_config('fl.open_h', '24', true);
    else n := n + public.fl_place_lines(g.sport, g.league, g.gid, g.st, g.home, g.away, asof); end if;
  end loop;
  return n;
end $$;
revoke all on function public.run_flow_mock_bets(interval) from public, anon, authenticated;

-- 소급 (한 번): 11/28~ 축구 경기를 5시간 전 시점으로 2.5 오버만
do $$
declare g record;
begin
  for g in
    select distinct on (x->>'id') s.league, x->>'id' gid, (x->>'start')::timestamptz st, x->'home'->>'name' home, x->'away'->>'name' away
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.sport = 'soccer' and coalesce(x->>'start', '') <> '' and (x->>'start')::timestamptz >= timestamptz '2026-11-28 00:00+09'
      and (x->>'start')::timestamptz <= now() + interval '5 hours'
      and exists (select 1 from public.mock_bets b where b.game_id = x->>'id' and b.timing = 'h5')
    order by x->>'id', s.game_date desc
  loop
    perform set_config('fl.open_h', '24', true);
    perform public.fl_place_soccer_o25(g.league, g.gid, g.st, g.home, g.away, least(now(), g.st - interval '5 hours'));
    perform set_config('fl.open_h', '72', true);
    perform public.fl_place_soccer_o25(g.league, g.gid, g.st, g.home, g.away, least(now(), g.st - interval '5 hours'));
  end loop;
  perform set_config('fl.open_h', '24', true);
end $$;
select public.grade_flow_mock_bets();
