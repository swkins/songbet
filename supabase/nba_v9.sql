-- NBA v9 = 지금 추천 (2027-01-02 사용자 요청): 패스 없이 모든 경기 한쪽, 별 3단계. 화면 src/lib/nbaNotes.ts nbaStarPick과 같은 계산.
-- 배지 점수는 v8과 같은 nba_badge_score. 점수 높은 팀, 같으면 기준점 구간에서 과거에 나았던 쪽. 구간을 고치면 둘 다 고칠 것.
-- 시점은 다른 NBA 버전과 같음(시작 12시간 전, flow_pick 줄), 2027-01-02(KST) 경기부터.
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_v9', 'NBA v9 · 배지 + 구간, 모든 경기 (실제 추천)', 'spread', 'bet365', '배지 점수 높은 팀, 같으면 구간에서 과거에 나았던 쪽 · ★★★ 배지·구간 둘 다 좋음, ★★ 하나만, ★ 배지 같고 위험 구간', 638, true)
on conflict (key) do update set label = excluded.label, source = excluded.source, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = 'NBA v8 · 배지 점수, 동점·7↑ 마핸 패스 (비교용)' where key = 'nba_v8';

create or replace function public.run_nba_v9_mock() returns integer language plpgsql security definer set search_path to 'public' as $$
declare b public.mock_bets; l record; sc jsonb; h int; a int; fh boolean; ab numeric; zfav boolean; zok boolean; zs text; sd text; ln numeric; nl numeric; od numeric; good boolean; n int := 0;
begin
  for b in select * from public.mock_bets x where x.league = 'NBA' and x.timing = 'pick' and x.strategy = 'flow_pick' and x.game_date >= date '2027-01-02'
      and not exists (select 1 from public.mock_bets y where y.game_id = x.game_id and y.timing = 'pick' and y.strategy = 'nba_v9')
  loop
    select line, home_odds, away_odds into l from public.main_lines where game_id = b.game_id and market = 'spread' and line is not null and fetched_at <= b.placed_at order by fetched_at desc limit 1;
    if l.line is null then continue; end if;
    sc := public.nba_badge_score(b.game_id, b.home, b.away, b.start_at, l.line);
    if sc is null then continue; end if;
    h := (sc->>'h')::int; a := (sc->>'a')::int; fh := l.line <= 0; ab := abs(l.line);
    zfav := not fh or ab <= 6.5;                                                   -- 홈정배 7↑만 플핸, 나머지는 정배 마핸
    zok := case when fh then ab <= 3.5 or ab > 9.5 else ab <= 6.5 end;             -- 위험 구간이 아님
    zs := case when zfav = fh then 'home' else 'away' end;
    sd := case when h > a then 'home' when a > h then 'away' else zs end; good := zok and sd = zs;
    ln := case when sd = 'home' then l.line else -l.line end;
    nl := case when ln = trunc(ln) then ln + 0.5 else ln end;
    od := coalesce(case when nl = ln then case when sd = 'home' then l.home_odds else l.away_odds end end, 1.91);
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
    values (b.league, b.sport, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'nba_v9', 'spread', sd, case when sd = 'home' then nl else -nl end, od, b.placed_at,
      sc || jsonb_build_object('raw', l.line, 'diff', abs(h - a), 'good', good, 'stars', 1 + (h <> a)::int + good::int, 'odds_est', nl <> ln, 'src', b.ctx->>'src'))
    on conflict (game_id, timing, strategy) do nothing;
    n := n + 1;
  end loop;
  return n;   -- 채점은 grade_flow_mock_bets
end $$;
select cron.schedule('mock-nba-v9', '8-59/10 * * * *', 'select public.run_nba_v9_mock()');
select public.run_nba_v9_mock();
