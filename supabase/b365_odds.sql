-- NBA Bet365 승패 오픈·지금 배당 (2026-12-26 사용자 요청 — 진짜 오픈배당). 365Scores가 originalRate로 오픈을 같이 줘서 늦게 받아도 안다.
-- 추천·모의베팅이 읽는 odds_snapshots와 안 섞이게 따로 둔다. 바뀐 때만 한 줄. 수집 collect-365(NBA), cron collect-365-nba(경기 당일 15~30분), 흐름의 출발점 src/lib/b365Open.ts.
create table if not exists public.b365_odds (
  id bigint generated always as identity primary key, league text not null, game_id text not null, game_date date,
  open_home numeric, open_away numeric, home_odds numeric not null, away_odds numeric not null, match_name text, fetched_at timestamptz not null default now());
create index if not exists b365_odds_game on public.b365_odds (game_id, fetched_at);
alter table public.b365_odds enable row level security;
create policy "b365_odds read" on public.b365_odds for select using (true);
insert into public.collect_365_jobs (league, job) values ('NBA', 'collect-365-nba') on conflict (league) do nothing;
select cron.schedule('collect-365-nba', '*/20 * * * *', 'select public.run_collect_365(''NBA'')');
-- 피나클 차단 뒤 쉬는 시간(60~90분)이 365 수집 성공 기록에 가려지던 것 고침: run_collect_odds는 365 기록을 빼고 마지막 결과를 본다
do $$ declare f text := pg_get_functiondef('public.run_collect_odds(text)'::regprocedure); begin
  if position('is distinct from ''365''' in f) = 0 then
    execute replace(f, 'where league = p_league order by fetched_at desc limit 1) l where l.status', 'where league = p_league and note->>''src'' is distinct from ''365'' order by fetched_at desc limit 1) l where l.status');
  end if; end $$;
