-- 농구 조합 모의베팅 (2026-12-21 사용자 요청 — 홈/원정 × 플핸/마핸 × 배당 흐름 × 백투백 × 원정 이동거리 등 조합을 보려고)
--   NBA·KBL·WKBL 경기마다 배당 흐름 추천(flow_pick)과 같은 시점(NBA 12시간 · 국내 4시간 전)에 피나클 핸디 양쪽을 다 건다:
--   bkc_home = 홈 쪽 · bkc_away = 원정 쪽 (정수 기준점은 .5로 — 적특 없음, 그때 배당은 1.91 가정).
--   ctx에 조건 값을 같이 저장 → 뷰 v_bk_combo가 '건 쪽 기준'으로 풀어 줌 (조합별 성적은 이 뷰를 group by).
--   조건: 정배/역배, 핸디 크기, 라인 이동(처음 받은 피나클 → 그때), 일반승 확률 이동, 휴식일(0 = 백투백), NBA는 직전 경기장 → 오늘 경기장 이동 km.
--   채점은 grade_flow_mock_bets (timing 'pick'). 휴식일은 v_team_games(경기 기록, 모든 리그 한국 날짜)로.

create table if not exists public.nba_arenas (team text primary key, lat numeric not null, lon numeric not null, tz int not null);
alter table public.nba_arenas enable row level security;
insert into public.nba_arenas (team, lat, lon, tz) values
 ('Atlanta Hawks',33.757,-84.396,0),('Boston Celtics',42.366,-71.062,0),('Brooklyn Nets',40.683,-73.976,0),
 ('Charlotte Hornets',35.225,-80.839,0),('Chicago Bulls',41.881,-87.674,-1),('Cleveland Cavaliers',41.497,-81.688,0),
 ('Dallas Mavericks',32.790,-96.810,-1),('Denver Nuggets',39.749,-105.008,-2),('Detroit Pistons',42.341,-83.055,0),
 ('Golden State Warriors',37.768,-122.388,-3),('Houston Rockets',29.751,-95.362,-1),('Indiana Pacers',39.764,-86.155,0),
 ('LA Clippers',33.945,-118.343,-3),('Los Angeles Lakers',34.043,-118.267,-3),('Memphis Grizzlies',35.138,-90.051,-1),
 ('Miami Heat',25.781,-80.188,0),('Milwaukee Bucks',43.045,-87.917,-1),('Minnesota Timberwolves',44.979,-93.276,-1),
 ('New Orleans Pelicans',29.949,-90.082,-1),('New York Knicks',40.751,-73.993,0),('Oklahoma City Thunder',35.463,-97.515,-1),
 ('Orlando Magic',28.539,-81.384,0),('Philadelphia 76ers',39.901,-75.172,0),('Phoenix Suns',33.446,-112.071,-2),
 ('Portland Trail Blazers',45.532,-122.667,-3),('Sacramento Kings',38.580,-121.500,-3),('San Antonio Spurs',29.427,-98.438,-1),
 ('Toronto Raptors',43.643,-79.379,0),('Utah Jazz',40.768,-111.901,-2),('Washington Wizards',38.898,-77.021,0)
on conflict (team) do update set lat = excluded.lat, lon = excluded.lon, tz = excluded.tz;

create or replace function public.bkc_km(a text, b text) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select round(2 * 6371 * asin(sqrt(power(sin(radians(y.lat - x.lat) / 2), 2)
         + cos(radians(x.lat)) * cos(radians(y.lat)) * power(sin(radians(y.lon - x.lon) / 2), 2))))
  from public.nba_arenas x, public.nba_arenas y where x.team = a and y.team = b
$$;

