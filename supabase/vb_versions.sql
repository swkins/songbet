-- 배구 추천 V1 · V2 (2026-12-25 사용자 요청 — 그 전 추천(오버롤 룰) = V1). V2 = src/lib/vbRule.ts와 같은 계산 — 고치면 같이
--  vb_v2 = 홈 승 (어느 쪽이든 정배 1.30 미만이면 없음), 피나클 지금 배당, market spread · line 0
--  vb_v2_pts = 포인트 확률 높은 쪽, 전 경기 — 기준점은 추정(vb_pts_line), 배당 1.85 가정
--  timing 'vb' = 시작 4시간 30분 전, 채점 grade_vb_mock_bets. V1(vb_v1) = vbo_rule 줄 복사(피나클 승 배당, timing 'ovb')
insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('vb_v2', 'V2 (지금 추천): 일반승 — 홈 승, 정배 1.30 미만 경기는 없음', 'spread', '사용자 룰', '피나클 승 배당, 2026-12-25 경기부터', 1),
 ('vb_v2_pts', 'V2 (지금 추천): 포인트 — 과거 확률 높은 쪽, 전 경기', 'pts', '사용자 룰', '추정 기준점 · 1.85 가정, 2026-12-25 경기부터', 2),
 ('vb_v1', 'V1 (예전 추천): 오버롤 높은 역배 2점↑ · 오버롤 높은 정배 1.60~1.99 승', 'spread', '사용자 룰', '피나클 승 배당, 2026-12-25 경기부터. 조건에 맞는 경기만', 3)
on conflict (key) do update set label = excluded.label, market = excluded.market, note = excluded.note, sort = excluded.sort;

create or replace function public.vb_place_v2(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql as $$
declare ml record; w boolean := p_league like '%여자%'; d numeric[]; pl numeric; sh numeric; po numeric; n0 int; n1 int;
begin
  if (p_start at time zone 'Asia/Seoul')::date < date '2026-12-25' then return 0; end if;
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'vb';
  select home_odds h, away_odds a into ml from public.odds_snapshots
    where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and fetched_at < p_start and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  if ml.h is null then return 0; end if;
  if least(ml.h, ml.a) >= 1.30 then
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_v2', 'spread', 'home', 0, ml.h, jsonb_build_object('ml', jsonb_build_array(ml.h, ml.a), 'asof', p_asof));
  end if;
  d := public.vb_rule_dist2(w, ml.h, ml.a);
  pl := public.vb_pts_line(least(ml.h, ml.a));
  select coalesce(sum(s.home_pts + s.away_pts - m.mu), 0) / (count(*) + 60) into sh
    from public.vb_set_scores s join (select sets, sum(pts * n)::numeric / sum(n) mu from public.vb_total_hist where women = w group by sets) m on m.sets = s.home_sets + s.away_sets
    where s.league = p_league and s.game_date < (p_start at time zone 'Asia/Seoul')::date;
  select sum(d[q.sets - 2] * q.o) into po
    from (select sets, coalesce(sum(n) filter (where pts + sh > pl), 0)::numeric / sum(n) o from public.vb_total_hist where women = w group by sets) q;
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_v2_pts', 'pts', case when po >= 0.5 then 'over' else 'under' end, pl, 1.85,
    jsonb_build_object('ml', jsonb_build_array(ml.h, ml.a), 'p_over', round(po, 3), 'shift', round(sh, 2), 'asof', p_asof));
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'vb';
  return n1 - n0;
end $$;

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
    n := n + public.vb_place_v2(g.league, g.gid, g.st, g.home, g.away, now());
  end loop;
  return n;
end $$;

create or replace function public.vb_v1_copy() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.game_date >= date '2026-12-25' then
    insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
    values (new.sport, new.league, new.game_id, new.game_date, new.start_at, new.home, new.away, new.timing, 'vb_v1', new.market, new.side, new.line, new.odds, new.placed_at, new.ctx)
    on conflict (game_id, timing, strategy) do nothing;
  end if;
  return null;
end $$;
revoke all on function public.vb_v1_copy() from public, anon, authenticated;
create or replace trigger mock_bets_vb_v1 after insert on public.mock_bets for each row when (new.strategy = 'vbo_rule') execute function public.vb_v1_copy();

-- 과거 5시즌 경기별 세트 점수 + 배당 (2026-12-25 사용자 요청). KOVO stat/game-schedule 018~022를 bt_vb_odds(krMenGames·krWomenGames와 같은 경기·순서)와 붙임 — 1,245경기 세트 스코어 모두 일치
--  KOVO에 한 세트 점수가 빠진 경기 2개(2024 남·여 하나씩)는 sets 칸 수 ≠ 세트 합
create table if not exists public.vb_hist_games (game_id text primary key, league text, season int, game_date date, home text, away text, home_odds numeric, away_odds numeric, home_sets int, away_sets int, home_pts int, away_pts int, sets jsonb);
alter table public.vb_hist_games enable row level security;
