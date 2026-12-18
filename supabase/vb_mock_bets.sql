-- 배구(V리그 남·여) 기본 룰 모의베팅 (2026-12-18 사용자 요청 — 그동안 기록으로 갈 만한 베팅을 최대한 많이 모의로)
-- 시점 timing 'vb' = 경기 시작 4시간 30분 전 (사용자 베팅 시각: 평일 19시 경기 → 14:30, 주말 14시 → 09:30)
-- 배당: 승 = 그때 피나클 승패(없으면 다른 출처). 세트 핸디·세트 언오버 = 피나클에 같은 기준점이 있으면 그 배당,
--   없으면 과거 5시즌 곡선(src/lib/volleyPredict.ts setDistribution과 같은 계수)으로 낸 확률 → 0.95/p 추정 (ctx.est).
--   총득점·1세트 득점 = 사용자 규칙대로 양쪽 1.85 가정, 총득점 기준점 = volleyPointLine(정배 배당) (사이트 기준점 추정).
-- 시장: spread(세트 핸디, line = 홈 기준, 승 = ±0.5) · total(세트 수) · pts(총득점) · s1(1세트 두 팀 득점 합)
-- 채점 = vb_set_scores (세트 점수까지 다 들어온 경기).

-- 세트 스코어 분포 (홈 기준 3-0, 3-1, 3-2, 2-3, 1-3, 0-3)
create or replace function public.vb_set_dist(p_code text, p_home numeric) returns numeric[]
language plpgsql immutable as $$
declare
  fav_home boolean := p_home >= 0.5;
  fp numeric := least(0.97, greatest(0.5, case when p_home >= 0.5 then p_home else 1 - p_home end));
  x numeric := ln(fp / (1 - fp));
  c numeric[];
  cum numeric[] := '{}';
  f numeric[];
  s numeric; fw numeric; want numeric; v numeric; i int;
begin
  c := case p_code
    when 'M_home' then array[-1.508,0.724, -0.568,0.847, 0.053,0.934, 0.804,0.812, 1.734,1.001]
    when 'M_away' then array[-1.728,1.246, -0.58,1.234, -0.15,1.161, 0.695,0.742, 1.983,-0.062]
    when 'W_home' then array[-1.753,1.024, -0.7,1.245, 0.103,1.093, 0.713,1.027, 1.484,1.429]
    else              array[-1.706,0.793, -0.666,0.952, -0.18,1.147, 0.314,1.17, 0.933,1.476] end;
  -- p_code는 'M'|'W' + 정배 쪽
  for i in 0..4 loop
    v := 1 / (1 + exp(-(c[i*2+1] + c[i*2+2] * x)));
    v := least(1, greatest(case when i = 0 then 0 else cum[i] end, v));
    cum := cum || v;
  end loop;
  f := array[cum[1], cum[2]-cum[1], cum[3]-cum[2], cum[4]-cum[3], cum[5]-cum[4], 1-cum[5]];
  for i in 1..6 loop f[i] := greatest(0, f[i]); end loop;
  s := f[1]+f[2]+f[3]+f[4]+f[5]+f[6];
  fw := (f[1]+f[2]+f[3]) / s;
  want := fp;
  for i in 1..6 loop
    f[i] := f[i] * (case when i <= 3 then (case when fw > 0 then want / fw else 0 end) else (case when fw < 1 then (1 - want) / (1 - fw) else 0 end) end) / s;
  end loop;
  if fav_home then return f; end if;
  return array[f[6], f[5], f[4], f[3], f[2], f[1]];
end $$;

-- 총득점 사이트 기준점 추정 (src/lib/volleyPredict.ts volleyPointLine과 같음)
create or replace function public.vb_pts_line(p_fav numeric) returns numeric language sql immutable as $$
  select round(v - 0.5) + 0.5 from (select case
    when p_fav <= 1.20 then greatest(160.5, 169.5 + (p_fav - 1.20) * 70)
    when p_fav <= 1.30 then 169.5 + (p_fav - 1.20) * 70
    when p_fav <= 1.40 then 176.5 + (p_fav - 1.30) * 20
    when p_fav < 1.85 then 178.5 + (p_fav - 1.40) * 8 / 0.45
    else 186.5 end v) t
$$;

