-- 축구 기준 배당 = Bet365 (2026-12-26 사용자 요청 — 피나클이 자주 막힘, 피나클은 예비). 출처 365Scores (함수 collect-soc365).
-- b365_soc_games = 경기마다 한 줄(지금 값), b365_soc_odds = 바뀐 때만 한 줄 = 흐름. 첫 줄이 시작 72시간 안이면 그 앞에 Bet365 오픈배당 한 줄(open0).
-- market: ml(p1 홈·p2 무·p3 원정) · total(1.5·2.5·3.5, p1 오버·p3 언더) · spread(홈 기준 .5만, ±0.5는 더블찬스 1X·X2와 승 배당으로 만든 줄 — 실제 배당). ±1.5·±2.5는 365Scores에 거의 없음.
create table if not exists public.b365_soc_games (
  id bigint primary key, game_id text not null unique, league text not null, start_at timestamptz not null, home text, away text,
  h numeric, d numeric, a numeric, lines jsonb not null default '{}'::jsonb, ml_at timestamptz, lines_at timestamptz, first_seen timestamptz not null default now(), last_seen timestamptz not null default now());
create table if not exists public.b365_soc_odds (
  id bigint generated always as identity primary key, matchup_id bigint not null, market text not null, line numeric, p1 numeric, p2 numeric, p3 numeric, open0 boolean not null default false, fetched_at timestamptz not null default now());
create index if not exists b365_soc_odds_mk on public.b365_soc_odds (matchup_id, market, line, fetched_at desc);
create index if not exists b365_soc_games_start on public.b365_soc_games (start_at);
alter table public.b365_soc_games enable row level security;
alter table public.b365_soc_odds enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where policyname = 'b365_soc_games read') then create policy "b365_soc_games read" on public.b365_soc_games for select using (true); end if;
  if not exists (select 1 from pg_policies where policyname = 'b365_soc_odds read') then create policy "b365_soc_odds read" on public.b365_soc_odds for select using (true); end if;
end $$;

-- 화면·모의베팅이 읽는 보기: Bet365 승무패가 있는 경기는 통째로 Bet365(matchup_id = −365 경기 id), 없으면 통째로 피나클
create or replace view public.soc_matchups with (security_invoker = true) as
  select -g.id as matchup_id, g.league, g.start_at, g.home, g.away, g.game_id, g.first_seen, g.last_seen, 'bet365'::text as src from public.b365_soc_games g where g.h is not null
  union all
  select p.matchup_id, p.league, p.start_at, p.home, p.away, p.game_id, p.first_seen, p.last_seen, 'pinnacle' from public.pin_matchups p
   where not exists (select 1 from public.b365_soc_games b where b.game_id = p.game_id and b.h is not null);
create or replace view public.soc_odds with (security_invoker = true) as
  select -o.id as id, o.matchup_id, o.market, o.line, o.p1, o.p2, o.p3, o.fetched_at, 'bet365'::text as src from public.b365_soc_odds o
  union all
  select p.id, p.matchup_id, p.market, p.line, p.p1, p.p2, p.p3, p.fetched_at, 'pinnacle' from public.pin_odds p;
-- 일정·베팅 모드 목록용 승무패 (odds_snapshots와 같은 칸)
create or replace view public.soc_snaps with (security_invoker = true) as
  select o.id, o.fetched_at, g.league, (g.start_at at time zone 'Asia/Seoul')::date as game_date, g.game_id, 'bet365'::text as source, o.p1 as home_odds, o.p2 as draw_odds, o.p3 as away_odds,
    g.home || ' - ' || g.away as match_name, g.start_at from public.b365_soc_odds o join public.b365_soc_games g on g.id = -o.matchup_id where o.market = 'ml';
grant select on public.soc_matchups, public.soc_odds, public.soc_snaps, public.b365_soc_games, public.b365_soc_odds to anon, authenticated;

