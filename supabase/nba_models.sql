-- NBA 외부 모델 예측 3곳 (2027-01-02 사용자 요청 — ESPN BPI · Basketlog · The Margin을 매일 저장하고 NBA 분석 칸에 참고용으로, 추천 아님)
--  ESPN       : sports.core.api.espn.com …/predictor (경기마다 하나, 원정팀 값 gameProjection·teamPredPtDiff)
--  Basketlog  : basketlog-app.com/api/v1/predictions?date=YYYYMMDD (CC BY 4.0 — 화면에 링크, id = ESPN id)
--  The Margin : data.margin.mcconnelldigital.com/nba-site__games.json (출처 표시하면 자유 — themarginsports.com/data)
-- 3시간마다(한국 0·3·6·…·21시) 7분 요청 → 9분 저장 — 차단 걱정에 매시간에서 줄임(사용자 요청). 시작 36시간 안 경기만, 시작 뒤 값은 저장 안 함, 바뀐 때만 한 줄(첫 줄 = 처음, 마지막 줄 = 지금).
create table if not exists public.nba_model_preds (
  id bigint generated always as identity primary key, game_id text not null, src text not null check (src in ('espn','basketlog','margin')),
  tip timestamptz not null, margin numeric not null /* 홈 기준 예상 점수차 */, p_home numeric, slot text, fetched_at timestamptz not null default now());
create index if not exists nba_model_preds_game on public.nba_model_preds (game_id, src, fetched_at);
alter table public.nba_model_preds enable row level security;
do $$ begin if not exists (select 1 from pg_policies where tablename = 'nba_model_preds') then
  create policy "nba_model_preds read" on public.nba_model_preds for select using (true); end if; end $$;
create table if not exists public.nba_model_req (req_id bigint primary key, src text not null, game_id text, sent_at timestamptz not null default now(), done text);
alter table public.nba_model_req enable row level security;

create or replace function public.nba_model_games() returns table (game_id text, tip timestamptz, h text, a text) language sql stable set search_path = public as $$
  select distinct on (g->>'id') g->>'id', (g->>'start')::timestamptz,
    case g->'home'->>'abbr' when 'SA' then 'SAS' when 'WSH' then 'WAS' when 'GS' then 'GSW' when 'NO' then 'NOP' when 'NY' then 'NYK' when 'UTAH' then 'UTA' else g->'home'->>'abbr' end,
    case g->'away'->>'abbr' when 'SA' then 'SAS' when 'WSH' then 'WAS' when 'GS' then 'GSW' when 'NO' then 'NOP' when 'NY' then 'NYK' when 'UTAH' then 'UTA' else g->'away'->>'abbr' end
  from game_schedules s, jsonb_array_elements(s.games) g
  where s.league = 'NBA' and (g->>'start')::timestamptz > now() and (g->>'start')::timestamptz < now() + interval '36 hours'
  order by g->>'id', s.game_date desc $$;

create or replace function public.nba_model_request() returns int language plpgsql security definer set search_path = public, net as $$
declare r record; n int := 0; begin
  if not exists (select 1 from nba_model_games()) then return 0; end if;
  insert into nba_model_req (req_id, src) values (net.http_get('https://data.margin.mcconnelldigital.com/nba-site__games.json', timeout_milliseconds := 20000), 'margin');
  for r in select distinct to_char(tip at time zone 'America/New_York', 'YYYYMMDD') d from nba_model_games() loop
    insert into nba_model_req (req_id, src) values (net.http_get('https://basketlog-app.com/api/v1/predictions?date=' || r.d, timeout_milliseconds := 20000), 'basketlog');
  end loop;
  for r in select game_id from nba_model_games() loop n := n + 1;
    insert into nba_model_req (req_id, src, game_id) values (net.http_get('https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/' || r.game_id || '/competitions/' || r.game_id || '/predictor', timeout_milliseconds := 20000), 'espn', r.game_id);
  end loop;
  return n; end $$;

create or replace function public.nba_model_store() returns int language plpgsql security definer set search_path = public, net as $$
declare q record; j jsonb; n int := 0; k int; begin
  for q in select m.req_id, m.src, m.game_id, r.status_code, r.content from nba_model_req m join net._http_response r on r.id = m.req_id where m.done is null and m.sent_at > now() - interval '2 hours' loop
    begin
      if q.status_code is distinct from 200 then update nba_model_req set done = coalesce(q.status_code::text, 'timeout') where req_id = q.req_id; continue; end if;
      j := q.content::jsonb;
      insert into nba_model_preds (game_id, src, tip, margin, p_home, slot)
      select x.game_id, q.src, x.tip, round(x.m, 1), round(x.p, 3), x.slot from (
        select g.game_id, g.tip, -(s.v->>'teamPredPtDiff')::numeric m, 1 - (s.v->>'gameProjection')::numeric / 100 p, null::text slot
          from nba_model_games() g, lateral (select jsonb_object_agg(e->>'name', e->'value') v from jsonb_array_elements(case when q.src = 'espn' then j->'awayTeam'->'statistics' end) e) s where q.src = 'espn' and g.game_id = q.game_id
        union all
        select g.game_id, g.tip, (e->'projected_score'->>'home')::numeric - (e->'projected_score'->>'away')::numeric, (e->>'home_win_probability')::numeric, null
          from nba_model_games() g join jsonb_array_elements(case when q.src = 'basketlog' then j->'games' end) e on e->>'id' = g.game_id
        union all
        select g.game_id, g.tip, (e->>'margin_mean')::numeric, (e->>'p_home')::numeric, e->>'slot'
          from nba_model_games() g join jsonb_array_elements(case when q.src = 'margin' then j->'games' end) e on e->>'home' = g.h and e->>'away' = g.a and abs(extract(epoch from (e->>'tip_utc')::timestamptz - g.tip)) < 21600
      ) x left join lateral (select p.margin, p.p_home from nba_model_preds p where p.game_id = x.game_id and p.src = q.src order by p.fetched_at desc limit 1) l on true
      where x.m is not null and (l.margin is null or l.margin <> round(x.m, 1) or l.p_home is distinct from round(x.p, 3));
      get diagnostics k = row_count; n := n + k;
      update nba_model_req set done = 'ok ' || k where req_id = q.req_id;
    exception when others then update nba_model_req set done = left('err ' || sqlerrm, 200) where req_id = q.req_id; end;
  end loop;
  return n; end $$;

