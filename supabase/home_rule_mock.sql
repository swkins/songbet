-- 국내 리그 추천 V3 = 늘 홈 모의베팅 (2027-01-02 사용자 요청) — src/lib/homeRule.ts krHome · src/lib/vbRule.ts vbHome과 같은 계산, 소급 없음
--  kr_v3: KBL·WKBL 시작 4시간 전 (kr_rule_kbl3·kr_rule_wkbl5 줄이 들어오면 같은 시점), 기준 배당 main_lines·main_odds
--  vb_home(승)·vb_home_hc(홈 -1.5/+2.5세트): V리그 시작 4시간 30분 전. 세트 핸디는 피나클 그 기준점 배당, 없으면 최소 배당 가정(ctx.odds_src 'min')
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('kr_v3', 'V3 (지금 추천): 늘 홈 · 홈 배당 구간마다 승/핸디', 'spread', '사용자 룰', '시작 4시간 전, 2027-01-02 저녁 경기부터', 0, true),
 ('vb_home', 'V3 (지금 추천): 늘 홈 승', 'spread', '사용자 룰', '피나클 승 배당, 2027-01-02 저녁 경기부터', -2, true),
 ('vb_home_hc', 'V3 (지금 추천): 홈 배당 1.30 미만 -1.5 · 여자 2.10↑ +2.5세트', 'spread', '사용자 룰', '최소 배당 이상일 때만, 2027-01-02 저녁 경기부터', -1, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = replace(label, '(지금 추천)', '(예전 추천)') where key in ('kr_v2', 'vb_v3', 'vb_v2_m15');

create or replace function public.kr_home_place(p_id bigint) returns int language plpgsql security definer set search_path = public as $$
declare b record; l record; m record; w boolean; bl numeric; od numeric; n int;
begin
  select * into b from mock_bets where id = p_id and strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5');
  if not found then return 0; end if;
  select line, home_odds, source into l from main_lines where game_id = b.game_id and market = 'spread' and line is not null and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  select home_odds h, away_odds a into m from main_odds where game_id = b.game_id and home_odds > 1 and away_odds > 1 and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  if l.line is null then return 0; end if;
  w := l.line = 0 or coalesce(case when b.league = 'KBL' then m.h >= 1.30 and m.h < 1.50 else (m.h >= 1.30 and m.h < 1.50) or (m.h >= 1.75 and m.h < 2.70) end, false);
  if w then
    if m.h is null then return 0; end if;
    bl := 0; od := m.h;
  else
    bl := greatest(1.5, case when l.line = trunc(l.line) then abs(l.line) + 0.5 else abs(l.line) end) * sign(l.line);
    od := 1 / (1 / l.home_odds + (bl - l.line) * 2 * 0.0175);   -- 기준점을 옮긴 만큼 배당 추정
  end if;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values (b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'kr_v3', 'spread', 'home', bl, round(od, 2), b.placed_at,
    jsonb_build_object('kind', case when w then 'win' when bl < 0 then 'minus' else 'plus' end, 'home_ml', m.h, 'line', l.line, 'src', l.source, 'odds_est', not w and bl <> l.line))
  on conflict (game_id, timing, strategy) do nothing;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.kr_home_place(bigint) from public, anon, authenticated;
create or replace function public.kr_home_copy() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.kr_home_place(new.id); return null; end $$;
revoke all on function public.kr_home_copy() from public, anon, authenticated;
create or replace trigger mock_bets_kr_home after insert on public.mock_bets for each row when (new.strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5')) execute function public.kr_home_copy();

create or replace function public.vb_place_home(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql as $$
declare o record; c record; dp numeric; wo boolean := p_league like '%여자%'; ln numeric; mn numeric; od numeric; x jsonb;
begin
  select home_odds h, away_odds a into o from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and fetched_at < p_start and home_odds > 1 and away_odds > 1 order by fetched_at limit 1;
  select home_odds h, away_odds a into c from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and fetched_at < p_start and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  if c.h is null then return 0; end if;
  dp := 100 * (c.a / (c.h + c.a) - o.a / (o.h + o.a));
  x := jsonb_build_object('ml', jsonb_build_array(c.h, c.a), 'dp', round(dp, 2), 'rise', dp <= -2, 'asof', p_asof);
  if c.h < 1.30 then ln := -1.5; mn := case when wo then 1.30 else 1.56 end;
  elsif wo and c.h >= 2.70 then ln := 2.5; mn := 1.47;
  elsif wo and c.h >= 2.10 then ln := 2.5; mn := 1.30;
  end if;
  if ln is null then
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_home', 'spread', 'home', 0, c.h, x);
    return 1;
  end if;
  select home_odds into od from public.odds_lines where game_id = p_gid and market = 'spread' and source = 'pinnacle' and line = ln and fetched_at <= p_asof and fetched_at < p_start order by fetched_at desc limit 1;
  if od < mn then return 0; end if;
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_home_hc', 'spread', 'home', ln, coalesce(od, mn), x || jsonb_build_object('min', mn, 'odds_src', case when od is null then 'min' else 'pinnacle' end));
  return 1;
end $$;

do $$ declare f text := pg_get_functiondef('public.run_vb_mock_bets()'::regprocedure); a text := 'n := n + public.vb_place_v3(g.league, g.gid, g.st, g.home, g.away, now());';
begin
  if f like '%vb_place_home%' then return; end if;
  if position(a in f) = 0 then raise exception 'run_vb_mock_bets에서 vb_place_v3 줄을 못 찾음'; end if;
  execute replace(f, a, a || E'\n    ' || replace(a, 'vb_place_v3', 'vb_place_home'));
end $$;
