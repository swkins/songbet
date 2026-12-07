-- 2026-12-07 사용자 요청
-- ① 농구 체급 모의베팅 (NBA·KBL·WKBL): 오버롤(체급, 출전 확률 반영)이 높은 팀 쪽에 그때 피나클 핸디 기준점 그대로
--    — 그 팀이 정배면 마핸, 역배면 플핸. 체급 차 = predictions.raw ovDiff + injDiff (홈 − 원정, 화면 팀 오버롤과 같은 계산).
--    시점 'ov' = 예측 저장 시각 (NBA 21:30 KST · KBL·WKBL 경기 20~100분 전), 기준점 = 그 시각까지 받은 마지막 피나클 핸디
--    (그때 없으면 경기 시작 전 마지막). 방법 키 'ov_tier'.
-- ② 축구 흐름 방법 추가 (fl_place_soccer_fav — 5시간 전 시점 'h5', 오픈 24시간 전 + [72h] 판 둘 다):
--    정배 1.30~1.49 배당 오픈 대비 하락 → 정배 승 (홈 정배·원정 정배 따로) + 하락 안 한 것 비교용,
--    정배 1.50~1.79 하락 → 정배 승 (홈·원정), 정배 확률 5%p+ 상승 → 정배 승, 역배 확률 3.5%p+ 상승 → 역배 +0.5,
--    역배 소폭(0.5~3.5%p) 상승 → 정배 승 (함정 반대), 정배 배당 3번+ 연속 하락 → 정배 승.
--    승 베팅은 핸디 ±0.5(홈 기준 line: 홈 승 −0.5 · 원정 승 +0.5)로 기록, 배당 = 그 시점 피나클 승무패 정배 배당 (무 = 실패).
-- ③ 채점에 timing 'ov' 추가, WKBL은 일정에 점수가 없어 v_team_games 점수로도 채점 (흐름 모의베팅 WKBL도 같이 채점됨).
-- 지우는 SQL은 넣지 않는다.

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('ov_tier','체급 높은 팀 → 현재 기준점','spread','사용자 룰 2026-12-07','오버롤(체급·출전 확률 반영) 높은 쪽 — 정배면 마핸·역배면 플핸, 예측 저장 시점 피나클 기준점',330),
 ('fl_s_fav13_fall_home','홈 정배 1.30~1.49 & 오픈 대비 배당 하락 → 홈 승','spread','사용자 룰 2026-12-07','승무패 정배 배당 (무 = 실패)',340),
 ('fl_s_fav13_fall_away','원정 정배 1.30~1.49 & 오픈 대비 배당 하락 → 원정 승','spread','사용자 룰 2026-12-07','승무패 정배 배당 (무 = 실패)',341),
 ('fl_s_fav13_hold','정배 1.30~1.49 & 배당 그대로·오름 → 정배 승','spread','비교용','하락 방법과 비교',342),
 ('fl_s_fav15_fall_home','홈 정배 1.50~1.79 & 배당 하락 → 홈 승','spread','검증 전','',343),
 ('fl_s_fav15_fall_away','원정 정배 1.50~1.79 & 배당 하락 → 원정 승','spread','검증 전','',344),
 ('fl_s_fav_big','정배 확률 5%p+ 상승 → 정배 승','spread','fd2 백테스트 (5~8%p +5.4% · 8%p+ +15.8%)','정배 2.50 미만',345),
 ('fl_s_dog_sharp','역배 확률 3.5%p+ 상승 → 역배 +0.5','spread','fd2 백테스트 (3.5~8%p +6~7%)','',346),
 ('fl_s_dog_trap','역배 확률 0.5~3.5%p 상승 → 정배 승 (함정 반대)','spread','fd2 백테스트 (따라가면 −10~−12%)','정배 2.50 미만',347),
 ('fl_s_fav_streak','정배 배당 3번+ 연속 하락 → 정배 승','spread','검증 전','정배 1.30~2.49',348)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