create or replace function public.vb_add(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_strat text,
  p_market text, p_side text, p_line numeric, p_odds numeric, p_ctx jsonb) returns void language sql as $$
  insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
  select 'volleyball', p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'vb',
    p_strat, p_market, p_side, p_line, round(p_odds, 2), p_ctx
  where p_odds is not null and p_odds > 1
    and not exists (select 1 from public.mock_bets b where b.game_id = p_gid and b.timing = 'vb' and b.strategy = p_strat)
$$;

create or replace function public.vb_place_game(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql as $$
declare
  ml record; sp record; tt record;
  ho numeric; ao numeric; ph numeric; fav_home boolean; fo numeric; dogo numeric; band text;
  d numeric[]; code text; ctx jsonb; n0 int; n1 int;
  fs text; ds text;            -- 정배 쪽 / 역배 쪽 ('home'|'away')
  sg numeric;                  -- 정배가 홈이면 -1, 원정이면 +1 (홈 기준 line 만들 때)
  p_m15 numeric; p_m25 numeric; p_p15 numeric; p_p25 numeric; p_o35 numeric; p_u45 numeric;
  o_m15 numeric; o_p15 numeric; o_m25 numeric; o_p25 numeric; o_o35 numeric; o_u45 numeric;
  e_src jsonb := '{}';
  pl numeric; b text;
begin
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'vb';
  select home_odds, away_odds, source into ml from public.odds_snapshots
    where game_id = p_gid and fetched_at <= p_asof and home_odds > 1 and away_odds > 1
    order by (source = 'pinnacle') desc, fetched_at desc limit 1;
  if ml is null then return 0; end if;
  ho := ml.home_odds; ao := ml.away_odds;
  ph := (1 / ho) / (1 / ho + 1 / ao);
  fav_home := ho <= ao;
  fo := least(ho, ao); dogo := greatest(ho, ao);
  fs := case when fav_home then 'home' else 'away' end; ds := case when fav_home then 'away' else 'home' end;
  sg := case when fav_home then -1 else 1 end;
  band := case when fo < 1.30 then 'a' when fo < 1.50 then 'b' when fo < 1.70 then 'c' else 'd' end;
  code := case when p_league like '%여자%' then 'W' else 'M' end || '_' || fs;
  d := public.vb_set_dist(code, ph);
  -- 정배 기준 확률 (d는 홈 기준 3-0,3-1,3-2,2-3,1-3,0-3)
  if fav_home then p_m25 := d[1]; p_m15 := d[1] + d[2]; p_p25 := 1 - d[1];
  else p_m25 := d[6]; p_m15 := d[6] + d[5]; p_p25 := 1 - d[6]; end if;
  p_p15 := 1 - p_m15;
  p_o35 := 1 - d[1] - d[6];
  p_u45 := 1 - d[3] - d[4];

  -- 피나클 같은 기준점 배당 (있으면)
  select line, home_odds, away_odds into sp from public.odds_lines
    where game_id = p_gid and market = 'spread' and source = 'pinnacle' and fetched_at <= p_asof order by fetched_at desc limit 1;
  select line, home_odds, away_odds into tt from public.odds_lines
    where game_id = p_gid and market = 'total' and source = 'pinnacle' and fetched_at <= p_asof order by fetched_at desc limit 1;
  o_m15 := 0.95 / p_m15; o_p15 := 0.95 / p_p15; o_m25 := 0.95 / p_m25; o_p25 := 0.95 / p_p25; o_o35 := 0.95 / p_o35; o_u45 := 0.95 / p_u45;
  if sp is not null and abs(sp.line) = 1.5 then
    -- sp.line = 홈 기준. 정배 -1.5 = 홈 기준 sg*1.5
    if sp.line = sg * 1.5 then
      o_m15 := case when fav_home then sp.home_odds else sp.away_odds end;
      o_p15 := case when fav_home then sp.away_odds else sp.home_odds end;
      e_src := e_src || '{"m15":"pinnacle","p15":"pinnacle"}';
    end if;
  end if;
  if sp is not null and abs(sp.line) = 2.5 and sp.line = sg * 2.5 then
    o_m25 := case when fav_home then sp.home_odds else sp.away_odds end;
    o_p25 := case when fav_home then sp.away_odds else sp.home_odds end;
    e_src := e_src || '{"m25":"pinnacle","p25":"pinnacle"}';
  end if;
  if tt is not null and tt.line = 3.5 then o_o35 := tt.home_odds; e_src := e_src || '{"o35":"pinnacle"}'; end if;
  if tt is not null and tt.line = 4.5 then o_u45 := tt.away_odds; e_src := e_src || '{"u45":"pinnacle"}'; end if;

  pl := public.vb_pts_line(fo);
  ctx := jsonb_build_object('fav', fs, 'fav_odds', fo, 'dog_odds', dogo, 'band', band, 'ml_src', ml.source,
    'p', jsonb_build_object('m15', round(p_m15, 3), 'm25', round(p_m25, 3), 'o35', round(p_o35, 3), 'u45', round(p_u45, 3), 'dist', d),
    'odds_src', e_src, 'pts_line', pl, 'pin_spread', case when sp is null then null else sp.line end,
    'pin_total', case when tt is null then null else tt.line end, 'asof', p_asof);

  -- ① 승패 (승 = 세트 핸디 ±0.5)
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_fav_win', 'spread', fs, sg * 0.5, fo, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_fav_win_' || band, 'spread', fs, sg * 0.5, fo, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_fav_win_' || fs, 'spread', fs, sg * 0.5, fo, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_dog_win', 'spread', ds, sg * 0.5, dogo, ctx);
  if band in ('c', 'd') then perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_dog_win_close', 'spread', ds, sg * 0.5, dogo, ctx); end if;
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_home_win', 'spread', 'home', -0.5, ho, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_away_win', 'spread', 'away', 0.5, ao, ctx);
  -- ② 세트 핸디
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_fav_m15', 'spread', fs, sg * 1.5, o_m15, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_fav_m15_' || band, 'spread', fs, sg * 1.5, o_m15, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_dog_p15', 'spread', ds, sg * 1.5, o_p15, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_dog_p15_' || band, 'spread', ds, sg * 1.5, o_p15, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_dog_p15_' || ds, 'spread', ds, sg * 1.5, o_p15, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_dog_p25', 'spread', ds, sg * 2.5, o_p25, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_dog_p25_' || band, 'spread', ds, sg * 2.5, o_p25, ctx);
  if band = 'a' then perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_fav_m25_a', 'spread', fs, sg * 2.5, o_m25, ctx); end if;
  -- ③ 세트 수
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_o35', 'total', 'over', 3.5, o_o35, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_o35_' || band, 'total', 'over', 3.5, o_o35, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_u45', 'total', 'under', 4.5, o_u45, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_u45_' || band, 'total', 'under', 4.5, o_u45, ctx);
  -- ④ 총득점 (양쪽 1.85) — 사이트 기준점 추정 · 185.5 고정
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_over', 'pts', 'over', pl, 1.85, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_under', 'pts', 'under', pl, 1.85, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_over_' || band, 'pts', 'over', pl, 1.85, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_under_' || band, 'pts', 'under', pl, 1.85, ctx);
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_u1855', 'pts', 'under', 185.5, 1.85, ctx);
  if fo >= 1.60 then
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_u1855_close', 'pts', 'under', 185.5, 1.85, ctx);
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_pts_o1855_close', 'pts', 'over', 185.5, 1.85, ctx);
  end if;
  -- ⑤ 1세트 득점 (양쪽 1.85)
  foreach b in array array['o445', 'o455', 'u455', 'u465'] loop
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_s1_' || b, 's1',
      case when left(b, 1) = 'o' then 'over' else 'under' end, substr(b, 2, 2)::numeric + 0.5, 1.85, ctx);
  end loop;
  if band in ('c', 'd') then
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_s1_o455_close', 's1', 'over', 45.5, 1.85, ctx);
  else
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_s1_u455_fav', 's1', 'under', 45.5, 1.85, ctx);
  end if;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'vb';
  return n1 - n0;
