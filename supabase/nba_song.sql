-- NBA 송모델 (2027-01-02 사용자 요청: 모의베팅만, 화면 추천·분석 칸에는 안 씀) — KBL·WKBL 송모델 V2(supabase/kr_song.sql)와 같은 식·계수, 외국인 결장만 뺌
--  logit 배당 + 0.018×경기력 차 − 0.19×백투백 차 − 0.3×시즌 접전 운 차 − 0.02×3점슛 운 차. 지난 경기 기준점 = nba_line_hist 마감(없으면 main_lines 마지막)
--  시작 12시간 전 flow_pick 줄과 같은 시점의 Bet365 배당, 채점 grade_flow_mock_bets. 과거 검증 scripts/nba_song_backtest.py
create or replace view public.v_nba_form as
with a as (
  select distinct on (game_id) game_id::text gid, game_date, team home, opp away, team_score hs, opp_score ascore from v_team_games where league = 'NBA' and is_home and game_date >= '2026-10-01'
), s as (
  select e->>'id' gid, (((e->>'start')::timestamptz) at time zone 'Asia/Seoul')::date game_date, e->'home'->>'name' home, e->'away'->>'name' away, (e->'home'->>'score')::numeric hs, (e->'away'->>'score')::numeric ascore
  from game_schedules g, jsonb_array_elements(g.games) e where g.league = 'NBA' and e->>'status' like 'Final%' and e->'home'->>'score' ~ '^\d+$' and e->'away'->>'score' ~ '^\d+$'
), u as (select * from a union all select distinct on (gid) * from s where not exists (select 1 from a where a.gid = s.gid))
select u.*, coalesce(h.cl, (select m.line from main_lines m where h.cl is null and m.game_id = u.gid and m.market = 'spread' and m.line is not null order by m.fetched_at desc limit 1)) line
from u left join nba_line_hist h on h.game_id = u.gid where u.hs <> u.ascore;
revoke all on public.v_nba_form from anon, authenticated;