-- 10분마다 부름: 함수 안에서 승무패는 20~35분에 한 번(리그 40개를 요청 5번으로), 나머지 시간엔 2.5 오버·더블찬스를 경기별로 조금씩. 막히면(403·429) 100분 쉼.
create or replace function public.run_collect_soc365() returns void language plpgsql security definer set search_path to 'public' as $f$
declare k text;
begin
  if exists (select 1 from public.odds_fetch_log where league = '축구 Bet365' and status = 'blocked' and fetched_at > now() - interval '100 minutes') then return; end if;
  select substring(prosrc from 'Bearer ([A-Za-z0-9._-]+)') into k from pg_proc where proname = 'run_collect_365' and pronamespace = 'public'::regnamespace;
  perform net.http_post(url := 'https://rgxjwfsmevfwmivsziyq.supabase.co/functions/v1/collect-soc365',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || k), body := '{}'::jsonb, timeout_milliseconds := 90000);
end $f$;
select cron.schedule('collect-soc365', '4-59/10 * * * *', 'select public.run_collect_soc365()');

-- 모의베팅(시작 5시간 전 fl_*)도 같은 기준 배당으로 (2026-12-26): 함수들이 읽는 피나클 표 → 보기 soc_matchups·soc_odds.
do $do$
declare f record; d text; z text;
begin
  for f in select oid, proname from pg_proc where pronamespace = 'public'::regnamespace and proname in ('fl_place_soccer','fl_place_soccer_fav','fl_place_soccer_o25','fl_place_soccer_sg','fl_place_soccer_fw','fl_place_soccer_zone','fl_plus_shape') loop
    d := replace(replace(pg_get_functiondef(f.oid), 'public.pin_matchups', 'public.soc_matchups'), 'public.pin_odds', 'public.soc_odds');
    if f.proname = 'fl_place_soccer_o25' then      -- 추천 구간: 오버 1.30~1.57, 4%p↑ ★★ · 2~4%p ★ (src/lib/flowSignal.ts o25Pick)
      d := replace(replace(d, 't1.p1 >= 1.65', 't1.p1 >= 1.575'), 'case when dt >= 0.04 and dt < 0.05 then 3 else 1 end', 'case when dt >= 0.04 then 2 else 1 end');
    end if;
    if f.proname = 'fl_place_soccer_zone' and position('odds_est' in d) = 0 then   -- Bet365엔 ±1.5·±2.5 핸디가 없어서 과거 적중률 식(PLUS_FIT)으로 배당 추정 0.96/p
      d := replace(d, 'po numeric;', 'po numeric; pf numeric;');
      z := 'po := case dog when ''home'' then s.p1 else s.p3 end;';
      d := replace(d, z, z || $x$
    if po is null and (l = 0.5 or t.p1 is not null) then
      pf := case l when 0.5 then 0.9951 when 1.5 then 1.4389 else 1.6138 end
        - case l when 0.5 then 0.9531 when 1.5 then 1.0047 else 1.0107 end * (1 / f) / (1 / m.p1 + 1 / m.p2 + 1 / m.p3)
        - case l when 0.5 then 0.0426 when 1.5 then 0.3465 else 0.2702 end * coalesce((1 / t.p1) / (1 / t.p1 + 1 / t.p3), 0.5);
      po := round(0.96 / pf, 2);
    end if;$x$);
      d := replace(d, 'round((1 / po) / (1 / s.p1 + 1 / s.p3), 4)', 'coalesce(round(pf, 4), round((1 / po) / (1 / s.p1 + 1 / s.p3), 4))');
      d := replace(d, 'jsonb_build_object(''fair'', coalesce(', 'jsonb_build_object(''odds_est'', pf is not null, ''fair'', coalesce(');
    end if;
    execute d;
  end loop;
end $do$;
update public.mock_strategies set label = replace(replace(label, '1.30~1.64', '1.30~1.57'), '4~5%p', '4~5%p'), note = coalesce(note, '') || ' · 2026-12-26부터 Bet365 배당, 오버 1.57까지 (그 전 피나클 1.64까지)' where key like 'fl_s_o25%' and label like '%1.30~1.64%';
