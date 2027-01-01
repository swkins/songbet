-- NBA v10 = 지금 추천 (2027-01-02 사용자 요청): v9에서 '홈 연전' -1만 뺌. 화면 src/lib/nbaNotes.ts nbaStarPick과 같은 계산.
-- nba_badge_score는 v8·v9(비교용)가 같이 써서 그대로 두고 여기서 되돌린다. 그 밖은 supabase/nba_v9.sql과 같음.
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_v10', 'NBA v10 · 배지 + 구간, 모든 경기 (실제 추천)', 'spread', 'bet365', 'v9에서 홈 연전 감점만 뺌 · 배지 점수 높은 팀, 같으면 구간에서 과거에 나았던 쪽 · ★★★ 배지 2점 차 이상, ★★ 1점 차, ★ 동점', 637, true)
on conflict (key) do update set label = excluded.label, source = excluded.source, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = 'NBA v9 · v10 + 홈 연전 감점 (비교용)' where key = 'nba_v9';

create or replace function public.run_nba_v10_mock() returns integer language plpgsql security definer set search_path to 'public' as $$
declare b public.mock_bets; l record; sc jsonb; h int; a int; fh boolean; ab numeric; zfav boolean; zok boolean; zs text; sd text; ln numeric; nl numeric; od numeric; good boolean; n int := 0;
begin
  for b in select * from public.mock_bets x where x.league = 'NBA' and x.timing = 'pick' and x.strategy = 'flow_pick' and x.game_date >= date '2027-01-02'
      and not exists (select 1 from public.mock_bets y where y.game_id = x.game_id and y.timing = 'pick' and y.strategy = 'nba_v10')
  loop
    select line, home_odds, away_odds into l from public.main_lines where game_id = b.game_id and market = 'spread' and line is not null and fetched_at <= b.placed_at order by fetched_at desc limit 1;
    if l.line is null then continue; end if;
    sc := public.nba_badge_score(b.game_id, b.home, b.away, b.start_at, l.line);
    if sc is null then continue; end if;
    if sc->'h_badges' ? '홈 연전' then   -- v10: 홈 연전은 안 셈
      sc := sc || jsonb_build_object('h', (sc->>'h')::int + 1, 'h_badges', (sc->'h_badges') - '홈 연전');
    end if;
    h := (sc->>'h')::int; a := (sc->>'a')::int; fh := l.line <= 0; ab := abs(l.line);
    zfav := not fh or ab <= 6.5;                                                   -- 홈정배 7↑만 플핸, 나머지는 정배 마핸
    zok := case when fh then ab <= 3.5 or ab > 9.5 else ab <= 6.5 end;             -- 위험 구간이 아님 (별에는 안 쓰고 ctx.good으로 남김)
    zs := case when zfav = fh then 'home' else 'away' end;
    sd := case when h > a then 'home' when a > h then 'away' else zs end; good := zok and sd = zs;
    ln := case when sd = 'home' then l.line else -l.line end;
    nl := case when ln = trunc(ln) then ln + 0.5 else ln end;
    od := coalesce(case when nl = ln then case when sd = 'home' then l.home_odds else l.away_odds end end, 1.91);
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
    values (b.league, b.sport, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'nba_v10', 'spread', sd, case when sd = 'home' then nl else -nl end, od, b.placed_at,
      sc || jsonb_build_object('raw', l.line, 'diff', abs(h - a), 'good', good, 'stars', least(3, 1 + abs(h - a)), 'odds_est', nl <> ln, 'src', b.ctx->>'src'))
    on conflict (game_id, timing, strategy) do nothing;
    n := n + 1;
  end loop;
  return n;   -- 채점은 grade_flow_mock_bets
end $$;
select cron.schedule('mock-nba-v10', '9-59/10 * * * *', 'select public.run_nba_v10_mock()');
select public.run_nba_v10_mock();