insert into public.mock_strategies (key, label, market, source, note, sort)
select key || '_72', '[72h] ' || label, market, source, '오픈 = 시작 72시간 전 (축구만)' || case when note <> '' then ' · ' || note else '' end, sort + 100
from public.mock_strategies where (key like 'fl\_s\_fav%' or key in ('fl_s_dog_sharp', 'fl_s_dog_trap')) and key not like '%\_72'
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

-- ② 축구 정배·흐름 방법 (fl_place_soccer와 같은 오픈 기준)
create or replace function public.fl_place_soccer_fav(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz) returns int
language plpgsql security definer set search_path = public as $$
declare
  mid bigint; a0 record; a1 record; x record; pr record; n0 int; n1 int; ctx jsonb;
  fav text; dog text; fo0 numeric; fo1 numeric; pf0 numeric; pf1 numeric; pd0 numeric; pd1 numeric; dpf numeric; dpd numeric;
  streak int := 0; prevo numeric; fo numeric; fl numeric; s text;
  oh int := coalesce(nullif(current_setting('fl.open_h', true), '')::int, 24);
  bt timestamptz := least(p_start - make_interval(hours => oh), p_asof); oa timestamptz;
begin
  select matchup_id into mid from public.pin_matchups where game_id = p_gid order by last_seen desc limit 1;
  if mid is null then return 0; end if;
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'h5';
  oa := coalesce((select max(fetched_at) from public.pin_odds where matchup_id = mid and market = 'ml' and p1 > 1 and p2 > 1 and p3 > 1 and fetched_at <= bt),
                 (select min(fetched_at) from public.pin_odds where matchup_id = mid and market = 'ml' and p1 > 1 and p2 > 1 and p3 > 1 and fetched_at <= p_asof));
  select p1, p2, p3 into a0 from public.pin_odds where matchup_id = mid and market = 'ml' and fetched_at >= oa and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at limit 1;
  select p1, p2, p3 into a1 from public.pin_odds where matchup_id = mid and market = 'ml' and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at desc limit 1;
  if a1 is null or a0 is null then return 0; end if;
  fav := case when a1.p1 <= a1.p3 then 'home' else 'away' end; dog := public.fl_opp(fav);
  fo0 := case fav when 'home' then a0.p1 else a0.p3 end; fo1 := case fav when 'home' then a1.p1 else a1.p3 end;
  pf0 := (1 / fo0) / (1 / a0.p1 + 1 / a0.p2 + 1 / a0.p3); pf1 := (1 / fo1) / (1 / a1.p1 + 1 / a1.p2 + 1 / a1.p3);
  pd0 := (1 / case dog when 'home' then a0.p1 else a0.p3 end) / (1 / a0.p1 + 1 / a0.p2 + 1 / a0.p3);
  pd1 := (1 / case dog when 'home' then a1.p1 else a1.p3 end) / (1 / a1.p1 + 1 / a1.p2 + 1 / a1.p3);
  dpf := pf1 - pf0; dpd := pd1 - pd0;
  -- 정배 배당 마지막 연속 하락 횟수 (같은 값 줄은 건너뜀, 오르면 0부터)
  for x in select case fav when 'home' then p1 else p3 end o from public.pin_odds
           where matchup_id = mid and market = 'ml' and fetched_at >= oa and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at loop
    if prevo is not null and x.o <> prevo then streak := case when x.o < prevo then streak + 1 else 0 end; end if; prevo := x.o;
  end loop;
  ctx := jsonb_build_object('asof', p_asof, 'open_h', oh, 'fav', fav, 'fav_odds', fo1, 'fav_open', fo0, 'dpf', round(dpf, 4), 'dpd', round(dpd, 4), 'streak', streak,
    'ml', jsonb_build_array(a1.p1, a1.p2, a1.p3), 'ml_open', jsonb_build_array(a0.p1, a0.p2, a0.p3));
  fl := case fav when 'home' then -0.5 else 0.5 end;   -- 정배 승 = 정배 −0.5 (홈 기준 line)
  -- 정배 1.30~1.49
  if fo1 >= 1.30 and fo1 < 1.50 then
    if fo1 < fo0 then
      perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, case fav when 'home' then 'fl_s_fav13_fall_home' else 'fl_s_fav13_fall_away' end, 'spread', fav, fl, fo1, ctx);
    else
      perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_fav13_hold', 'spread', fav, fl, fo1, ctx);
    end if;
  end if;
  -- 정배 1.50~1.79 하락
  if fo1 >= 1.50 and fo1 < 1.80 and fo1 < fo0 then
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, case fav when 'home' then 'fl_s_fav15_fall_home' else 'fl_s_fav15_fall_away' end, 'spread', fav, fl, fo1, ctx);
  end if;
  if fo1 >= 1.30 and fo1 < 2.50 then
    -- 정배 확률 5%p+ 상승
    s := case when dpf >= 0.05 then fav end;
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_fav_big', 'spread', s, fl, fo1, ctx);
    -- 역배 소폭 상승 → 정배 (함정 반대)
    s := case when dpd >= 0.005 and dpd < 0.035 then fav end;
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_dog_trap', 'spread', s, fl, fo1, ctx);
    -- 정배 배당 3번+ 연속 하락
    s := case when streak >= 3 then fav end;
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_fav_streak', 'spread', s, fl, fo1, ctx);
  end if;
  -- 역배 확률 3.5%p+ 상승 → 역배 +0.5 (피나클 그 핸디 배당)
  if dpd >= 0.035 then
    select p1, p3 into pr from public.pin_odds where matchup_id = mid and market = 'spread' and fetched_at <= p_asof and p1 > 1 and p3 > 1
      and line = case dog when 'home' then 0.5 else -0.5 end order by fetched_at desc limit 1;
    if pr is not null then
      perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_dog_sharp', 'spread', dog, case dog when 'home' then 0.5 else -0.5 end,
        case dog when 'home' then pr.p1 else pr.p3 end, ctx);
    end if;
  end if;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'h5';
  return n1 - n0;
