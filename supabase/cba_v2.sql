-- CBA 추천 V2 모의베팅 (2027-01-02 사용자 승인) — 앱 src/lib/cbaRule.ts와 같은 식, 고치면 둘 다.
-- cba_rule(예전 룰) 줄이 들어오면 같은 시점(시작 4시간 전)·같은 배당으로 cba_v2도 넣는다. 소급 없음, 채점 grade_flow_mock_bets.
insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('cba_v3', 'CBA 추천 V3 (지금): V2 + 홈 +4.5 이하 플핸은 홈 승', 'spread', '사용자 룰', '시작 4시간 전. ctx.win = 일반승(line 0)', 0),
 ('cba_v2', 'CBA V2 (핸디만, 비교용): 과열 8~12%p·원정정배 하락 5%p↑ → 원정 · 그 밖 홈 (과열 12%p↑ & 홈 마핸 9↑는 원정)', 'spread', '사용자 룰', '시작 4시간 전, Bet365 처음 대비. ctx.zone = heat|hot|hot_big|drop|home', 0)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;
update public.mock_strategies set label = 'CBA 예전 룰(V1): 홈 승률 +8%p↑ → 원정 핸디 · 그 밖 홈 핸디' where key = 'cba_rule';

create or replace function public.cba_v2_copy() returns trigger language plpgsql security definer set search_path = public as $$
declare d numeric := (new.ctx->>'move')::numeric; l numeric := (new.ctx->>'pin_line')::numeric; oh numeric := (new.ctx->'b365_open'->>0)::numeric; oa numeric := (new.ctx->'b365_open'->>1)::numeric;
  z text; sd text; od numeric; sp record; bk numeric := abs(new.line); wn boolean;
begin
  z := case when d >= 12 then case when l <= -9 then 'hot_big' else 'hot' end when d >= 8 then 'heat' when oh > oa and d <= -5 then 'drop' else 'home' end;
  sd := case when z in ('hot_big', 'heat', 'drop') then 'away' else 'home' end;
  od := new.odds;
  if sd <> new.side then
    select home_odds h, away_odds a into sp from main_lines where game_id = new.game_id and market = 'spread' and fetched_at <= new.placed_at order by fetched_at desc limit 1;
    od := case when sd = 'home' then sp.h else sp.a end;
    od := round(1 / (1 / od + (bk - abs(l)) * 2 * case when sd = new.ctx->>'fav' then -0.0175 else 0.0175 end), 2);
  end if;
  if od is null then return new; end if;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values (new.sport, new.league, new.game_id, new.game_date, new.start_at, new.home, new.away, 'pick', 'cba_v2', 'spread', sd, new.line, od, new.placed_at, new.ctx || jsonb_build_object('zone', z))
  on conflict (game_id, timing, strategy) do nothing;
  -- V3 (지금 추천): 홈 추천이 +4.5 이하 플핸이면 홈 일반승 (line 0 · Bet365 승 배당), 그 밖은 V2 그대로
  wn := sd = 'home' and new.line > 0 and new.line <= 4.5;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values (new.sport, new.league, new.game_id, new.game_date, new.start_at, new.home, new.away, 'pick', 'cba_v3', 'spread', sd, case when wn then 0 else new.line end,
    case when wn then (new.ctx->'b365_now'->>0)::numeric else od end, new.placed_at, new.ctx || jsonb_build_object('zone', z, 'win', wn, 'hc_line', new.line))
  on conflict (game_id, timing, strategy) do nothing;
  return new;
end $$;
create or replace trigger mock_bets_cba_v2 after insert on public.mock_bets for each row when (new.strategy = 'cba_rule' and new.timing = 'pick') execute function public.cba_v2_copy();
