-- NBA 외부 모델 3곳 각각 모의베팅 — 매일 밤 10시(KST) 한 번 (2027-01-02 사용자 요청: 어느 모델이 정교한지, 사용자가 그쯤 베팅함)
--  밤 10시 직전의 모델 예측 · Bet365 기준점으로, 그 뒤 24시간 안에 시작하는 NBA 경기 전부에 ESPN · Basketlog · The Margin(×1.15)이 각자 기우는 쪽 핸디에 하나씩.
--  기준점이 아직 없는 경기는 빠짐. 10시 뒤에 손으로 다시 돌려도 10시 값으로 계산(같은 경기는 안 겹침) — 10시 전에 돌리면 그때 값으로 굳으니 돌리지 말 것.
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_my_espn', 'ESPN BPI', 'spread', 'bet365', '밤 10시의 예상 점수차가 그때 Bet365 기준점보다 기우는 쪽 핸디', 630, true),
 ('nba_my_basketlog', 'Basketlog', 'spread', 'bet365', '밤 10시의 예상 점수차가 그때 Bet365 기준점보다 기우는 쪽 핸디', 631, true),
 ('nba_my_margin', 'The Margin', 'spread', 'bet365', '밤 10시의 예상 점수차(×1.15, 화면과 같음)가 그때 Bet365 기준점보다 기우는 쪽 핸디', 632, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;

create or replace function public.run_nba_my_models_mock() returns integer language plpgsql security definer set search_path to 'public' as $$
declare ten timestamptz := ((now() at time zone 'Asia/Seoul')::date + time '22:00') at time zone 'Asia/Seoul'; at_ timestamptz := least(now(), ten);
  b record; l record; p record; sd text; ln numeric; nl numeric; n int := 0; k int;
begin
  for b in
    select distinct on (g->>'id') g->>'id' gid, s.game_date, (g->>'start')::timestamptz st, g->'home'->>'name' h, g->'away'->>'name' a
    from public.game_schedules s, jsonb_array_elements(s.games) g
    where s.league = 'NBA' and s.game_date >= (now() at time zone 'Asia/Seoul')::date and (g->>'start')::timestamptz > at_ and (g->>'start')::timestamptz <= at_ + interval '24 hours'
    order by g->>'id', s.game_date desc
  loop
    select line, home_odds, away_odds, source, fetched_at into l from public.main_lines
      where game_id = b.gid and market = 'spread' and line is not null and fetched_at <= at_ order by fetched_at desc limit 1;
    if l.line is null then continue; end if;
    for p in select distinct on (src) src, margin, fetched_at, round(margin * case src when 'margin' then 1.15 else 1 end, 2) m
      from public.nba_model_preds where game_id = b.gid and fetched_at <= at_ order by src, fetched_at desc, id desc
    loop
      if p.m + l.line = 0 then continue; end if;   -- 기준점과 똑같으면 고를 쪽이 없음
      sd := case when p.m + l.line > 0 then 'home' else 'away' end;
      ln := case when sd = 'home' then l.line else -l.line end; nl := case when ln = trunc(ln) then ln + 0.5 else ln end;
      insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
      values ('NBA', 'basketball', b.gid, b.game_date, b.st, b.h, b.a, 'pick', 'nba_my_' || p.src, 'spread', sd,
        case when sd = 'home' then nl else -nl end,
        coalesce(case when nl = ln then case when sd = 'home' then l.home_odds else l.away_odds end end, 1.91), at_,
        jsonb_build_object('pred', p.m, 'pred_raw', p.margin, 'pred_at', p.fetched_at, 'raw', l.line, 'line_at', l.fetched_at, 'gap', p.m + l.line, 'odds_est', nl <> ln, 'src', l.source))
      on conflict (game_id, timing, strategy) do nothing;
      get diagnostics k = row_count; n := n + k;
    end loop;
  end loop;
  return n;   -- 채점은 grade_flow_mock_bets (timing 'pick')
end $$;
revoke execute on function public.run_nba_my_models_mock() from public, anon, authenticated;
-- 정교함: 예상 점수차가 실제와 평균 몇 점 빗나갔나(mae) · 같은 경기에서 Bet365 기준점은 몇 점(mae_mkt) · bias = 홈을 얼마나 높게(+) 봤나
create or replace view public.v_nba_my_models with (security_invoker = true) as
select strategy, count(*) n, count(*) filter (where hit) w, round(sum(profit), 2) profit,
  round(avg(abs((ctx->>'pred')::numeric - (result_home - result_away))), 1) mae,
  round(avg(abs(-(ctx->>'raw')::numeric - (result_home - result_away))), 1) mae_mkt,
  round(avg((ctx->>'pred')::numeric - (result_home - result_away)), 1) bias
from public.mock_bets where strategy in ('nba_my_espn', 'nba_my_basketlog', 'nba_my_margin') and graded_at is not null group by strategy;
grant select on public.v_nba_my_models to anon, authenticated;

-- 22:00 KST = 13:00 UTC. 잠깐 쓰던 베팅 순간 트리거 bets_nba_my_models(함수 nba_my_models_on_bet)는 DB에서 꺼 둠(disable)
select cron.schedule('mock-nba-my-models', '0 13 * * *', 'select public.run_nba_my_models_mock()');
