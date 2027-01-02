-- V리그 '경기력' 추천 자료 (2027-01-02 사용자 요청) — 계산은 src/lib/vbForm.ts, 근거 scripts/vleague_form_backtest.py
-- v_vb_form: 이번 시즌 끝난 경기마다 세트별 점수 + 시작 전 마지막 승 배당 (피나클 → 없으면 Bet365 → 12/24까지는 vb_b365_flow)
create or replace view public.v_vb_form as
select s.game_id, s.league, s.game_date, s.home, s.away, s.home_sets, s.away_sets, s.sets, o.h home_odds, o.a away_odds, o.src
from public.vb_set_scores s
left join lateral (
  select (x->>'start')::timestamptz st from public.game_schedules g, jsonb_array_elements(g.games) x
  where g.sport = 'volleyball' and g.league = s.league and g.game_date = s.game_date and x->>'id' = s.game_id limit 1) t on true
left join lateral (
  select * from (
    (select 1 k, home_odds h, away_odds a, 'pinnacle' src from public.odds_snapshots where game_id = s.game_id and source = 'pinnacle' and home_odds > 1 and away_odds > 1 and fetched_at < coalesce(t.st, 'infinity') order by fetched_at desc limit 1)
    union all
    (select 2, home_odds, away_odds, 'bet365' from public.b365_odds where game_id = s.game_id and home_odds > 1 and away_odds > 1 and fetched_at < coalesce(t.st, 'infinity') order by fetched_at desc limit 1)
    union all
    (select 3, ch, ca, 'bet365' from public.vb_b365_flow where league = s.league and (start_at at time zone 'Asia/Seoul')::date = s.game_date and hs = s.home_sets and as_ = s.away_sets limit 1)
  ) y order by k limit 1) o on true
where s.home_sets is not null and s.game_date >= make_date(extract(year from now() - interval '8 months')::int, 9, 1);
grant select on public.v_vb_form to anon, authenticated;

-- 배당을 못 받은 채 끝난 경기 채우기: 365Scores가 지난 경기의 Bet365 마감 배당을 준다 → b365_odds (하루 한 번, 최근 4일). 2027-01-01 두 경기가 피나클 차단·Bet365 누락으로 비어 있었다
create table if not exists public.vb_fill_req (req_id bigint primary key, at timestamptz default now());
alter table public.vb_fill_req enable row level security;
create or replace function public.vb_fill_request() returns void language sql security definer set search_path = public, net as $$
  insert into public.vb_fill_req (req_id)
  select net.http_get('https://webws.365scores.com/web/games/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&competitions=8343,8344&showOdds=true&startDate='
    || to_char(now() - interval '4 days', 'DD/MM/YYYY') || '&endDate=' || to_char(now(), 'DD/MM/YYYY'),
    headers := '{"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124","Accept":"application/json"}'::jsonb) on conflict do nothing;
$$;
create or replace function public.vb_fill_parse() returns int language plpgsql security definer set search_path = public, net as $$
declare n int;
begin
  with j as (select r.content::jsonb c from public.vb_fill_req q join net._http_response r on r.id = q.req_id where r.status_code = 200 and q.at > now() - interval '3 hours' order by q.at desc limit 1),
  g as (select case x->>'competitionId' when '8343' then 'V리그 여자' else 'V리그 남자' end league, (x->>'startTime')::timestamptz st,
      (x->'homeCompetitor'->>'score')::numeric::int hs, (x->'awayCompetitor'->>'score')::numeric::int as_, x->'homeCompetitor'->>'name' || ' vs ' || (x->'awayCompetitor'->>'name') nm,
      (x->'odds'->'options'->0->'rate'->>'decimal')::numeric h, (x->'odds'->'options'->1->'rate'->>'decimal')::numeric a,
      (x->'odds'->'options'->0->'originalRate'->>'decimal')::numeric oh, (x->'odds'->'options'->1->'originalRate'->>'decimal')::numeric oa
    from j, jsonb_array_elements(j.c->'games') x),
  f as (select g.*, v.game_id, v.game_date from public.v_vb_form v join g on g.league = v.league and (g.st at time zone 'Asia/Seoul')::date = v.game_date and g.hs = v.home_sets and g.as_ = v.away_sets
    where v.home_odds is null and g.h > 1 and g.a > 1
      and (select count(*) from g g2 where g2.league = g.league and (g2.st at time zone 'Asia/Seoul')::date = v.game_date and g2.hs = g.hs and g2.as_ = g.as_) = 1)
  insert into public.b365_odds (league, game_id, game_date, open_home, open_away, home_odds, away_odds, match_name, fetched_at)
  select league, game_id, game_date, oh, oa, h, a, nm, st - interval '1 minute' from f;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.vb_fill_request() from public, anon, authenticated;
