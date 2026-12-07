-- CBA 모의베팅 (2026-12-07 사용자 요청 — 홈 위주 · 흐름 따라가기/반대 · 과하게 움직이면 반대 등 여러 방법)
-- 시점 timing 'cba' = 경기 시작 4시간 전 (KBL 흐름 추천과 같은 시점), 그때까지 받은 피나클 기록만.
-- 오픈 = 우리가 처음 받은 피나클 기록 (collect-odds는 시작 24시간 전부터만 받음).
-- 승(ML) 베팅은 market 'spread' · line 0 (농구는 무승부 없음 — 채점 식 그대로).
-- 근거: src/data/cbaGames.ts (BetExplorer 평균배당 5시즌 2,190경기) 홈 1.30~5.00 +8.9% (시즌마다 +6~+13%) · 2.10~3.00 +15% ·
--       3.00~5.00 +18% · 1.15~1.30 −5.7% · 원정 정배 1.15~1.75 → 홈 역배 시즌마다 +6~+26% · 전체 홈 −0.3%.
-- pg_cron 'mock-cba' 10분마다 run_cba_mock_bets(), 채점 grade_flow_mock_bets() (timing 'cba' 포함).

insert into public.mock_strategies (key, label, market, source, note, sort) values
  ('cba_home_ml_all',      'CBA 홈 승 (전 경기)',                 'spread', '비교용',     '홈 승 배당 그대로', 500),
  ('cba_home_ml',          'CBA 홈 승 1.30~5.00',                'spread', '5시즌 +8.9%', '과거 평균배당 기준', 501),
  ('cba_home_ml_open',     'CBA 홈 승 1.30~5.00 (오픈 배당)',     'spread', '비교용',     '같은 픽을 처음 받은 배당으로', 502),
  ('cba_home_dog_ml',      'CBA 홈 역배 승 2.10~5.00',            'spread', '5시즌 +15~18%', '', 503),
  ('cba_home_awayfav_ml',  'CBA 원정 정배 1.15~1.75 → 홈 승',     'spread', '5시즌 +6~26%', '', 504),
  ('cba_home_heavy_ml',    'CBA 홈 강정배 1.15~1.30 승',          'spread', '5시즌 −5.7% (비교)', '', 505),
  ('cba_home_sp_all',      'CBA 홈 핸디 (전 경기)',               'spread', '비교용',     '', 506),
  ('cba_home_sp',          'CBA 홈 핸디 (홈 1.30~5.00)',          'spread', '검증 전',    '', 507),
  ('cba_home_dog_sp',      'CBA 홈 역배 플핸 (홈 2.10~5.00)',     'spread', '검증 전',    '', 508),
  ('cba_home_flow_home',   'CBA 홈 승 1.30~5.00 + 흐름 홈 쪽',    'spread', '검증 전',    '홈 확률 0.5%p+ 오름', 509),
  ('cba_home_flow_away',   'CBA 홈 승 1.30~5.00 + 흐름 원정 쪽',  'spread', '검증 전',    '홈 확률 0.5%p+ 내림', 510),
  ('cba_home_flow_none',   'CBA 홈 승 1.30~5.00 + 흐름 없음',     'spread', '검증 전',    '', 511),
  ('cba_follow',           'CBA 흐름 따라가기 핸디 (0.5%p+)',     'spread', '검증 전',    '승패 확률(없으면 기준점 3%p/점)', 520),
  ('cba_fade',             'CBA 흐름 반대 핸디 (0.5%p+)',         'spread', '검증 전',    '', 521),
  ('cba_follow3',          'CBA 강한 흐름 따라가기 (3%p+)',       'spread', '검증 전',    '', 522),
  ('cba_fade3',            'CBA 강한 흐름 반대 (3%p+)',           'spread', '검증 전',    '', 523),
  ('cba_excess_fade',      'CBA 과한 흐름 반대 (6%p+)',           'spread', '검증 전',    'CBA는 움직임이 커서 6%p를 과함으로', 524),
  ('cba_excess_follow',    'CBA 과한 흐름 따라가기 (6%p+)',       'spread', '비교용',     '', 525),
  ('cba_excess10_fade',    'CBA 아주 과한 흐름 반대 (10%p+)',     'spread', '검증 전',    '', 526),
  ('cba_mix',              'CBA 3~6%p 따라가기 · 6%p+ 반대',      'spread', '검증 전',    '', 527),
  ('cba_ml_follow',        'CBA 흐름 쪽 승 (2%p+)',               'spread', '검증 전',    '핸디 대신 승 배당', 528),
  ('cba_ml_fade',          'CBA 흐름 반대 쪽 승 (2%p+)',          'spread', '검증 전',    '', 529),
  ('cba_line_follow',      'CBA 기준점 2점+ 이동 따라가기',       'spread', '검증 전',    '', 530),
  ('cba_line_fade',        'CBA 기준점 2점+ 이동 반대',           'spread', '검증 전',    '', 531),
  ('cba_line4_fade',       'CBA 기준점 4점+ 이동 반대 (과함)',    'spread', '검증 전',    '', 532),
  ('cba_recent',           'CBA 최근 움직임 쪽',                  'spread', '검증 전',    '마지막으로 움직인 방향', 533),
  ('cba_over',             'CBA 오버 (전 경기)',                  'total',  '비교용',     '', 540),
  ('cba_under',            'CBA 언더 (전 경기)',                  'total',  '비교용',     '', 541),
  ('cba_total_follow',     'CBA 총점 2점+ 이동 따라가기',         'total',  '검증 전',    '', 542),
  ('cba_total_fade',       'CBA 총점 2점+ 이동 반대',             'total',  '검증 전',    '', 543),
  ('cba_total_excess_fade','CBA 총점 5점+ 이동 반대 (과함)',      'total',  '검증 전',    '', 544)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