end $$;

-- 시작 4시간 10분~4시간 30분 남은 경기 (10분마다)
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
  end loop;
  return n;
end $$;

-- 채점: vb_set_scores (세트 점수 칸 수 = 세트 스코어 합일 때만 저장되는 표)
create or replace function public.grade_vb_mock_bets() returns int language plpgsql as $$
declare n int;
begin
  with f as (
    select v.game_id gid, v.home_sets hs, v.away_sets aws, v.home_pts + v.away_pts pts,
      ((v.sets->0->>0)::int + (v.sets->0->>1)::int) s1
    from public.vb_set_scores v where v.home_sets is not null and v.away_sets is not null
  ), r as (
    select b.id, f.hs, f.aws,
      case b.market when 'spread' then (f.hs - f.aws) + b.line
                    when 'total' then (f.hs + f.aws) - b.line
                    when 'pts' then f.pts - b.line
                    when 's1' then f.s1 - b.line end x
    from public.mock_bets b join f on f.gid = b.game_id
    where b.timing = 'vb' and (b.graded_at is null or b.result_home <> f.hs or b.result_away <> f.aws)
  )
  update public.mock_bets b set result_home = r.hs, result_away = r.aws, graded_at = now(),
    push = (r.x = 0),
    hit = case when r.x = 0 then null when b.side in ('home', 'over') then r.x > 0 else r.x < 0 end,
    profit = case when r.x = 0 then 0 when (case when b.side in ('home', 'over') then r.x > 0 else r.x < 0 end) then round(b.odds - 1, 3) else -1 end
  from r where r.id = b.id and r.x is not null;
  get diagnostics n = row_count;
  return n;