create or replace function public.nba_song_team(p_team text, p_day date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r record; n int := 0; sw numeric := 0; sv numeric := 0; lastd date; cw int := 0; cl int := 0; three numeric; av numeric; x numeric;
begin
  for r in select *, home = p_team h from v_nba_form where p_team in (home, away) and game_date < p_day order by game_date desc loop
    lastd := coalesce(lastd, r.game_date); x := case when r.h then r.hs - r.ascore else r.ascore - r.hs end;
    if abs(x) <= 5 then if x > 0 then cw := cw + 1; else cl := cl + 1; end if; end if;
    if r.line is not null and n < 4 then n := n + 1; sw := sw + 5 - n; sv := sv + (5 - n) * (x + case when r.h then r.line else -r.line end); end if;
  end loop;
  select sum(tpm)::numeric / nullif(sum(tpa), 0) into av from player_game_stats where league = 'NBA' and game_date >= '2026-10-01' and game_date < p_day;
  select avg(q.l) into three from (select 3 * sum((s.tpm - av * s.tpa) * case when s.team = p_team then 1 else -1 end) l from player_game_stats s
    where s.league = 'NBA' and s.game_id in (select game_id from player_game_stats where league = 'NBA' and team = p_team and game_date >= '2026-10-01' and game_date < p_day group by game_id order by max(game_date) desc limit 2) group by s.game_id) q;
  return jsonb_build_object('v', case when n >= 3 then round(sv / sw, 1) end, 'b2b', coalesce(p_day - lastd = 1, false), 'cw', cw, 'cl', cl, 'three', round(coalesce(three, 0), 1));
end $$;
revoke all on function public.nba_song_team(text, date) from public, anon, authenticated;

create or replace function public.nba_song_calc(p_gid text, p_home text, p_away text, p_start timestamptz, p_asof timestamptz) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare h jsonb; a jsonb; m record; l record; z numeric[]; p numeric; pm numeric; day date := (p_start at time zone 'Asia/Seoul')::date;
begin
  select home_odds ho, away_odds ao into m from main_odds where game_id = p_gid and home_odds > 1 and away_odds > 1 and fetched_at <= p_asof and fetched_at < p_start order by fetched_at desc limit 1;
  select line, home_odds ho, away_odds ao into l from main_lines where game_id = p_gid and market = 'spread' and line is not null and fetched_at <= p_asof and fetched_at < p_start order by fetched_at desc limit 1;
  if m.ho is null then return null; end if;
  h := nba_song_team(p_home, day); a := nba_song_team(p_away, day);
  if h->>'v' is null or a->>'v' is null then return null; end if;
  p := m.ao / (m.ho + m.ao);
  z := array[0.018 * ((h->>'v')::numeric - (a->>'v')::numeric), -0.19 * ((h->>'b2b')::boolean::int - (a->>'b2b')::boolean::int),
    -0.3 * (((h->>'cw')::numeric - (h->>'cl')::numeric) / ((h->>'cw')::numeric + (h->>'cl')::numeric + 4) - ((a->>'cw')::numeric - (a->>'cl')::numeric) / ((a->>'cw')::numeric + (a->>'cl')::numeric + 4)),
    -0.02 * ((h->>'three')::numeric - (a->>'three')::numeric)];
  pm := 1 / (1 + exp(-(ln(p / (1 - p)) + z[1] + z[2] + z[3] + z[4])));
  return jsonb_build_object('side', case when pm >= p then 'home' else 'away' end, 'lv', case when abs(pm - p) >= 0.06 then '강' when abs(pm - p) >= 0.02 then '중' else '미세' end, 'd', round(100 * abs(pm - p), 1),
    'p', round(p, 4), 'pm', round(pm, 4), 'z', jsonb_build_array(round(z[1], 4), round(z[2], 4), round(z[3], 4), round(z[4], 4)), 'h', h, 'a', a, 'ho', m.ho, 'ao', m.ao, 'line', l.line, 'lh', l.ho, 'la', l.ao);
end $$;
revoke all on function public.nba_song_calc(text, text, text, timestamptz, timestamptz) from public, anon, authenticated;
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_song', 'NBA 송모델 (모의베팅만) — 배당보다 높은 쪽 핸디', 'spread', 'bet365', '시작 12시간 전, 2027-01-03 경기부터 · ctx.lv 강/중/미세', 637, true),
 ('nba_song_ml', 'NBA 송모델 (모의베팅만) — 배당보다 높은 쪽 승', 'spread', 'bet365', '승 배당 1.30 이상만, 시작 12시간 전, 2027-01-03 경기부터', 638, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;
create or replace function public.run_nba_song_mock() returns int language plpgsql security definer set search_path = public as $$
declare b record; c jsonb; x jsonb; h boolean; l numeric; bl numeric; od numeric; n int := 0;
begin
  for b in select * from mock_bets q where q.league = 'NBA' and q.timing = 'pick' and q.strategy = 'flow_pick' and q.placed_at > greatest(timestamptz '2027-01-02 09:40+00', now() - interval '2 days')
      and not exists (select 1 from mock_bets y where y.game_id = q.game_id and y.timing = 'pick' and y.strategy in ('nba_song', 'nba_song_ml')) loop
    c := nba_song_calc(b.game_id, b.home, b.away, b.start_at, b.placed_at);
    if c is null then continue; end if;
    h := c->>'side' = 'home'; l := (c->>'line')::numeric; x := c - 'ho' - 'ao' - 'lh' - 'la';
    if l is not null and l <> 0 then
      bl := case when l = trunc(l) then l + 0.5 * sign(l) else l end;
      od := case when bl = l then (case when h then c->>'lh' else c->>'la' end)::numeric end;
      insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
      values (b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'nba_song', 'spread', c->>'side', bl, coalesce(od, 1.91), b.placed_at, x || jsonb_build_object('odds_est', od is null)) on conflict (game_id, timing, strategy) do nothing;
      n := n + 1;
    end if;
    od := (case when h then c->>'ho' else c->>'ao' end)::numeric;
    if od >= 1.30 then
      insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
      values (b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'nba_song_ml', 'spread', c->>'side', 0, od, b.placed_at, x) on conflict (game_id, timing, strategy) do nothing;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.run_nba_song_mock() from public, anon, authenticated;
select cron.schedule('mock-nba-song', '9-59/10 * * * *', 'select public.run_nba_song_mock()');