-- 핸디 성적: 시작 12시간 전(사용자가 거는 시각)까지의 예측 vs 같은 시각 기준점. The Margin은 점수차를 작게 봐서 ×1.15 (이번 시즌 기준점의 87%)
create or replace view public.v_nba_model_ats with (security_invoker = true) as
select p.src, p.game_id, p.tip, p.m, -l.line mkt, t.team_score - t.opp_score act,
  case when p.m = -l.line then null when p.m > -l.line then 'home' else 'away' end side, abs(p.m + l.line) gap,
  case when p.m = -l.line or t.team_score - t.opp_score = -l.line then null else (p.m > -l.line) = (t.team_score - t.opp_score > -l.line) end hit
from (select distinct on (game_id, src) src, game_id, tip, margin * case src when 'margin' then 1.15 else 1 end m from nba_model_preds where fetched_at <= tip - interval '12 hours' order by game_id, src, fetched_at desc) p
join v_team_games t on t.league = 'NBA' and t.is_home and t.game_id = p.game_id
join lateral (select line from main_lines x where x.league = 'NBA' and x.market = 'spread' and x.game_id = p.game_id and x.fetched_at <= p.tip - interval '12 hours' order by x.fetched_at desc limit 1) l on true;
create or replace view public.v_nba_model_record with (security_invoker = true) as
select src, count(hit) n, count(*) filter (where hit) w, count(hit) filter (where gap >= 3) n3, count(*) filter (where hit and gap >= 3) w3,
  count(hit) filter (where sign(m - mkt) = -sign(mkt)) dog_n from v_nba_model_ats group by src;
grant select on public.nba_model_preds, public.v_nba_model_ats, public.v_nba_model_record to anon, authenticated;
revoke execute on function public.nba_model_request(), public.nba_model_store() from public, anon, authenticated;

select cron.schedule('nba-model-request', '7 */3 * * *', 'select public.nba_model_request()');
select cron.schedule('nba-model-store', '9 */3 * * *', 'select public.nba_model_store()');

-- 합친 추천(화면 src/lib/nbaModels.ts nbaModelPick과 같은 계산) 모의베팅 nba_m3 — 다른 NBA 방법과 같은 시점(flow_pick, 시작 12시간 전)의 예측·기준점, 소급 없음 (2027-01-02 사용자 요청)
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_m3', 'NBA 모델 3곳 합친 추천 (실제 추천)', 'spread', 'bet365', 'ESPN·Basketlog·The Margin(×1.15) 평균이 기준점보다 기우는 쪽, 3곳 모두 같은 쪽 ★★ · 평균 4점↑ ★★★', 637, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = 'NBA v11 · 배지 점수 + 작은 배지 (비교용)' where key = 'nba_v11';
create or replace function public.run_nba_m3_mock() returns integer language plpgsql security definer set search_path to 'public' as $$
declare b public.mock_bets; l record; v record; sd text; ln numeric; nl numeric; n int := 0;
begin
  for b in select * from public.mock_bets q where q.league = 'NBA' and q.timing = 'pick' and q.strategy = 'flow_pick' and q.start_at > timestamptz '2027-01-02 12:00+00'
      and not exists (select 1 from public.mock_bets y where y.game_id = q.game_id and y.timing = 'pick' and y.strategy = 'nba_m3')
  loop
    select line, home_odds, away_odds into l from public.main_lines where game_id = b.game_id and market = 'spread' and line is not null and fetched_at <= b.placed_at order by fetched_at desc limit 1;
    if l.line is null then continue; end if;
    select count(*) c, avg(gap) g, count(*) filter (where gap > 0) h, count(*) filter (where gap < 0) a, jsonb_object_agg(src, gap) j into v from (
      select distinct on (src) src, round(margin * case src when 'margin' then 1.15 else 1 end + l.line, 2) gap from public.nba_model_preds where game_id = b.game_id and fetched_at <= b.placed_at order by src, fetched_at desc, id desc) x;
    if v.c < 2 then continue; end if;
    sd := case when v.g >= 0 then 'home' else 'away' end;
    ln := case when sd = 'home' then l.line else -l.line end; nl := case when ln = trunc(ln) then ln + 0.5 else ln end;
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
    values (b.league, b.sport, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'nba_m3', 'spread', sd, case when sd = 'home' then nl else -nl end,
      coalesce(case when nl = ln then case when sd = 'home' then l.home_odds else l.away_odds end end, 1.91), b.placed_at,
      jsonb_build_object('raw', l.line, 'gaps', v.j, 'avg', round(v.g, 2), 'stars', case when v.c = 3 and 3 in (v.h, v.a) then case when abs(v.g) >= 4 then 3 else 2 end else 1 end, 'odds_est', nl <> ln, 'src', b.ctx->>'src'))
    on conflict (game_id, timing, strategy) do nothing;
    n := n + 1;
  end loop;
  return n;   -- 채점은 grade_flow_mock_bets
end $$;
revoke execute on function public.run_nba_m3_mock() from public, anon, authenticated;
select cron.schedule('mock-nba-m3', '9-59/10 * * * *', 'select public.run_nba_m3_mock()');