end $$;

-- 방법 이름 (sort 500번대)
insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('vb_fav_win',        '정배 승 (전 경기)',                    'spread', 'pinnacle', '그때 피나클 승패 배당', 500),
 ('vb_fav_win_a',      '정배 승 · 정배 1.30 미만',             'spread', 'pinnacle', null, 501),
 ('vb_fav_win_b',      '정배 승 · 정배 1.30~1.49',             'spread', 'pinnacle', null, 502),
 ('vb_fav_win_c',      '정배 승 · 정배 1.50~1.69',             'spread', 'pinnacle', null, 503),
 ('vb_fav_win_d',      '정배 승 · 정배 1.70↑',                 'spread', 'pinnacle', null, 504),
 ('vb_fav_win_home',   '정배 승 · 홈 정배',                    'spread', 'pinnacle', null, 505),
 ('vb_fav_win_away',   '정배 승 · 원정 정배',                  'spread', 'pinnacle', null, 506),
 ('vb_dog_win',        '역배 승 (전 경기)',                    'spread', 'pinnacle', null, 507),
 ('vb_dog_win_close',  '역배 승 · 박빙 (정배 1.50↑)',          'spread', 'pinnacle', null, 508),
 ('vb_home_win',       '홈 승 (전 경기)',                      'spread', 'pinnacle', null, 509),
 ('vb_away_win',       '원정 승 (전 경기)',                    'spread', 'pinnacle', null, 510),
 ('vb_fav_m15',        '정배 -1.5 (전 경기)',                  'spread', 'curve', '피나클 같은 기준점 없으면 곡선 추정 0.95/p', 520),
 ('vb_fav_m15_a',      '정배 -1.5 · 정배 1.30 미만',           'spread', 'curve', null, 521),
 ('vb_fav_m15_b',      '정배 -1.5 · 정배 1.30~1.49',           'spread', 'curve', null, 522),
 ('vb_fav_m15_c',      '정배 -1.5 · 정배 1.50~1.69',           'spread', 'curve', null, 523),
 ('vb_fav_m15_d',      '정배 -1.5 · 정배 1.70↑',               'spread', 'curve', null, 524),
 ('vb_fav_m25_a',      '정배 -2.5 (셧아웃) · 정배 1.30 미만',  'spread', 'curve', null, 525),
 ('vb_dog_p15',        '역배 +1.5 (전 경기)',                  'spread', 'curve', null, 530),
 ('vb_dog_p15_a',      '역배 +1.5 · 정배 1.30 미만',           'spread', 'curve', null, 531),
 ('vb_dog_p15_b',      '역배 +1.5 · 정배 1.30~1.49',           'spread', 'curve', null, 532),
 ('vb_dog_p15_c',      '역배 +1.5 · 정배 1.50~1.69',           'spread', 'curve', null, 533),
 ('vb_dog_p15_d',      '역배 +1.5 · 정배 1.70↑',               'spread', 'curve', null, 534),
 ('vb_dog_p15_home',   '역배 +1.5 · 홈 역배',                  'spread', 'curve', null, 535),
 ('vb_dog_p15_away',   '역배 +1.5 · 원정 역배',                'spread', 'curve', null, 536),
 ('vb_dog_p25',        '역배 +2.5 (전 경기)',                  'spread', 'curve', null, 540),
 ('vb_dog_p25_a',      '역배 +2.5 · 정배 1.30 미만',           'spread', 'curve', null, 541),
 ('vb_dog_p25_b',      '역배 +2.5 · 정배 1.30~1.49',           'spread', 'curve', null, 542),
 ('vb_dog_p25_c',      '역배 +2.5 · 정배 1.50~1.69',           'spread', 'curve', null, 543),
 ('vb_dog_p25_d',      '역배 +2.5 · 정배 1.70↑',               'spread', 'curve', null, 544),
 ('vb_o35',            '3.5 세트 오버 (전 경기)',              'total', 'curve', '피나클 3.5 있으면 그 배당', 550),
 ('vb_o35_a',          '3.5 세트 오버 · 정배 1.30 미만',       'total', 'curve', null, 551),
 ('vb_o35_b',          '3.5 세트 오버 · 정배 1.30~1.49',       'total', 'curve', null, 552),
 ('vb_o35_c',          '3.5 세트 오버 · 정배 1.50~1.69',       'total', 'curve', null, 553),
 ('vb_o35_d',          '3.5 세트 오버 · 정배 1.70↑',           'total', 'curve', null, 554),
 ('vb_u45',            '4.5 세트 언더 (전 경기)',              'total', 'curve', '피나클 4.5 있으면 그 배당', 560),
 ('vb_u45_a',          '4.5 세트 언더 · 정배 1.30 미만',       'total', 'curve', null, 561),
 ('vb_u45_b',          '4.5 세트 언더 · 정배 1.30~1.49',       'total', 'curve', null, 562),
 ('vb_u45_c',          '4.5 세트 언더 · 정배 1.50~1.69',       'total', 'curve', null, 563),
 ('vb_u45_d',          '4.5 세트 언더 · 정배 1.70↑',           'total', 'curve', null, 564),
 ('vb_pts_over',       '총득점 오버 · 사이트 기준점(추정)',    'pts', 'assume', '배당 1.85 가정, 기준점 = 정배 배당으로 추정', 570),
 ('vb_pts_under',      '총득점 언더 · 사이트 기준점(추정)',    'pts', 'assume', null, 571),
 ('vb_pts_over_a',     '총득점 오버 · 정배 1.30 미만',         'pts', 'assume', null, 572),
 ('vb_pts_over_b',     '총득점 오버 · 정배 1.30~1.49',         'pts', 'assume', null, 573),
 ('vb_pts_over_c',     '총득점 오버 · 정배 1.50~1.69',         'pts', 'assume', null, 574),
 ('vb_pts_over_d',     '총득점 오버 · 정배 1.70↑',             'pts', 'assume', null, 575),
 ('vb_pts_under_a',    '총득점 언더 · 정배 1.30 미만',         'pts', 'assume', null, 576),
 ('vb_pts_under_b',    '총득점 언더 · 정배 1.30~1.49',         'pts', 'assume', null, 577),
 ('vb_pts_under_c',    '총득점 언더 · 정배 1.50~1.69',         'pts', 'assume', null, 578),
 ('vb_pts_under_d',    '총득점 언더 · 정배 1.70↑',             'pts', 'assume', null, 579),
 ('vb_pts_u1855',      '총득점 185.5 언더 (전 경기)',          'pts', 'assume', '배당 1.85 가정', 580),
 ('vb_pts_u1855_close','총득점 185.5 언더 · 정배 1.60↑',       'pts', 'assume', '사용자 아이디어 — 박빙인데 185.5는 높다', 581),
 ('vb_pts_o1855_close','총득점 185.5 오버 · 정배 1.60↑ (비교)', 'pts', 'assume', null, 582),
 ('vb_s1_o445',        '1세트 44.5 오버',                      's1', 'assume', '배당 1.85 가정', 590),
 ('vb_s1_o455',        '1세트 45.5 오버',                      's1', 'assume', null, 591),
 ('vb_s1_u455',        '1세트 45.5 언더',                      's1', 'assume', null, 592),
 ('vb_s1_u465',        '1세트 46.5 언더',                      's1', 'assume', null, 593),
 ('vb_s1_o455_close',  '1세트 45.5 오버 · 정배 1.50↑',         's1', 'assume', null, 594),
 ('vb_s1_u455_fav',    '1세트 45.5 언더 · 정배 1.50 미만',     's1', 'assume', null, 595)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

-- 타이머 (같은 이름이면 덮어씀)
select cron.schedule('mock-vb', '*/10 * * * *', 'select public.run_vb_mock_bets()');
select cron.schedule('mock-vb-grade', '57 * * * *', 'select public.grade_vb_mock_bets()');
