-- 배당 흐름 모의베팅 (2026-12-05 사용자 요청 — 축구·농구·배구 모든 경기에 배당 흐름으로 따라가기·반대·과하면 반대 등 여러 방법을 계속 모의 베팅)
-- 시점 'h5' = 경기 시작 5시간 전 (그때까지 받은 피나클 기록만 씀). 오픈 = 경기 시작 24시간 전 마지막 피나클 기록 (2026-12-06 사용자 결정 — 그 전 기록이 없으면 처음 받은 기록).
-- 같은 표 mock_bets·mock_strategies (방법 키 'fl_'), mock_bets.sport 칸 추가. 손익 = 1단위, 그 시점 피나클 배당.
-- 흐름 크기 = 승패(축구는 승무패) 마진 뺀 확률 변화 (축구는 (홈 변화 − 원정 변화)/2) — 미세 0.5%p · 강함 2%p · 과함 5%p.
--   승패 기록이 없으면 핸디 기준점 이동 × (농구 3%p/점 · 배구 10%p/세트) + 같은 기준점 배당 변화.
-- 베팅 = 농구·배구는 그 시점 피나클 핸디 기준점, 축구는 피나클 아시안 핸디 주력 라인(±0.5·±1.5·±2.5 중 양쪽 배당이 가장 비슷한 것).
-- 언오버 흐름 = 기준점 이동 × (농구 2%p/점 · 배구 10%p/세트) + 같은 기준점 오버 확률 변화, 축구는 2.5 오버 확률 변화.
-- 축구 72시간 흐름 (2026-12-06 사용자 요청): 같은 방법을 오픈 = 시작 72시간 전 마지막 기록으로 한 번 더 — 방법 키 끝 '_72', 이름 앞 '[72h]'.
--   설정값 fl.open_h(72)를 run_flow_mock_bets가 잠깐 켜고 fl_place_soccer를 다시 부름 → fl_add가 키에 '_72'를 붙임. collect-soccer v21이 24~72시간 전 배당을 6시간에 한 번 저장.
-- 지우는 SQL은 넣지 않는다.

alter table public.mock_bets add column if not exists sport text;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('fl_follow','흐름 따라가기 (0.5%p+)','spread','검증 전','돈이 조금이라도 몰린 쪽',300),
 ('fl_fade','흐름 반대 (0.5%p+)','spread','검증 전','',301),
 ('fl_follow2','강한 흐름 따라가기 (2%p+)','spread','검증 전','',302),
 ('fl_fade2','강한 흐름 반대 (2%p+)','spread','검증 전','',303),
 ('fl_excess_follow','과한 흐름 따라가기 (5%p+)','spread','검증 전','비교용',304),
 ('fl_excess_fade','과한 흐름 반대 (5%p+)','spread','검증 전','과하게 가면 반대',305),
 ('fl_mix','2~5%p 따라가기 · 5%p+ 반대','spread','검증 전','어느 선을 넘으면 반대로',306),
 ('fl_recent','최근 움직임 따라가기','spread','검증 전','마지막으로 배당이 움직인 방향',307),
 ('fl_reversal','흐름 반전 → 최근 쪽','spread','검증 전','처음 대비 흐름과 최근 움직임이 반대일 때만',308),
 ('fl_still_dog','흐름 없음 (0.5%p 미만) → 역배','spread','검증 전','',309),
 ('fl_s_plus_rule','축구 역배 플핸 룰 (정배 그대로·↑ · 역배 그대로·↓)','spread','사용자 룰 2026-12-06 (넓힘)','정배 1.80↑ +0.5 · 1.40~1.79 +1.5 · 1.10~1.39 +2.5',310),
 ('fl_s_draw_dog','축구 무 확률 1%p+ 상승 → 역배 +0.5','spread','검증 전','',311),
 ('fl_t_follow','언오버 흐름 따라가기 (0.5%p+)','total','검증 전','',320),
 ('fl_t_fade','언오버 흐름 반대 (0.5%p+)','total','검증 전','',321),
 ('fl_t_follow2','언오버 강한 흐름 따라가기 (2%p+)','total','검증 전','',322),
 ('fl_t_excess_fade','언오버 과한 흐름 반대 (5%p+)','total','검증 전','',323)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

