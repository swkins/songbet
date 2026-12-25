-- CBA 다시 켬 + 룰 모의베팅 (2026-12-25 사용자 요청). 앱 추천 src/lib/cbaRule.ts와 같은 식 — 고치면 둘 다.
-- 움직임 = Bet365(365Scores) 처음 → 그 시점 홈 승률(마진 뺀 비례) +8%p 이상이면 원정 핸디, 그 밖 홈 핸디. 기준점 = 피나클 마지막(정수는 .5 올린 칸, 배당은 반 점 1.75%p로 추정).
-- 수집: update-schedule v11 일정·결과 · collect-365 Bet365 승패(15~30분) · collect-odds 피나클(20~40분). timing 'pick' = 시작 4시간 전, 채점 grade_flow_mock_bets.
insert into public.odds_jobs (league, job) values ('CBA', 'collect-odds-cba') on conflict (league) do update set job = excluded.job;
insert into public.collect_365_jobs (league, job) values ('CBA', 'collect-365-cba') on conflict (league) do update set job = excluded.job;
select cron.schedule('collect-odds-cba', '*/20 * * * *', 'select public.run_collect_odds(''CBA'')');
select cron.schedule('collect-365-cba', '*/20 * * * *', 'select public.run_collect_365(''CBA'')');

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('cba_rule', 'CBA 룰: 홈 승률 +8%p↑(과열) → 원정 핸디 · 그 밖 홈 핸디', 'spread', '사용자 룰', '시작 4시간 전, 움직임 = Bet365 처음 대비, 기준점 = 피나클. ctx.heat = 과열', 1)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

create or replace function public.cba_rule_place(p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare sp record; b record; d numeric; heat boolean; sd text; fav text; ab numeric; bk numeric; od numeric;
begin
  if exists (select 1 from mock_bets where game_id = p_gid and timing = 'pick' and strategy = 'cba_rule') then return 0; end if;
  select line, home_odds, away_odds into sp from odds_lines
    where game_id = p_gid and market = 'spread' and source = 'pinnacle' and fetched_at <= p_asof order by fetched_at desc limit 1;
  if not found then return 0; end if;
  select home_odds h, away_odds a, open_home oh, open_away oa into b from odds_snapshots
    where game_id = p_gid and source = '365-bet365' and fetched_at <= p_asof and home_odds > 1 and away_odds > 1 and open_home > 1 and open_away > 1 order by fetched_at desc limit 1;
  if not found then return 0; end if;
  d := (1 / b.h) / (1 / b.h + 1 / b.a) - (1 / b.oh) / (1 / b.oh + 1 / b.oa);
  heat := d >= 0.08;
  sd := case when heat then 'away' else 'home' end;
  fav := case when sp.line < 0 then 'home' when sp.line > 0 then 'away' when b.h <= b.a then 'home' else 'away' end;
  ab := abs(sp.line); bk := case when ab = trunc(ab) then ab + 0.5 else ab end;
  od := case when sd = 'home' then sp.home_odds else sp.away_odds end;
  od := 1 / (1 / od + (bk - ab) * 2 * case when sd = fav then -0.0175 else 0.0175 end);
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values ('basketball', 'CBA', p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'pick', 'cba_rule', 'spread', sd,
    case when fav = 'home' then -bk else bk end, round(od, 2), p_asof,
    jsonb_build_object('heat', heat, 'move', round(d * 100, 1), 'pin_line', sp.line, 'fav', fav, 'b365_open', jsonb_build_array(b.oh, b.oa), 'b365_now', jsonb_build_array(b.h, b.a), 'odds_est', bk <> ab));
  return 1;
end $$;

create or replace function public.run_cba_rule_mock() returns int language plpgsql security definer set search_path = public as $$
declare g record; n int := 0;
begin
  for g in
    select distinct on (x->>'id') x->>'id' gid, (x->>'start')::timestamptz st, x->'home'->>'name' home, x->'away'->>'name' away
    from game_schedules s, jsonb_array_elements(s.games) x
    where s.league = 'CBA' and coalesce(x->>'start', '') <> '' and (x->>'start')::timestamptz between now() and now() + interval '4 hours'
    order by x->>'id', s.game_date desc
  loop
    n := n + public.cba_rule_place(g.gid, g.st, g.home, g.away, now());
  end loop;
  return n;
end $$;
revoke all on function public.cba_rule_place(text, timestamptz, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.run_cba_rule_mock() from public, anon, authenticated;
select cron.schedule('mock-cba-rule', '*/10 * * * *', 'select public.run_cba_rule_mock()');