revoke all on function public.vb_fill_parse() from public, anon, authenticated;
select cron.schedule('vb-fill-request', '21 21 * * *', 'select public.vb_fill_request()');
select cron.schedule('vb-fill-parse', '26 21 * * *', 'select public.vb_fill_parse()');

-- 예전 추천(V3 늘 홈)은 모의베팅으로 계속: 피나클이 막힌 날은 Bet365 배당으로 (그 전엔 피나클이 없으면 기록이 안 남았다)
create or replace function public.vb_place_home(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql as $$
declare o record; c record; dp numeric; wo boolean := p_league like '%여자%'; ln numeric; mn numeric; od numeric; x jsonb; src text := 'pinnacle';
begin
  select home_odds h, away_odds a into o from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and fetched_at < p_start and home_odds > 1 and away_odds > 1 order by fetched_at limit 1;
  select home_odds h, away_odds a into c from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and fetched_at < p_start and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  if c.h is null then
    src := 'bet365';
    select home_odds h, away_odds a, coalesce(open_home, home_odds) oh, coalesce(open_away, away_odds) oa into c from public.b365_odds where game_id = p_gid and fetched_at <= p_asof and fetched_at < p_start and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
    if c.h is null then return 0; end if;
    select c.oh h, c.oa a into o;
  end if;
  dp := 100 * (c.a / (c.h + c.a) - o.a / (o.h + o.a));
  x := jsonb_build_object('ml', jsonb_build_array(c.h, c.a), 'dp', round(dp, 2), 'rise', dp <= -2, 'asof', p_asof, 'src', src);
  if c.h < 1.30 then ln := -1.5; mn := case when wo then 1.30 else 1.56 end;
  elsif wo and c.h >= 2.70 then ln := 2.5; mn := 1.47;
  elsif wo and c.h >= 2.10 then ln := 2.5; mn := 1.30;
  end if;
  if ln is null then
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_home', 'spread', 'home', 0, c.h, x);
    return 1;
  end if;
  select home_odds into od from public.odds_lines where game_id = p_gid and market = 'spread' and source = 'pinnacle' and line = ln and fetched_at <= p_asof and fetched_at < p_start order by fetched_at desc limit 1;
  if od < mn then return 0; end if;
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_home_hc', 'spread', 'home', ln, coalesce(od, mn), x || jsonb_build_object('min', mn, 'odds_src', case when od is null then 'min' else 'pinnacle' end));
  return 1;
end $$;
update public.mock_strategies set label = replace(label, '(지금 추천)', '(예전 추천)') where key in ('vb_home', 'vb_home_hc');

-- 송모델 용병 요소 (2027-01-02 사용자 요청): 이번 시즌 경기마다 팀별 용병(외국인·아시아쿼터) 득점 합 fpt · 선수별 공격 시도 fa — 계산은 src/lib/vbForm.ts
-- 팀 코드가 홈/원정과 안 맞는 경기(올스타전 정보가 섞인 1·2번)는 뺀다. 경기 기록은 매일 04:40 KST에 들어온다 (vb_box.sql)
create or replace view public.v_vb_import as
with b as (
  select x.*, coalesce(k.kind in ('외국인', '아시아쿼터'), x.pname = upper(x.pname)) frn, coalesce(k.name, x.pname) nm
  from public.vb_box x left join public.kovo_players k on k.player_code::text = x.pcode
  where x.season = (select max(season) from public.vb_box) and x.tcode in (x.hcode, x.acode))
select s.game_id, s.league, s.game_date, case when b.tcode = b.hcode then s.home else s.away end team, b.tcode = b.hcode home,
  s.home_sets + s.away_sets sets, coalesce(sum(b.pt) filter (where b.frn), 0)::int fpt,
  coalesce(jsonb_object_agg(b.nm, b.att) filter (where b.frn and b.att > 0), '{}'::jsonb) fa
from public.vb_set_scores s join b on b.season = split_part(s.game_id, '-', 2) and b.gnum::text = split_part(s.game_id, '-', 4)
where s.home_sets is not null
group by s.game_id, s.league, s.game_date, s.home, s.away, s.home_sets, s.away_sets, b.tcode, b.hcode;
grant select on public.v_vb_import to anon, authenticated;
