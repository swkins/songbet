-- NBA 외부 모델 3곳 각각 모의베팅 — 내가 실제로 베팅한 시각 기준 (2027-01-02 사용자 요청: 어느 모델이 정교한지)
--  내가 NBA 경기에 처음 건 시각(bets.created_at) 직전의 모델 예측 · Bet365 기준점으로 ESPN · Basketlog · The Margin(×1.15)이 각자 기우는 쪽 핸디에 하나씩.
--  라이브 · 모의 · 경기 시작 뒤 베팅은 뺌. 같은 경기에 여러 번 걸어도 처음 한 번만. 예측 저장을 시작한 2027-01-02 저녁 베팅부터.
--  경기 연결(auto_game_id)은 베팅 뒤에 붙지만 시각은 베팅한 때로 되짚어 계산하므로 늦게 돌아도 값은 같다.
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_my_espn', 'ESPN BPI', 'spread', 'bet365', '내가 베팅한 시각의 예상 점수차가 Bet365 기준점보다 기우는 쪽 핸디', 630, true),
 ('nba_my_basketlog', 'Basketlog', 'spread', 'bet365', '내가 베팅한 시각의 예상 점수차가 Bet365 기준점보다 기우는 쪽 핸디', 631, true),
 ('nba_my_margin', 'The Margin', 'spread', 'bet365', '내가 베팅한 시각의 예상 점수차(×1.15, 화면과 같음)가 Bet365 기준점보다 기우는 쪽 핸디', 632, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;

create or replace function public.run_nba_my_models_mock() returns integer language plpgsql security definer set search_path to 'public' as $$
declare b record; l record; p record; sd text; ln numeric; nl numeric; n int := 0; k int;
begin
  for b in
    select distinct on (x.auto_game_id) x.id, x.pick, x.created_at, x.auto_game_id gid, s.game_date, s.g
    from public.bets x
    join lateral (select s.game_date, g from public.game_schedules s, jsonb_array_elements(s.games) g
      where s.league = 'NBA' and g->>'id' = x.auto_game_id order by s.game_date desc limit 1) s on true
    where x.league = 'NBA' and x.auto_game_id is not null and not coalesce(x.is_mock, false) and not coalesce(x.is_live, false)
      and x.created_at > greatest(now() - interval '6 days', timestamptz '2027-01-02 09:00+00') and x.created_at < (s.g->>'start')::timestamptz
    order by x.auto_game_id, x.created_at
  loop
    select line, home_odds, away_odds, source, fetched_at into l from public.main_lines
      where game_id = b.gid and market = 'spread' and line is not null and fetched_at <= b.created_at order by fetched_at desc limit 1;
    if l.line is null then continue; end if;
    for p in select distinct on (src) src, margin, fetched_at, round(margin * case src when 'margin' then 1.15 else 1 end, 2) m
      from public.nba_model_preds where game_id = b.gid and fetched_at <= b.created_at order by src, fetched_at desc, id desc
    loop
      if p.m + l.line = 0 then continue; end if;   -- 기준점과 똑같으면 고를 쪽이 없음
      sd := case when p.m + l.line > 0 then 'home' else 'away' end;
      ln := case when sd = 'home' then l.line else -l.line end; nl := case when ln = trunc(ln) then ln + 0.5 else ln end;
      insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
      values ('NBA', 'basketball', b.gid, b.game_date, (b.g->>'start')::timestamptz, b.g->'home'->>'name', b.g->'away'->>'name', 'pick', 'nba_my_' || p.src, 'spread', sd,
        case when sd = 'home' then nl else -nl end,
        coalesce(case when nl = ln then case when sd = 'home' then l.home_odds else l.away_odds end end, 1.91), b.created_at,
        jsonb_build_object('pred', p.m, 'pred_raw', p.margin, 'pred_at', p.fetched_at, 'raw', l.line, 'line_at', l.fetched_at, 'gap', p.m + l.line, 'odds_est', nl <> ln, 'src', l.source, 'bet_id', b.id, 'my_pick', b.pick))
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

-- 베팅하는 순간에만 기록 (2027-01-02 사용자 요청 — 10분마다 도는 작업 mock-nba-my-models는 active false로 꺼 둠).
--  베팅을 저장하면 대시보드가 바로 auto_grade_bets를 불러 경기(auto_game_id)를 붙이고, 그때 이 트리거가 돈다. 오류가 나도 베팅 저장·자동 판정은 그대로.
create or replace function public.nba_my_models_on_bet() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' and old.auto_game_id is not distinct from new.auto_game_id then return null; end if;
  begin perform public.run_nba_my_models_mock();
  exception when others then raise warning 'nba_my_models: %', sqlerrm; end;
  return null;
end $$;
revoke execute on function public.nba_my_models_on_bet() from public, anon, authenticated;
create or replace trigger bets_nba_my_models after insert or update of auto_game_id on public.bets
  for each row when (new.league = 'NBA' and new.auto_game_id is not null) execute function public.nba_my_models_on_bet();
