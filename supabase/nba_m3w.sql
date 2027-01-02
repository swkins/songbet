-- NBA 지금 추천 모의베팅 nba_m3w (2027-01-02 사용자 요청): nba_m3와 같고 플핸 +2.5 이하(원정은 +3.5까지)만 역배 일반승(line 0 · 그때 승 배당). 화면 src/lib/nbaModels.ts nbaDogWin와 같이 고칠 것
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_m3w', 'NBA 모델 3곳 추천 (지금): +2.5 이하(원정 +3.5까지)는 역배 승', 'spread', 'bet365', 'nba_m3와 같은 시점·같은 쪽, ctx.win = 일반승(line 0), ctx.hc_line = 원래 기준점', 636, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = 'NBA 모델 3곳 추천 (핸디만, 비교용)' where key = 'nba_m3';
create or replace function public.nba_m3w_copy() returns trigger language plpgsql security definer set search_path = public as $$
declare wn boolean := (new.side = 'home' and new.line > 0 and new.line <= 2.5) or (new.side = 'away' and new.line < 0 and new.line >= -3.5); od numeric := new.odds;   -- line은 홈 기준 (-2.5 = 원정 +2.5)
begin
  if wn then
    od := null;
    select case when new.side = 'home' then home_odds else away_odds end into od from main_odds where game_id = new.game_id and fetched_at <= new.placed_at and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
    if od is null then return new; end if;
  end if;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values (new.sport, new.league, new.game_id, new.game_date, new.start_at, new.home, new.away, 'pick', 'nba_m3w', 'spread', new.side, case when wn then 0 else new.line end, od, new.placed_at,
    new.ctx || jsonb_build_object('win', wn, 'hc_line', new.line))
  on conflict (game_id, timing, strategy) do nothing;
  return new;
end $$;
create or replace trigger mock_bets_nba_m3w after insert on public.mock_bets for each row when (new.strategy = 'nba_m3' and new.timing = 'pick') execute function public.nba_m3w_copy();
