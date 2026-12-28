-- (2026-12-29부터 KBL도 같음 — supabase/kbl_b365.sql)
-- NBA 추천·흐름·모의베팅의 기준 배당 = Bet365 (2026-12-26 사용자 요청 — 피나클은 자주 막힌다). 그 밖 리그는 피나클 그대로.
-- main_lines(핸디·총점)·main_odds(승패): NBA 경기에 Bet365 핸디 기준점이 있으면 그 경기는 Bet365만(source 'bet365'), 없으면 피나클만 — 한 경기 안에서 안 섞는다.
-- main_odds의 b365 = true 줄은 Bet365 오픈배당(originalRate). 화면(src/lib/odds.ts)·flow-pick-mock·아래 DB 함수가 모두 이 뷰를 읽는다.
create or replace view public.main_lines with (security_invoker = on) as
  select o.id, o.fetched_at, o.league, o.game_date, o.game_id, o.market, o.line, o.home_odds, o.away_odds, o.open_line, o.open_home, o.open_away, o.books, o.source, o.max_stake, false as b365
    from public.odds_lines o
   where o.source = 'pinnacle' and not (o.league in ('NBA', 'KBL') and exists (select 1 from public.b365_lines b where b.game_id = o.game_id and b.market = 'spread'))
  union all
  select l.id, l.fetched_at, l.league, l.game_date, l.game_id, l.market, l.line, l.home_odds, l.away_odds, null::numeric, null::numeric, null::numeric, l.books, 'bet365'::text, null::numeric, false
    from public.b365_lines l
   where l.league in ('NBA', 'KBL') and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread')
  union all   -- Bet365 오픈 기준점 (첫 기록 1분 전, b365 = true)
  select -l.id, l.fetched_at - interval '1 minute', l.league, l.game_date, l.game_id, l.market, l.open_line, l.open_home, l.open_away, null::numeric, null::numeric, null::numeric, l.books, 'bet365'::text, null::numeric, true
    from (select distinct on (game_id, market) * from public.b365_lines where league in ('NBA', 'KBL') order by game_id, market, fetched_at, id) l
   where l.open_line is not null and l.open_home > 1 and l.open_away > 1 and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread');
create or replace view public.main_odds with (security_invoker = on) as
  select o.id, o.fetched_at, o.league, o.game_date, o.game_id, o.source, o.home_odds, o.away_odds, o.match_name, false as b365
    from public.odds_snapshots o
   where o.source = 'pinnacle' and not (o.league in ('NBA', 'KBL') and exists (select 1 from public.b365_lines b where b.game_id = o.game_id and b.market = 'spread'))
  union all
  select l.id, l.fetched_at, l.league, l.game_date, l.game_id, 'bet365'::text, l.home_odds, l.away_odds, l.match_name, false
    from public.b365_odds l
   where l.league in ('NBA', 'KBL') and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread')
  union all
  select -l.id, l.fetched_at - interval '1 minute', l.league, l.game_date, l.game_id, 'bet365'::text, l.open_home, l.open_away, l.match_name, true
    from (select distinct on (game_id) * from public.b365_odds where league in ('NBA', 'KBL') order by game_id, fetched_at, id) l
   where l.open_home > 1 and l.open_away > 1 and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread');
grant select on public.main_lines, public.main_odds to anon, authenticated, service_role;
do $$ declare n text; f text; begin
  foreach n in array array['nba_ver_row', 'nba_size_row', 'nba_steam_row', 'nba_dog_streak3', 'run_nba_v4_mock', 'bkc_rows', 'bsz_rows'] loop
    select pg_get_functiondef(p.oid) into strict f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = n;
    if position('odds_lines' in f) = 0 then continue; end if;
    f := replace(replace(f, 'odds_lines', 'main_lines'), 'odds_snapshots', 'main_odds');
    f := replace(replace(replace(f, ' and source = ''pinnacle''', ''), ' and l.source = ''pinnacle''', ''), ' and s.source = ''pinnacle''', '');
    if position('source = ''pinnacle''' in f) > 0 then raise exception '% 남은 출처 조건', n; end if;
    execute f;
  end loop;
end $$;
