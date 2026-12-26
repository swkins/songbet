-- NBA v5 (2026-12-26 사용자 요청 — 박빙도 오버롤 말고 배당 흐름): 기준점 3.5 이하 = 오픈 대비 기준점 1점↑ 움직인 쪽 → 일반승 배당 떨어진 쪽 → 기준점 0.5점 쪽 → 안 움직였으면 원정, 그 팀 승. 그 밖 기준점은 v3 그대로.
-- 화면 src/lib/flowPick.ts nbaV5와 같은 계산. v1~v4와 같은 시점(시작 12시간 전, flow_pick 줄), 일반승 = spread line 0. 2026-12-27(KST) 경기부터, 소급 없음. v4(오버롤)는 비교용으로 계속.
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_v5', 'NBA v5 · 박빙 배당 흐름 쪽 승 (실제 추천)', 'spread', 'bet365', '3.5 이하: 오픈 대비 배당 떨어진 쪽 승 (안 움직였으면 원정) · 그 밖 기준점은 v3', 643, true)
on conflict (key) do update set label = excluded.label, source = excluded.source, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = 'NBA v4 · 박빙 오버롤 높은 팀 승 (비교용)' where key = 'nba_v4';
create or replace function public.run_nba_v5_mock() returns integer language plpgsql security definer set search_path to 'public' as $$
declare b public.mock_bets; r public.mock_bets; l0 record; l1 record; m1 record; m0 record; raw numeric; mv numeric; dp numeric; d numeric; dog boolean; n int := 0; v numeric;
begin
  for b in select * from public.mock_bets x where x.league = 'NBA' and x.timing = 'pick' and x.strategy = 'flow_pick' and x.game_date >= date '2026-12-27'
      and not exists (select 1 from public.mock_bets y where y.game_id = x.game_id and y.timing = 'pick' and y.strategy = 'nba_v5')
  loop
    select line into l1 from public.main_lines where game_id = b.game_id and market = 'spread' and fetched_at <= b.placed_at order by fetched_at desc limit 1;
    raw := coalesce(l1.line, (b.ctx->>'now')::numeric);
    if raw is null or abs(raw) > 3.5 then
      r := null; select * into r from public.mock_bets where game_id = b.game_id and timing = 'pick' and strategy = 'nba_v3';
      if r.game_id is null then continue; end if;
    else
      select line into l0 from public.main_lines where game_id = b.game_id and market = 'spread' and fetched_at <= b.placed_at order by fetched_at, id limit 1;
      select home_odds, away_odds into m1 from public.main_odds where game_id = b.game_id and fetched_at <= b.placed_at and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
      if m1.home_odds is null then continue; end if;
      select home_odds, away_odds into m0 from public.main_odds where game_id = b.game_id and fetched_at <= b.placed_at and home_odds > 1 and away_odds > 1 order by fetched_at, id limit 1;
      mv := coalesce(l0.line, raw) - raw;                    -- + = 홈 쪽으로 움직임
      dp := round(100 * ((1/m1.home_odds)/(1/m1.home_odds + 1/m1.away_odds) - (1/m0.home_odds)/(1/m0.home_odds + 1/m0.away_odds)), 1);
      d := case when abs(mv) >= 1 then mv when dp <> 0 then dp else mv end;
      r := b; r.market := 'spread'; r.line := 0;
      r.side := case when d > 0 then 'home' else 'away' end;
      r.odds := case when r.side = 'home' then m1.home_odds else m1.away_odds end;
      dog := case when raw <> 0 then (r.side = 'home') = (raw > 0) else (r.side = 'home') = (m1.home_odds > m1.away_odds) end;
      r.ctx := jsonb_build_object('zone', case when d <> 0 then 'close_flow' else 'close_away' end, 'raw', raw, 'open', l0.line, 'mv', mv, 'dp', dp, 'win', true, 'src', b.ctx->>'src',
        'df', case when dog then 'dog' else 'fav' end, 'stars', case when d <> 0 and dog then case when abs(mv) >= 1 or abs(dp) >= 2 then 3 else 2 end else 1 end);
      r.push := null; r.hit := null; r.profit := null;
      if b.result_home is not null then
        v := b.result_home - b.result_away;
        r.push := false; r.hit := (v > 0) = (r.side = 'home'); r.profit := case when r.hit then round(r.odds - 1, 3) else -1 end;
      end if;
    end if;
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
    values (r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, 'nba_v5', r.market, r.side, r.line, r.odds, r.placed_at, r.ctx, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at)
    on conflict (game_id, timing, strategy) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;
select cron.schedule('mock-nba-v5', '3-59/10 * * * *', 'select public.run_nba_v5_mock()');
select public.run_nba_v5_mock();
