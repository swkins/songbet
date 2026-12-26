-- Bet365(365Scores)를 피나클처럼 계속 받기 (2026-12-26 사용자 요청): 승패 b365_odds(NBA·KBL·V리그) + 핸디·총점 b365_lines(NBA·KBL·CBA), 바뀐 때만.
-- 추천·모의베팅은 안 읽음(NBA 오픈배당만 b365_odds에서). WKBL은 365Scores에 없음. 간격은 피나클과 같게: 시작 24시간 안 경기 있으면 20~40분, 없으면 60~120분, 차단 90~150분.
create table if not exists public.b365_lines (
  id bigint generated always as identity primary key, league text not null, game_id text not null, game_date date, market text not null,
  line numeric not null, home_odds numeric, away_odds numeric, open_line numeric, open_home numeric, open_away numeric, books int, source text, fetched_at timestamptz not null default now());
create index if not exists b365_lines_game on public.b365_lines (game_id, market, fetched_at);
alter table public.b365_lines enable row level security;
create policy "b365_lines read" on public.b365_lines for select using (true);
do $$ declare f text := pg_get_functiondef('public.run_collect_365(text)'::regprocedure); g text; begin
  if position('interval ''24 hours''' in f) > 0 then return; end if;
  g := regexp_replace(f, 'when nxt_game is not null and \(nxt_game at time zone.*?else 120 \+ floor\(random\(\) \* 81\)::int end;',
    'when nxt_game is not null and nxt_game <= now() + interval ''24 hours'' then 20 + floor(random() * 21)::int   -- 피나클과 같은 간격 (2026-12-26)' || E'\n                 else 60 + floor(random() * 61)::int end;');
  if g = f then raise exception '고칠 자리를 못 찾음'; end if;
  execute g;
end $$;
select cron.schedule('collect-365-kbl', '*/20 * * * *', 'select public.run_collect_365(''KBL'')');
