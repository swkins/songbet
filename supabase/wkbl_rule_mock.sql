-- WKBL 고정 룰 모의베팅 (2026-12-20 사용자 요청 — 분석 칸·베팅 모드 WKBL 추천과 같은 룰, src/lib/flowPick.ts wkblRule)
--  시작 4시간 전(흐름 추천 모의베팅과 같은 시점) 피나클 마지막 핸디 기준점으로 역배를 정해
--  역배 +2.5 이상 → 역배 플핸 (정수면 .5, 배당 = 피나클 그 줄), +2 이하 → 역배 승 (line 0, 피나클 승패 배당)
--  timing 'pick', strategy 'wkbl_rule' — 채점은 grade_flow_mock_bets (WKBL은 v_team_games 점수)

insert into public.mock_strategies (key, label, market, source, note, sort)
values ('wkbl_rule', 'WKBL 룰: 역배 +2.5↑ 플핸 · +2 이하 생역배', 'spread', '사용자 룰', '시작 4시간 전 피나클 기준점, 흐름 안 봄', 2)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

create or replace function public.wkbl_rule_place(p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare sp record; ml record; dog text; dl numeric; bl numeric; od numeric; ln numeric;
begin
  if exists (select 1 from mock_bets where game_id = p_gid and timing = 'pick' and strategy = 'wkbl_rule') then return 0; end if;
  select line, home_odds, away_odds into sp from odds_lines
    where game_id = p_gid and market = 'spread' and source = 'pinnacle' and fetched_at <= p_asof order by fetched_at desc limit 1;
  select home_odds, away_odds into ml from odds_snapshots
    where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  if sp is null and ml is null then return 0; end if;
  if sp is not null and sp.line <> 0 then dog := case when sp.line > 0 then 'home' else 'away' end; dl := abs(sp.line);
  elsif ml is not null then dog := case when ml.home_odds >= ml.away_odds then 'home' else 'away' end; dl := case when sp is null then null else 0 end;
  else return 0; end if;
  if dl is not null and dl >= 2.5 then
    bl := case when dl = trunc(dl) then dl + 0.5 else dl end;
    ln := case when dog = 'home' then bl else -bl end;
    od := case when dog = 'home' then sp.home_odds else sp.away_odds end;
  else
    if ml is null then return 0; end if;
    ln := 0; od := case when dog = 'home' then ml.home_odds else ml.away_odds end;
  end if;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values ('basketball', 'WKBL', p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'pick', 'wkbl_rule', 'spread', dog, ln, round(od, 2), p_asof,
    jsonb_build_object('dog_line', dl, 'pin_line', case when sp is null then null else sp.line end, 'kind', case when ln = 0 then 'win' else 'plus' end));
  return 1;
end $$;

create or replace function public.run_wkbl_rule_mock() returns int language plpgsql security definer set search_path = public as $$
declare g record; n int := 0;
begin
  for g in
    select distinct on (x->>'id') x->>'id' gid, (x->>'start')::timestamptz st, x->'home'->>'name' home, x->'away'->>'name' away
    from game_schedules s, jsonb_array_elements(s.games) x
    where s.league = 'WKBL' and coalesce(x->>'start', '') <> ''
      and (x->>'start')::timestamptz between now() and now() + interval '4 hours'
    order by x->>'id', s.game_date desc
  loop
    n := n + public.wkbl_rule_place(g.gid, g.st, g.home, g.away, now());
  end loop;
  return n;
end $$;

revoke all on function public.wkbl_rule_place(text, timestamptz, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.run_wkbl_rule_mock() from public, anon, authenticated;
select cron.schedule('mock-wkbl-rule', '*/10 * * * *', 'select public.run_wkbl_rule_mock()');

-- 소급 (한 번): 12/4~ 흐름 추천 모의베팅이 걸린 WKBL 경기, 시작 4시간 전 시점
select sum(public.wkbl_rule_place(b.game_id, b.start_at, b.home, b.away, b.start_at - interval '4 hours'))
from (select distinct on (game_id) game_id, start_at, home, away from mock_bets where league = 'WKBL' order by game_id) b;
-- 소급분 채점: 일정 줄이 지워진 경기라 v_team_games 날짜 순번(경기 번호 순 = 같은 날 0·1)으로 맞춤
with t as (
  select team_score hs, opp_score aws,
    'wkbl-' || to_char(game_date, 'YYYYMMDD') || '-' || (row_number() over (partition by game_date order by game_id) - 1) gid
  from v_team_games where league = 'WKBL' and is_home and team_score is not null)
update mock_bets b set result_home = t.hs, result_away = t.aws, graded_at = now(),
  push = (t.hs - t.aws) + b.line = 0,
  hit = case when (t.hs - t.aws) + b.line = 0 then null else ((t.hs - t.aws) + b.line > 0) = (b.side = 'home') end,
  profit = case when (t.hs - t.aws) + b.line = 0 then 0 when ((t.hs - t.aws) + b.line > 0) = (b.side = 'home') then round(b.odds - 1, 3) else -1 end
from t where b.strategy = 'wkbl_rule' and b.game_id = t.gid and b.graded_at is null;