-- 한 팀의 휴식일·이동 (p_day = 그 리그 기준 날짜, p_host = 오늘 경기 홈팀)
create or replace function public.bkc_team(p_league text, p_team text, p_day date, p_host text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare g record; n7 int;
begin
  select game_date, is_home, opp into g from public.v_team_games
   where league = p_league and team = p_team and game_date < p_day order by game_date desc limit 1;
  select count(*) into n7 from public.v_team_games where league = p_league and team = p_team and game_date >= p_day - 6 and game_date < p_day;
  if g.game_date is null then return jsonb_build_object('rest', null, 'g7', n7); end if;
  return jsonb_build_object('rest', p_day - g.game_date - 1, 'g7', n7, 'prev_home', g.is_home,
    'km', case when p_league = 'NBA' then public.bkc_km(case when g.is_home then p_team else g.opp end, p_host) end);
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('bkc_home', '조합용 — 홈 쪽 (전 경기)', 'spread', 'pinnacle', '조건 값 저장용 — 조합 성적은 v_bk_combo', 690),
 ('bkc_away', '조합용 — 원정 쪽 (전 경기)', 'spread', 'pinnacle', '조건 값 저장용 — 조합 성적은 v_bk_combo', 691)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

create or replace function public.bkc_rows(b public.mock_bets)
returns setof public.mock_bets language plpgsql stable security definer set search_path to 'public' as $$
declare
  r public.mock_bets; ol record; o0 record; m0 record; m1 record; raw numeric; nl numeric; no numeric; v numeric; s text;
  day date; th jsonb; ta jsonb; base jsonb; ph0 numeric; ph1 numeric;
begin
  if b.league not in ('NBA', 'KBL', 'WKBL') then return; end if;
  select line, home_odds, away_odds into ol from public.odds_lines
   where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at and fetched_at < b.start_at
   order by fetched_at desc limit 1;
  if ol.line is null then return; end if;
  select line into o0 from public.odds_lines
   where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at < b.start_at order by fetched_at limit 1;
  select home_odds, away_odds into m0 from public.odds_snapshots
   where game_id = b.game_id and source = 'pinnacle' and fetched_at < b.start_at and home_odds > 1 and away_odds > 1 order by fetched_at limit 1;
  select home_odds, away_odds into m1 from public.odds_snapshots
   where game_id = b.game_id and source = 'pinnacle' and fetched_at <= b.placed_at and fetched_at < b.start_at and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  if m0.home_odds is not null and m1.home_odds is not null then
    ph0 := (1 / m0.home_odds) / (1 / m0.home_odds + 1 / m0.away_odds);
    ph1 := (1 / m1.home_odds) / (1 / m1.home_odds + 1 / m1.away_odds);
  end if;
  day := (b.start_at at time zone 'Asia/Seoul')::date;   -- v_team_games 날짜는 모든 리그 한국 날짜
  th := public.bkc_team(b.league, b.home, day, b.home);
  ta := public.bkc_team(b.league, b.away, day, b.home);
  raw := ol.line;
  base := jsonb_build_object('raw', raw, 'open', o0.line, 'line_mv', raw - o0.line,   -- 홈 기준: + = 홈 쪽 핸디가 커짐(원정 쪽으로 돈)
    'ml_mv', round(ph1 - ph0, 4),                                                     -- + = 홈 승률 오름(홈 쪽으로 돈)
    'ml', jsonb_build_array(m1.home_odds, m1.away_odds), 'h', th, 'a', ta, 'flow_side', b.side, 'flow_line', b.line, 'flow_stars', b.ctx->'stars');
  foreach s in array array['home', 'away'] loop
    r := b; r.id := null; r.strategy := 'bkc_' || s; r.side := s;
    nl := case when raw = trunc(raw) then raw + case when s = 'home' then 0.5 else -0.5 end else raw end;
    no := case when nl = raw then (case when s = 'home' then ol.home_odds else ol.away_odds end) end;
    if no is null or no <= 1 then no := 1.91; end if;
    r.line := nl; r.odds := no; r.ctx := base;
    r.hit := null; r.push := null; r.profit := null; r.graded_at := null;
    if b.result_home is not null then
      v := (b.result_home - b.result_away) + nl;
      if s = 'away' then v := -v; end if;
      r.push := v = 0; r.hit := case when v = 0 then null else v > 0 end;
      r.profit := case when v > 0 then round(no - 1, 3) when v = 0 then 0 else -1 end;
      r.graded_at := b.graded_at;
    end if;
    return next r;
  end loop;
end $$;

create or replace function public.bkc_copy()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                                placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
  select d.league, d.sport, d.game_id, d.game_date, d.start_at, d.home, d.away, d.timing, d.strategy, d.market, d.side, d.line, d.odds,
         d.placed_at, d.ctx, d.result_home, d.result_away, d.hit, d.push, d.profit, d.graded_at
  from public.bkc_rows(new) d
  on conflict (game_id, timing, strategy) do nothing;
  return null;
end $$;

create or replace trigger mock_bets_bkc after insert on public.mock_bets
for each row when (new.league in ('NBA', 'KBL', 'WKBL') and new.timing = 'pick' and new.strategy = 'flow_pick')
execute function public.bkc_copy();

-- 건 쪽 기준으로 풀어 쓴 뷰: ha 홈/원정 · df 역배(플핸)/정배(마핸) · sz 핸디 크기 · line_flow / ml_flow = 돈이 건 쪽(with)·반대(against)·없음(none)
--   my_rest / opp_rest (0 = 백투백) · rest_adv = 내 휴식 − 상대 휴식 · my_km = 내가 직전 경기장에서 온 거리(NBA) · my_g7 = 최근 7일 경기 수
create or replace view public.v_bk_combo as
select m.league, m.game_id, m.game_date, m.home, m.away, m.side ha, m.line, m.odds, m.hit, m.push, m.profit,
  case when (m.side = 'home') = (m.line > 0) then 'dog' else 'fav' end df,   -- line = 홈 기준
  abs((m.ctx->>'raw')::numeric) sz,
  case when (m.ctx->>'line_mv')::numeric = 0 or m.ctx->>'line_mv' is null then 'none'
       when ((m.ctx->>'line_mv')::numeric < 0) = (m.side = 'home') then 'with' else 'against' end line_flow,
  case when m.ctx->>'ml_mv' is null or abs((m.ctx->>'ml_mv')::numeric) < 0.005 then 'none'
       when ((m.ctx->>'ml_mv')::numeric > 0) = (m.side = 'home') then 'with' else 'against' end ml_flow,
  (m.ctx->case when m.side = 'home' then 'h' else 'a' end->>'rest')::int my_rest,
  (m.ctx->case when m.side = 'home' then 'a' else 'h' end->>'rest')::int opp_rest,
  (m.ctx->case when m.side = 'home' then 'h' else 'a' end->>'rest')::int - (m.ctx->case when m.side = 'home' then 'a' else 'h' end->>'rest')::int rest_adv,
  (m.ctx->case when m.side = 'home' then 'h' else 'a' end->>'km')::numeric my_km,
  (m.ctx->case when m.side = 'home' then 'a' else 'h' end->>'km')::numeric opp_km,
  (m.ctx->case when m.side = 'home' then 'h' else 'a' end->>'g7')::int my_g7,
  (m.ctx->case when m.side = 'home' then 'a' else 'h' end->>'g7')::int opp_g7,
  m.side = m.ctx->>'flow_side' with_pick
from public.mock_bets m
where m.strategy in ('bkc_home', 'bkc_away') and m.timing = 'pick';

-- 지난 경기 소급 (12/3~, 배당 흐름 추천 줄이 있는 경기)
insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                              placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
select d.league, d.sport, d.game_id, d.game_date, d.start_at, d.home, d.away, d.timing, d.strategy, d.market, d.side, d.line, d.odds,
       d.placed_at, d.ctx || '{"backfill":true}'::jsonb, d.result_home, d.result_away, d.hit, d.push, d.profit, d.graded_at
from public.mock_bets b, lateral public.bkc_rows(b) d
where b.league in ('NBA', 'KBL', 'WKBL') and b.timing = 'pick' and b.strategy = 'flow_pick'
on conflict (game_id, timing, strategy) do nothing;