end $$;

-- 실행: 기존 흐름 방법 뒤에 정배 방법도 (24시간·72시간 판)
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
      perform set_config('fl.open_h', '72', true);   -- 같은 방법을 오픈 = 72시간 전으로 한 번 더 (키 '_72')
      n := n + public.fl_place_soccer(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_fav(g.league, g.gid, g.st, g.home, g.away, asof);
      perform set_config('fl.open_h', '24', true);
    else n := n + public.fl_place_lines(g.sport, g.league, g.gid, g.st, g.home, g.away, asof); end if;
  end loop;
  return n;
end $$;

-- ① 농구 체급 모의베팅
create or replace function public.run_tier_mock_bets() returns int
language plpgsql security definer set search_path = public as $$
declare p record; d numeric; s public.odds_lines; side text; n int := 0;
begin
  for p in
    select distinct on (pr.game_id) pr.league, pr.game_id, pr.start_at, pr.created_at, pr.home, pr.away, pr.raw
    from public.predictions pr
    where pr.league in ('NBA', 'KBL', 'WKBL') and pr.game_date >= date '2026-12-01' and pr.start_at is not null
      and pr.created_at < pr.start_at and pr.raw ? 'ovDiff'
      and not exists (select 1 from public.mock_bets b where b.game_id = pr.game_id and b.timing = 'ov' and b.strategy = 'ov_tier')
    order by pr.game_id, pr.created_at
  loop
    d := (p.raw->>'ovDiff')::numeric + coalesce((p.raw->>'injDiff')::numeric, 0);
    if d is null or d = 0 then continue; end if;
    s := null;
    select * into s from public.odds_lines where game_id = p.game_id and source = 'pinnacle' and market = 'spread' and fetched_at <= p.created_at
      and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
    if s.id is null then
      select * into s from public.odds_lines where game_id = p.game_id and source = 'pinnacle' and market = 'spread' and fetched_at <= least(now(), p.start_at)
        and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
    end if;
    if s.id is null then continue; end if;   -- 아직 기준점 없음 → 다음 실행에 다시
    side := case when d > 0 then 'home' else 'away' end;
    insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
    values ('basketball', p.league, p.game_id, (p.start_at at time zone 'Asia/Seoul')::date, p.start_at, p.home, p.away, 'ov', 'ov_tier', 'spread', side, s.line,
      case side when 'home' then s.home_odds else s.away_odds end,
      jsonb_build_object('pred_at', p.created_at, 'line_at', s.fetched_at, 'ov_diff', p.raw->'ovDiff', 'inj_diff', p.raw->'injDiff', 'tier_diff', round(d, 1)))
    on conflict (game_id, timing, strategy) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ③ 채점: 'h5'·'ov', WKBL은 v_team_games 점수로도
create or replace function public.grade_flow_mock_bets() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with sch as (
    select distinct on (x->>'id') x->>'id' gid, (x->'home'->>'score')::int hs, (x->'away'->>'score')::int aws
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.sport in ('soccer', 'basketball', 'volleyball') and s.game_date >= current_date - 8
      and (x->>'status' ~* 'final|종료') and x->'home'->>'score' ~ '^\d+$' and x->'away'->>'score' ~ '^\d+$'
      and (x->>'start')::timestamptz < now() - interval '90 minutes'
    order by x->>'id', s.game_date desc
  ), wk as (
    select distinct on (x->>'id') x->>'id' gid, t.team_score::int hs, t.opp_score::int aws
    from public.game_schedules s, jsonb_array_elements(s.games) x, public.v_team_games t
    where s.league = 'WKBL' and s.game_date >= current_date - 8 and t.league = 'WKBL' and t.is_home
      and t.game_date = s.game_date and t.team = x->'home'->>'name' and t.team_score is not null
    order by x->>'id'
  ), fin as (
    select * from sch union all select * from wk where wk.gid not in (select gid from sch)
  )
  update public.mock_bets b set result_home = f.hs, result_away = f.aws, graded_at = now(),
    push = case when b.market = 'spread' then (f.hs - f.aws) + b.line = 0 else f.hs + f.aws = b.line end,
    hit = case when b.market = 'spread' then case when (f.hs - f.aws) + b.line = 0 then null else ((f.hs - f.aws) + b.line > 0) = (b.side = 'home') end
               else case when f.hs + f.aws = b.line then null else (f.hs + f.aws > b.line) = (b.side = 'over') end end,
    profit = case when b.market = 'spread' then case when (f.hs - f.aws) + b.line = 0 then 0 when ((f.hs - f.aws) + b.line > 0) = (b.side = 'home') then round(b.odds - 1, 3) else -1 end
                  else case when f.hs + f.aws = b.line then 0 when (f.hs + f.aws > b.line) = (b.side = 'over') then round(b.odds - 1, 3) else -1 end end
  from fin f
  where b.timing in ('h5', 'ov', 'pick', 'cba') and f.gid = b.game_id and (b.graded_at is null or b.result_home <> f.hs or b.result_away <> f.aws);
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.fl_place_soccer_fav(text, text, timestamptz, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.run_tier_mock_bets() from public, anon, authenticated;
revoke all on function public.run_flow_mock_bets(interval) from public, anon, authenticated;
revoke all on function public.grade_flow_mock_bets() from public, anon, authenticated;

select cron.schedule('mock-tier', '*/10 * * * *', 'select public.run_tier_mock_bets()');

-- 소급 (한 번): 11/28~ 축구 경기를 5시간 전 시점으로 정배 방법만, 농구 체급은 12/1~ 예측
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
    perform public.fl_place_soccer_fav(g.league, g.gid, g.st, g.home, g.away, least(now(), g.st - interval '5 hours'));
    perform set_config('fl.open_h', '72', true);
    perform public.fl_place_soccer_fav(g.league, g.gid, g.st, g.home, g.away, least(now(), g.st - interval '5 hours'));
  end loop;
  perform set_config('fl.open_h', '24', true);
end $$;
select public.run_tier_mock_bets();
select public.grade_flow_mock_bets();