create or replace function public.cba_add(p_gid text, p_start timestamptz, p_home text, p_away text, p_strat text, p_market text, p_side text, p_line numeric, p_odds numeric, p_ctx jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
  select 'basketball', 'CBA', p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'cba', p_strat, p_market, p_side, p_line, p_odds, p_ctx
  where p_side is not null and p_line is not null and p_odds > 1
  on conflict (game_id, timing, strategy) do nothing
$$;

create or replace function public.cba_place(p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare
  s0 public.odds_lines; s1 public.odds_lines; t0 public.odds_lines; t1 public.odds_lines; m0 public.odds_snapshots; m1 public.odds_snapshots;
  dp numeric; dl numeric; dt numeric; ad numeric; rec int := 0; prev numeric; x record; ctx jsonb; n0 int; n1 int;
  ms text; s text; ho numeric; ao numeric; ln numeric;
begin
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'cba';
  select * into s0 from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'spread' and fetched_at <= p_asof order by fetched_at limit 1;
  select * into s1 from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'spread' and fetched_at <= p_asof order by fetched_at desc limit 1;
  select * into t0 from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'total' and fetched_at <= p_asof order by fetched_at limit 1;
  select * into t1 from public.odds_lines where game_id = p_gid and source = 'pinnacle' and market = 'total' and fetched_at <= p_asof order by fetched_at desc limit 1;
  select * into m0 from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and home_odds > 1 and fetched_at <= p_asof order by fetched_at limit 1;
  select * into m1 from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and home_odds > 1 and fetched_at <= p_asof order by fetched_at desc limit 1;
  if m1.id is null and s1.id is null then return 0; end if;
  -- 흐름 = 홈 승 확률(마진 뺀) 변화, 승패가 없으면 기준점 이동 × 3%p/점
  if m0.id is not null then
    dp := public.fl_nv(m1.home_odds, m1.away_odds) - public.fl_nv(m0.home_odds, m0.away_odds);
    for x in select public.fl_nv(home_odds, away_odds) p from public.odds_snapshots
             where game_id = p_gid and source = 'pinnacle' and home_odds > 1 and fetched_at <= p_asof order by fetched_at loop
      if prev is not null and abs(x.p - prev) >= 0.001 then rec := sign(x.p - prev); end if; prev := x.p;
    end loop;
  elsif s0.id is not null then
    dp := -(s1.line - s0.line) * 0.03;
  end if;
  dl := s1.line - s0.line;            -- 홈 기준: 마이너스 = 홈 쪽으로 이동
  dt := t1.line - t0.line;
  ad := abs(coalesce(dp, 0));
  ms := case when dp >= 0.005 then 'home' when dp <= -0.005 then 'away' end;
  ho := m1.home_odds; ao := m1.away_odds; ln := s1.line;
  ctx := jsonb_build_object('asof', p_asof, 'dp', round(dp, 4), 'rec', rec, 'line', s1.line, 'open_line', s0.line, 'total', t1.line, 'open_total', t0.line,
    'ml', jsonb_build_array(m1.home_odds, m1.away_odds), 'ml_open', jsonb_build_array(m0.home_odds, m0.away_odds));

  -- ── 홈 위주 (승 = line 0) ──
  if ho > 1 then
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_home_ml_all', 'spread', 'home', 0, ho, ctx);
    if ho >= 1.30 and ho < 5.00 then
      perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_home_ml', 'spread', 'home', 0, ho, ctx);
      if m0.home_odds > 1 then perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_home_ml_open', 'spread', 'home', 0, m0.home_odds, ctx); end if;
      perform public.cba_add(p_gid, p_start, p_home, p_away,
        case ms when 'home' then 'cba_home_flow_home' when 'away' then 'cba_home_flow_away' else 'cba_home_flow_none' end, 'spread', 'home', 0, ho, ctx);
      if s1.id is not null then perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_home_sp', 'spread', 'home', ln, s1.home_odds, ctx); end if;
    end if;
    if ho >= 2.10 and ho < 5.00 then
      perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_home_dog_ml', 'spread', 'home', 0, ho, ctx);
      if s1.id is not null then perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_home_dog_sp', 'spread', 'home', ln, s1.home_odds, ctx); end if;
    end if;
    if ao >= 1.15 and ao < 1.75 then perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_home_awayfav_ml', 'spread', 'home', 0, ho, ctx); end if;
    if ho >= 1.15 and ho < 1.30 then perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_home_heavy_ml', 'spread', 'home', 0, ho, ctx); end if;
  end if;
  if s1.id is not null then
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_home_sp_all', 'spread', 'home', ln, s1.home_odds, ctx);
    -- ── 흐름 (핸디) ──
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_follow', 'spread', ms, ln, case ms when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := public.fl_opp(ms);
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_fade', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := case when ad >= 0.03 then ms end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_follow3', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := public.fl_opp(s);
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_fade3', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := case when ad >= 0.06 then ms end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_excess_follow', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := public.fl_opp(s);
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_excess_fade', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := case when ad >= 0.10 then public.fl_opp(ms) end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_excess10_fade', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := case when ad >= 0.06 then public.fl_opp(ms) when ad >= 0.03 then ms end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_mix', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := case rec when 1 then 'home' when -1 then 'away' end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_recent', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    -- 기준점 이동 (홈 기준 line이 내려가면 홈 쪽)
    s := case when dl <= -2 then 'home' when dl >= 2 then 'away' end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_line_follow', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := public.fl_opp(s);
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_line_fade', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
    s := case when dl <= -4 then 'away' when dl >= 4 then 'home' end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_line4_fade', 'spread', s, ln, case s when 'home' then s1.home_odds else s1.away_odds end, ctx);
  end if;
  -- 흐름 (승)
  if ho > 1 then
    s := case when ad >= 0.02 then ms end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_ml_follow', 'spread', s, 0, case s when 'home' then ho else ao end, ctx);
    s := public.fl_opp(s);
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_ml_fade', 'spread', s, 0, case s when 'home' then ho else ao end, ctx);
  end if;
  -- 총점 (home_odds = 오버)
  if t1.id is not null then
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_over', 'total', 'over', t1.line, t1.home_odds, ctx);
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_under', 'total', 'under', t1.line, t1.away_odds, ctx);
    s := case when dt >= 2 then 'over' when dt <= -2 then 'under' end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_total_follow', 'total', s, t1.line, case s when 'over' then t1.home_odds else t1.away_odds end, ctx);
    s := case s when 'over' then 'under' when 'under' then 'over' end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_total_fade', 'total', s, t1.line, case s when 'over' then t1.home_odds else t1.away_odds end, ctx);
    s := case when dt >= 5 then 'under' when dt <= -5 then 'over' end;
    perform public.cba_add(p_gid, p_start, p_home, p_away, 'cba_total_excess_fade', 'total', s, t1.line, case s when 'over' then t1.home_odds else t1.away_odds end, ctx);
  end if;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'cba';
  return n1 - n0;
end $$;

-- 시작 3~4시간 남은 CBA 경기 (p_back이면 지난 경기도 시작 4시간 전 시점으로 소급)
create or replace function public.run_cba_mock_bets(p_back interval default null)
returns int language plpgsql security definer set search_path = public as $$
declare g record; n int := 0;
begin
  for g in
    select distinct on (x->>'id') x->>'id' gid, (x->>'start')::timestamptz st, x->'home'->>'name' home, x->'away'->>'name' away
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.league = 'CBA' and coalesce(x->>'start', '') <> ''
      and case when p_back is null then (x->>'start')::timestamptz > now() + interval '3 hours' and (x->>'start')::timestamptz <= now() + interval '4 hours'
               else (x->>'start')::timestamptz > now() - p_back and (x->>'start')::timestamptz <= now() + interval '4 hours' end
      and not exists (select 1 from public.mock_bets b where b.game_id = x->>'id' and b.timing = 'cba')
    order by x->>'id', s.game_date desc
  loop
    n := n + public.cba_place(g.gid, g.st, g.home, g.away, case when p_back is null then now() else least(now(), g.st - interval '4 hours') end);
  end loop;
  return n;
end $$;

select cron.schedule('mock-cba', '*/10 * * * *', $$select public.run_cba_mock_bets()$$);
