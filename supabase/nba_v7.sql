-- NBA v7 (2026-12-29 사용자 요청 — 7점↑ 예외는 피로만 남김): v5에서 약팀 백투백·쏠림 예외를 뺀 것. 화면 src/lib/flowPick.ts nbaPick과 같은 계산.
-- nba_ver_row(ver 3)에 넘기는 피로 자료를 줄여서 끈다: 9점 미만은 빈 값(쏠림 꺼짐), 9점↑은 승률 경기 수(gp)를 뺌(약팀 꺼짐). 7점 미만은 v5 줄 그대로.
-- 시작 12시간 전(flow_pick 줄), 2026-12-29(KST) 경기부터. v5·v6(7↑ 예외 없음)는 비교용으로 계속.
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_v7', 'NBA v7 · 7↑ 예외는 피로만 (실제 추천)', 'spread', 'bet365', '7 이상: 역배 플핸, 역배 백투백 + 800km↑(9↑·정배 휴식·기준점 안 커짐)만 정배 마핸 · 그 밖 기준점은 v5', 642, true)
on conflict (key) do update set label = excluded.label, source = excluded.source, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = 'NBA v6 · 7↑ 무조건 역배 플핸 (비교용)' where key = 'nba_v6';
create or replace function public.run_nba_v7_mock() returns integer language plpgsql security definer set search_path to 'public' as $$
declare b public.mock_bets; r public.mock_bets; raw numeric; fat jsonb; n int := 0;
begin
  for b in select * from public.mock_bets x where x.league = 'NBA' and x.timing = 'pick' and x.strategy = 'flow_pick' and x.game_date >= date '2026-12-29'
      and not exists (select 1 from public.mock_bets y where y.game_id = x.game_id and y.timing = 'pick' and y.strategy = 'nba_v7')
  loop
    raw := null; r := null;
    select line into raw from public.main_lines where game_id = b.game_id and market = 'spread' and fetched_at <= b.placed_at order by fetched_at desc limit 1;
    if abs(raw) >= 7 then
      fat := case when abs(raw) < 9 then '{}'::jsonb else coalesce(public.nba_fat(b.game_id), '{}'::jsonb) #- '{h,gp}' #- '{a,gp}' end;
      r := public.nba_ver_row(b, 3, fat);
    else
      select * into r from public.mock_bets where game_id = b.game_id and timing = 'pick' and strategy = 'nba_v5';
      if r.game_id is null then continue; end if;            -- v5 저장 전 — 다음에 다시
    end if;
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
    values (r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, 'nba_v7', r.market, r.side, r.line, r.odds, r.placed_at, r.ctx, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at)
    on conflict (game_id, timing, strategy) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;
select cron.schedule('mock-nba-v7', '6-59/10 * * * *', 'select public.run_nba_v7_mock()');
select public.run_nba_v7_mock();