-- 축구 72시간 흐름 판 (같은 방법, 오픈 = 72시간 전)
insert into public.mock_strategies (key, label, market, source, note, sort)
select key || '_72', '[72h] ' || label, market, source, '오픈 = 시작 72시간 전 (축구만)' || case when note <> '' then ' · ' || note else '' end, sort + 100
from public.mock_strategies where key like 'fl\_%' and key not like '%\_72'
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

create or replace function public.fl_nv(a numeric, b numeric) returns numeric
language sql immutable as $$ select case when a > 1 and b > 1 then (1 / a) / (1 / a + 1 / b) end $$;

create or replace function public.fl_opp(s text) returns text
language sql immutable as $$ select case s when 'home' then 'away' when 'away' then 'home' when 'over' then 'under' when 'under' then 'over' end $$;

create or replace function public.fl_add(p_sport text, p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_strat text,
  p_market text, p_side text, p_line numeric, p_odds numeric, p_ctx jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
  select p_sport, p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'h5',
    p_strat || case when coalesce(current_setting('fl.open_h', true), '') in ('', '24') then '' else '_' || current_setting('fl.open_h', true) end,
    p_market, p_side, p_line, p_odds, p_ctx
  where p_side is not null and p_line is not null and p_odds > 1
  on conflict (game_id, timing, strategy) do nothing
$$;

-- 핸디 방법들: dp = 홈 쪽으로 몰린 확률(+ 홈 · − 원정), rec = 마지막 움직임(1 홈 · −1 원정 · 0 없음)
create or replace function public.fl_side_set(p_sport text, p_league text, p_gid text, p_start timestamptz, p_home text, p_away text,
  dp numeric, rec int, ln numeric, ho numeric, ao numeric, dog text, ctx jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare ms text; ad numeric := abs(coalesce(dp, 0)); rs text; s text;
begin
  if ln is null then return; end if;
  ms := case when dp >= 0.005 then 'home' when dp <= -0.005 then 'away' end;
  rs := case rec when 1 then 'home' when -1 then 'away' end;
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_follow', 'spread', ms, ln, case ms when 'home' then ho else ao end, ctx);
  s := public.fl_opp(ms);
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_fade', 'spread', s, ln, case s when 'home' then ho else ao end, ctx);
  s := case when ad >= 0.02 then ms end;
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_follow2', 'spread', s, ln, case s when 'home' then ho else ao end, ctx);
  s := public.fl_opp(s);
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_fade2', 'spread', s, ln, case s when 'home' then ho else ao end, ctx);
  s := case when ad >= 0.05 then ms end;
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_excess_follow', 'spread', s, ln, case s when 'home' then ho else ao end, ctx);
  s := public.fl_opp(s);
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_excess_fade', 'spread', s, ln, case s when 'home' then ho else ao end, ctx);
  s := case when ad >= 0.05 then public.fl_opp(ms) when ad >= 0.02 then ms end;
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_mix', 'spread', s, ln, case s when 'home' then ho else ao end, ctx);
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_recent', 'spread', rs, ln, case rs when 'home' then ho else ao end, ctx);
  s := case when ms is not null and rs = public.fl_opp(ms) then rs end;
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_reversal', 'spread', s, ln, case s when 'home' then ho else ao end, ctx);
  s := case when ms is null then dog end;
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_still_dog', 'spread', s, ln, case s when 'home' then ho else ao end, ctx);
end $$;

-- 언오버 방법들: dt = 오버 쪽으로 몰린 확률
create or replace function public.fl_total_set(p_sport text, p_league text, p_gid text, p_start timestamptz, p_home text, p_away text,
  dt numeric, tl numeric, oo numeric, uo numeric, ctx jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare ms text; ad numeric := abs(coalesce(dt, 0)); s text;
begin
  if tl is null then return; end if;
  ms := case when dt >= 0.005 then 'over' when dt <= -0.005 then 'under' end;
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_t_follow', 'total', ms, tl, case ms when 'over' then oo else uo end, ctx);
  s := public.fl_opp(ms);
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_t_fade', 'total', s, tl, case s when 'over' then oo else uo end, ctx);
  s := case when ad >= 0.02 then ms end;
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_t_follow2', 'total', s, tl, case s when 'over' then oo else uo end, ctx);
  s := case when ad >= 0.05 then public.fl_opp(ms) end;
  perform public.fl_add(p_sport, p_league, p_gid, p_start, p_home, p_away, 'fl_t_excess_fade', 'total', s, tl, case s when 'over' then oo else uo end, ctx);
end $$;

-- 농구·배구: odds_lines(핸디·언오버) + odds_snapshots(승패), source 'pinnacle'
create or replace function public.fl_place_lines(p_sport text, p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz) returns int
language plpgsql security definer set search_path = public as $$
declare
  s0 public.odds_lines; s1 public.odds_lines; t0 public.odds_lines; t1 public.odds_lines; m0 public.odds_snapshots; m1 public.odds_snapshots;
  kl numeric := case when p_sport = 'volleyball' then 0.10 else 0.03 end;
  kt numeric := case when p_sport = 'volleyball' then 0.10 else 0.02 end;
  dp numeric; dt numeric; rec int := 0; prev numeric; x record; dog text; n0 int; n1 int; ctx jsonb;
  -- 오픈 = 경기 시작 24시간 전 마지막 기록 (2026-12-06 사용자 결정), 그 전 기록이 없으면 처음 받은 기록
  bt timestamptz := least(p_start - interval '24 hours', p_asof); os timestamptz; ot timestamptz; om timestamptz;
begin
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'h5';
  os := coalesce((select max(fetched_at) from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'spread' and fetched_at <= bt),
                 (select min(fetched_at) from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'spread' and fetched_at <= p_asof));
  ot := coalesce((select max(fetched_at) from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'total' and fetched_at <= bt),
                 (select min(fetched_at) from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'total' and fetched_at <= p_asof));
  om := coalesce((select max(fetched_at) from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and home_odds > 1 and fetched_at <= bt),
                 (select min(fetched_at) from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and home_odds > 1 and fetched_at <= p_asof));
  select * into s0 from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'spread' and fetched_at >= os and fetched_at <= p_asof order by fetched_at limit 1;
  select * into s1 from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'spread' and fetched_at <= p_asof order by fetched_at desc limit 1;
  select * into t0 from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'total' and fetched_at >= ot and fetched_at <= p_asof order by fetched_at limit 1;
  select * into t1 from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'total' and fetched_at <= p_asof order by fetched_at desc limit 1;
  select * into m0 from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and fetched_at >= om and fetched_at <= p_asof and home_odds > 1 order by fetched_at limit 1;
  select * into m1 from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and home_odds > 1 order by fetched_at desc limit 1;
  if s1.id is null and t1.id is null then return 0; end if;
  if m0.id is not null then
    dp := public.fl_nv(m1.home_odds, m1.away_odds) - public.fl_nv(m0.home_odds, m0.away_odds);
    for x in select public.fl_nv(home_odds, away_odds) p from public.odds_snapshots
             where game_id = p_gid and source = 'pinnacle' and fetched_at >= om and fetched_at <= p_asof and home_odds > 1 order by fetched_at loop
      if prev is not null and abs(x.p - prev) >= 0.001 then rec := sign(x.p - prev); end if; prev := x.p;
    end loop;
  elsif s0.id is not null then
    dp := -(s1.line - s0.line) * kl + case when s1.line = s0.line then public.fl_nv(s1.home_odds, s1.away_odds) - public.fl_nv(s0.home_odds, s0.away_odds) else 0 end;
    for x in select -line * kl + public.fl_nv(home_odds, away_odds) p from public.odds_lines
             where game_id = p_gid and source = 'pinnacle' and market = 'spread' and fetched_at >= os and fetched_at <= p_asof order by fetched_at loop
      if prev is not null and abs(x.p - prev) >= 0.001 then rec := sign(x.p - prev); end if; prev := x.p;
    end loop;
  end if;
  if t0.id is not null then
    dt := (t1.line - t0.line) * kt + case when t1.line = t0.line then public.fl_nv(t1.home_odds, t1.away_odds) - public.fl_nv(t0.home_odds, t0.away_odds) else 0 end;
  end if;
  dog := case when s1.line < 0 then 'away' when s1.line > 0 then 'home' when m1.home_odds > m1.away_odds then 'home' else 'away' end;
  ctx := jsonb_build_object('asof', p_asof, 'dp', round(dp, 4), 'rec', rec, 'line', s1.line, 'open_line', s0.line, 'dt', round(dt, 4), 'total', t1.line, 'open_total', t0.line,
    'ml', jsonb_build_array(m1.home_odds, m1.away_odds), 'ml_open', jsonb_build_array(m0.home_odds, m0.away_odds));
  perform public.fl_side_set(p_sport, p_league, p_gid, p_start, p_home, p_away, dp, rec, s1.line, s1.home_odds, s1.away_odds, dog, ctx);
  perform public.fl_total_set(p_sport, p_league, p_gid, p_start, p_home, p_away, dt, t1.line, t1.home_odds, t1.away_odds, ctx);
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'h5';
  return n1 - n0;
end $$;

-- 축구: pin_matchups·pin_odds (ml p1 홈·p2 무·p3 원정 / spread line = 홈 기준, p1 홈·p3 원정 / total p1 오버·p3 언더)
create or replace function public.fl_place_soccer(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz) returns int
language plpgsql security definer set search_path = public as $$
declare
  mid bigint; a0 record; a1 record; h0 numeric; d0 numeric; w0 numeric; h1 numeric; d1 numeric; w1 numeric;
  dp numeric; ddraw numeric; dt numeric; rec int := 0; prev numeric; x record; ml record; tl0 record; tl1 record;
  fav text; dog text; favo numeric; L numeric; pr record; n0 int; n1 int; ctx jsonb;
  -- 오픈 = 경기 시작 24시간 전 마지막 기록 (2026-12-06 사용자 결정), 그 전 기록이 없으면 처음 받은 기록
  oh int := coalesce(nullif(current_setting('fl.open_h', true), '')::int, 24);   -- 오픈 = 시작 몇 시간 전 (기본 24, 72시간 판은 run_flow_mock_bets가 72로)
  bt timestamptz := least(p_start - make_interval(hours => oh), p_asof); oa timestamptz; ot timestamptz;
begin
  select matchup_id into mid from public.pin_matchups where game_id = p_gid order by last_seen desc limit 1;
  if mid is null then return 0; end if;
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'h5';
  oa := coalesce((select max(fetched_at) from public.pin_odds where matchup_id = mid and market = 'ml' and p1 > 1 and p2 > 1 and p3 > 1 and fetched_at <= bt),
                 (select min(fetched_at) from public.pin_odds where matchup_id = mid and market = 'ml' and p1 > 1 and p2 > 1 and p3 > 1 and fetched_at <= p_asof));
  ot := coalesce((select max(fetched_at) from public.pin_odds where matchup_id = mid and market = 'total' and line = 2.5 and p1 > 1 and p3 > 1 and fetched_at <= bt),
                 (select min(fetched_at) from public.pin_odds where matchup_id = mid and market = 'total' and line = 2.5 and p1 > 1 and p3 > 1 and fetched_at <= p_asof));
  select p1, p2, p3 into a0 from public.pin_odds where matchup_id = mid and market = 'ml' and fetched_at >= oa and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at limit 1;
  select p1, p2, p3 into a1 from public.pin_odds where matchup_id = mid and market = 'ml' and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at desc limit 1;
  if a1 is null then return 0; end if;
  h0 := (1 / a0.p1) / (1 / a0.p1 + 1 / a0.p2 + 1 / a0.p3); d0 := (1 / a0.p2) / (1 / a0.p1 + 1 / a0.p2 + 1 / a0.p3); w0 := 1 - h0 - d0;
  h1 := (1 / a1.p1) / (1 / a1.p1 + 1 / a1.p2 + 1 / a1.p3); d1 := (1 / a1.p2) / (1 / a1.p1 + 1 / a1.p2 + 1 / a1.p3); w1 := 1 - h1 - d1;
  dp := ((h1 - h0) - (w1 - w0)) / 2; ddraw := d1 - d0;
  for x in select ((1 / p1) - (1 / p3)) / (1 / p1 + 1 / p2 + 1 / p3) p from public.pin_odds
           where matchup_id = mid and market = 'ml' and fetched_at >= oa and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at loop
    if prev is not null and abs(x.p - prev) >= 0.002 then rec := sign(x.p - prev); end if; prev := x.p;
  end loop;
  -- 주력 아시안 핸디: 이틀 안 기록 중 기준점마다 마지막 줄, 양쪽 배당이 가장 비슷한 것
  select line, p1, p3 into ml from (
    select distinct on (line) line, p1, p3 from public.pin_odds
    where matchup_id = mid and market = 'spread' and fetched_at <= p_asof and fetched_at > p_asof - interval '2 days' and p1 > 1 and p3 > 1
    order by line, fetched_at desc) z order by abs(p1 - p3) limit 1;
  -- 2.5 오버
  select p1, p3 into tl0 from public.pin_odds where matchup_id = mid and market = 'total' and line = 2.5 and fetched_at >= ot and fetched_at <= p_asof and p1 > 1 and p3 > 1 order by fetched_at limit 1;
  select p1, p3 into tl1 from public.pin_odds where matchup_id = mid and market = 'total' and line = 2.5 and fetched_at <= p_asof and p1 > 1 and p3 > 1 order by fetched_at desc limit 1;
  if tl0 is not null then dt := public.fl_nv(tl1.p1, tl1.p3) - public.fl_nv(tl0.p1, tl0.p3); end if;
  fav := case when a1.p1 <= a1.p3 then 'home' else 'away' end; dog := public.fl_opp(fav);
  favo := least(a1.p1, a1.p3);
  ctx := jsonb_build_object('asof', p_asof, 'open_h', oh, 'dp', round(dp, 4), 'ddraw', round(ddraw, 4), 'rec', rec, 'ah', ml.line, 'dt', round(dt, 4),
    'ml', jsonb_build_array(a1.p1, a1.p2, a1.p3), 'ml_open', jsonb_build_array(a0.p1, a0.p2, a0.p3));
  perform public.fl_side_set('soccer', p_league, p_gid, p_start, p_home, p_away, dp, rec, ml.line, ml.p1, ml.p3, dog, ctx);
  if tl1 is not null then
    perform public.fl_total_set('soccer', p_league, p_gid, p_start, p_home, p_away, dt, 2.5, tl1.p1, tl1.p3, ctx);
  end if;
  -- 사용자 역배 플핸 룰: 오픈 대비 정배 배당 ↑ & 역배 배당 ↓
  -- 2026-12-06 넓힘: 정배 그대로·↑ & 역배 그대로·↓ (둘 다 그대로 제외), 정배 1.80↑ +0.5 (역배 상한 없음) · 1.40~1.79 +1.5 · 1.10~1.39 +2.5
  if (case fav when 'home' then a1.p1 >= a0.p1 and a1.p3 <= a0.p3 else a1.p3 >= a0.p3 and a1.p1 <= a0.p1 end)
     and not (a1.p1 = a0.p1 and a1.p3 = a0.p3) then
    L := case when favo >= 1.80 then 0.5 when favo >= 1.40 then 1.5 when favo >= 1.10 then 2.5 end;
    if L is not null then
      select p1, p3 into pr from public.pin_odds where matchup_id = mid and market = 'spread' and fetched_at <= p_asof and p1 > 1 and p3 > 1
        and line = case dog when 'home' then L else -L end order by fetched_at desc limit 1;
      if pr is not null then
        perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_plus_rule', 'spread', dog, case dog when 'home' then L else -L end,
          case dog when 'home' then pr.p1 else pr.p3 end, ctx);
      end if;
    end if;
  end if;
  -- 무 확률 1%p+ 상승 → 역배 +0.5
  if ddraw >= 0.01 then
    select p1, p3 into pr from public.pin_odds where matchup_id = mid and market = 'spread' and fetched_at <= p_asof and p1 > 1 and p3 > 1
      and line = case dog when 'home' then 0.5 else -0.5 end order by fetched_at desc limit 1;
    if pr is not null then
      perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_draw_dog', 'spread', dog, case dog when 'home' then 0.5 else -0.5 end,
        case dog when 'home' then pr.p1 else pr.p3 end, ctx);
    end if;
  end if;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'h5';
  return n1 - n0;
end $$;

-- 실행: 시작 4~5시간 남은 경기 (10분마다 → 보통 5시간 전 10분 안에 걸림). p_back을 주면 지난 경기도 5시간 전 시점으로 소급.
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
      perform set_config('fl.open_h', '72', true);   -- 같은 방법을 오픈 = 72시간 전으로 한 번 더 (키 '_72')
      n := n + public.fl_place_soccer(g.league, g.gid, g.st, g.home, g.away, asof);
      perform set_config('fl.open_h', '24', true);
    else n := n + public.fl_place_lines(g.sport, g.league, g.gid, g.st, g.home, g.away, asof); end if;
  end loop;
  return n;
end $$;

-- 채점: 일정 '종료'/'Final' 점수 (축구 골·농구 점수·배구 세트), 정수 기준점 같으면 적특. 점수가 바뀌면 다시.
create or replace function public.grade_flow_mock_bets() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with fin as (
    select distinct on (x->>'id') x->>'id' gid, (x->'home'->>'score')::int hs, (x->'away'->>'score')::int aws
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.sport in ('soccer', 'basketball', 'volleyball') and s.game_date >= current_date - 8
      and (x->>'status' ~* 'final|종료') and x->'home'->>'score' ~ '^\d+$' and x->'away'->>'score' ~ '^\d+$'
      and (x->>'start')::timestamptz < now() - interval '90 minutes'
    order by x->>'id', s.game_date desc
  )
  update public.mock_bets b set result_home = f.hs, result_away = f.aws, graded_at = now(),
    push = case when b.market = 'spread' then (f.hs - f.aws) + b.line = 0 else f.hs + f.aws = b.line end,
    hit = case when b.market = 'spread' then case when (f.hs - f.aws) + b.line = 0 then null else ((f.hs - f.aws) + b.line > 0) = (b.side = 'home') end
               else case when f.hs + f.aws = b.line then null else (f.hs + f.aws > b.line) = (b.side = 'over') end end,
    profit = case when b.market = 'spread' then case when (f.hs - f.aws) + b.line = 0 then 0 when ((f.hs - f.aws) + b.line > 0) = (b.side = 'home') then round(b.odds - 1, 3) else -1 end
                  else case when f.hs + f.aws = b.line then 0 when (f.hs + f.aws > b.line) = (b.side = 'over') then round(b.odds - 1, 3) else -1 end end
  from fin f
  where b.timing = 'h5' and f.gid = b.game_id and (b.graded_at is null or b.result_home <> f.hs or b.result_away <> f.aws);
  get diagnostics n = row_count;
  return n;
end $$;

-- 성적 뷰에 sport 칸 (맨 뒤)
create or replace view public.v_mock_bet_stats with (security_invoker = false) as
select b.strategy, b.timing, b.market, s.label, s.source, s.note, s.sort,
  count(*) filter (where b.graded_at is not null and not coalesce(b.push, false)) n,
  count(*) filter (where b.hit) hits,
  count(*) filter (where b.push) pushes,
  round(sum(b.profit) filter (where b.graded_at is not null), 2) profit,
  count(*) filter (where b.graded_at is not null and not coalesce(b.push, false) and b.game_date >= current_date - 7) n7,
  count(*) filter (where b.hit and b.game_date >= current_date - 7) hits7,
  count(*) filter (where b.graded_at is null) pending,
  max(b.game_date) last_date,
  b.league,
  max(b.sport) sport
from public.mock_bets b left join public.mock_strategies s on s.key = b.strategy
group by b.strategy, b.timing, b.market, s.label, s.source, s.note, s.sort, b.league;
grant select on public.v_mock_bet_stats to anon, authenticated;

revoke all on function public.run_flow_mock_bets(interval) from public, anon, authenticated;
revoke all on function public.grade_flow_mock_bets() from public, anon, authenticated;
revoke all on function public.fl_place_lines(text, text, text, timestamptz, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.fl_place_soccer(text, text, timestamptz, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.fl_add(text, text, text, timestamptz, text, text, text, text, text, numeric, numeric, jsonb) from public, anon, authenticated;
revoke all on function public.fl_side_set(text, text, text, timestamptz, text, text, numeric, int, numeric, numeric, numeric, text, jsonb) from public, anon, authenticated;
revoke all on function public.fl_total_set(text, text, text, timestamptz, text, text, numeric, numeric, numeric, numeric, jsonb) from public, anon, authenticated;

select cron.schedule('mock-flow-h5', '*/10 * * * *', 'select public.run_flow_mock_bets()');
select cron.schedule('mock-flow-grade', '55 * * * *', 'select public.grade_flow_mock_bets()');

-- 2026-12-06 역배 플핸 룰 넓힘 (이미 만든 DB 줄 고치기)
update public.mock_strategies set label = '축구 역배 플핸 룰 (정배 그대로·↑ · 역배 그대로·↓)', source = '사용자 룰 2026-12-06 (넓힘)',
  note = '정배 1.80↑ +0.5 · 1.40~1.79 +1.5 · 1.10~1.39 +2.5' where key = 'fl_s_plus_rule';
update public.mock_strategies set label = '[72h] 축구 역배 플핸 룰 (정배 그대로·↑ · 역배 그대로·↓)', source = '사용자 룰 2026-12-06 (넓힘)',
  note = '오픈 = 시작 72시간 전 (축구만) · 정배 1.80↑ +0.5 · 1.40~1.79 +1.5 · 1.10~1.39 +2.5' where key = 'fl_s_plus_rule_72';
