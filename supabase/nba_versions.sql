-- NBA 추천 버전 (2026-12-22 사용자 요청 — 실제 베팅은 v3, v1·v2도 같은 시점(시작 12시간 전)에 나란히 모의베팅):
--  v1 = 배당 흐름만 (nbaFlow = flow_pick NBA 줄 그대로)
--  v2 = 핸디 구간(7↑ 역배 플핸 · 3.5↓ 정배 마핸 · 그 사이 흐름) + 쏠림 예외(7~8.5 정배 쪽 3점↑ → 정배 마핸)
--  v3 = v2 + 백투백: ① 약팀 백투백(역배 승률 30%↓·10경기↑·백투백 원정, 정배는 백투백 아님, 9점↑ → 정배 마핸 'weak_minus')
--       ② 역배 백투백 + 800km↑ · 9점↑ · 기준점 안 커짐 → 정배 마핸 'tired_minus' ③ 정배만 백투백 · 11점↑ → 역배 플핸 ★+1
--  화면 nbaSizeRule(f, fat, ver)과 같은 계산. 근거 scripts/nba_b2b_spot_backtest.py · nba_bigline_fatigue.py
--  nba_size_rule(12/3~12/22)은 v2와 같은 룰의 예전 이름 — 새 줄은 안 넣음. nba_weak_b2b = v3 중 ①만 따로.

create or replace function public.nba_fat(p_game_id text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare g record; res jsonb := '{}'; side text; team text; p record; rc text; w int; l int;
begin
  select (x->>'start')::timestamptz st, x->'home'->>'name' h, x->'away'->>'name' a,
         x->'home'->>'record' hr, x->'away'->>'record' ar, x->>'status' ~* '^final' fin, (x->'home'->>'score')::int hs, (x->'away'->>'score')::int as_ into g
    from public.game_schedules s, jsonb_array_elements(s.games) x
   where s.sport = 'basketball' and s.league = 'NBA' and x->>'id' = p_game_id limit 1;
  if g.st is null then return null; end if;
  foreach side in array array['h', 'a'] loop
    team := case when side = 'h' then g.h else g.a end;
    select (x->>'start')::timestamptz st, x->'home'->>'name' host into p
      from public.game_schedules s, jsonb_array_elements(s.games) x
     where s.sport = 'basketball' and s.league = 'NBA' and x->>'id' <> p_game_id
       and (x->>'start')::timestamptz < g.st and (x->'home'->>'name' = team or x->'away'->>'name' = team)
     order by (x->>'start')::timestamptz desc limit 1;
    if p.st is not null then
      res := res || jsonb_build_object(side, jsonb_build_object(
        'b2b', ((g.st - interval '5 hours')::date - (p.st - interval '5 hours')::date) = 1,
        'km', public.bkc_km(p.host, g.h)));
      rc := case when side = 'h' then g.hr else g.ar end;      -- 이 경기 전까지 승률 (끝난 경기는 그 결과를 뺌)
      if rc ~ '^[0-9]+-[0-9]+$' then
        w := split_part(rc, '-', 1)::int; l := split_part(rc, '-', 2)::int;
        if g.fin then
          if (g.hs > g.as_) = (side = 'h') then w := w - 1; else l := l - 1; end if;
        end if;
        if w + l > 0 then res := jsonb_set(res, array[side], (res->side) || jsonb_build_object('wp', round(w::numeric / (w + l), 3), 'gp', w + l)); end if;
      end if;
    end if;
  end loop;
  return res;
end $$;


-- 지난 경기용 (일정은 일주일만 남아서 v_team_games로 — game_date는 한국 날짜, 하루 차이 = 백투백)
create or replace function public.nba_fat_hist(p_game_id text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_object_agg(case when t.is_home then 'h' else 'a' end, jsonb_build_object(
           'b2b', t.game_date - p.game_date = 1, 'km', public.bkc_km(case when p.is_home then p.team else p.opp end, case when t.is_home then t.team else t.opp end),
           'wp', round(c.w::numeric / c.n, 3), 'gp', c.n))
    from public.v_team_games t
    cross join lateral (select * from public.v_team_games x where x.league = 'NBA' and x.team = t.team and x.game_date < t.game_date order by x.game_date desc limit 1) p
    cross join lateral (select count(*) n, count(*) filter (where x.team_score > x.opp_score) w from public.v_team_games x where x.league = 'NBA' and x.team = t.team and x.game_date < t.game_date) c
   where t.league = 'NBA' and t.game_id = p_game_id
$$;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('nba_v1', 'NBA v1 · 배당 흐름만', 'spread', 'pinnacle', '시작 12시간 전 · 라인 → 배당 → 일반승 흐름 (12/20 전까지 쓰던 추천)', 640),
 ('nba_v2', 'NBA v2 · 핸디 구간 + 배당 흐름', 'spread', 'pinnacle', '시작 12시간 전 · 7↑ 역배 플핸(7~8.5 정배 쪽 3점↑ 쏠림은 정배 마핸) · 3.5↓ 정배 마핸 · 그 사이 v1', 641),
 ('nba_v3', 'NBA v3 · v2 + 백투백 (실제 추천)', 'spread', 'pinnacle', '시작 12시간 전 · v2에 약팀 백투백 · 백투백 800km↑ · 정배 백투백 예외', 642),
 ('nba_weak_b2b', 'NBA v3 중 약팀 백투백 예외만', 'spread', 'pinnacle', '역배 승률 30%↓ 백투백 원정 · 정배 9점↑ → 정배 마핸, 과거 168경기 60.1%', 643)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

create or replace function public.nba_ver_row(b public.mock_bets, ver int, fat jsonb)
returns public.mock_bets language plpgsql stable security definer set search_path to 'public' as $$
declare
  r public.mock_bets := b;
  ol record; o0 record; raw numeric; sz numeric; ns text; nl numeric; no numeric; v numeric;
  fs text; ds text; fav_open numeric; weak boolean := false; tired boolean := false; steam boolean := false; fav_b2b boolean := false; st int;
begin
  select line, home_odds, away_odds into ol from public.odds_lines
   where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at
   order by fetched_at desc limit 1;
  r.strategy := 'nba_v' || ver;
  if ver = 1 then return r; end if;                     -- v1 = 배당 흐름만 (flow_pick 그대로)
  if ol.line is null or ol.line = 0 then
    r.ctx := coalesce(b.ctx, '{}'::jsonb) || jsonb_build_object('zone', 'flow', 'raw', ol.line); return r;
  end if;
  raw := ol.line; sz := abs(raw);
  if sz > 3.5 and sz < 7 then
    r.ctx := coalesce(b.ctx, '{}'::jsonb) || jsonb_build_object('zone', 'flow', 'raw', raw); return r;
  end if;
  select line into o0 from public.odds_lines
   where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at order by fetched_at, id limit 1;
  fs := case when raw < 0 then 'h' else 'a' end; ds := case when raw < 0 then 'a' else 'h' end;
  fav_open := case when raw < 0 then -o0.line else o0.line end;
  if ver >= 3 and sz >= 9 and ds = 'a' and fat ? ds and fat ? fs and (fat->ds->>'b2b')::boolean and not (fat->fs->>'b2b')::boolean
     and coalesce((fat->ds->>'gp')::int, 0) >= 10 and (fat->ds->>'wp')::numeric < 0.3 then weak := true; end if;
  if ver >= 3 and not weak and sz >= 9 and fat ? ds and fat ? fs and (fat->ds->>'b2b')::boolean and coalesce((fat->ds->>'km')::numeric, 0) >= 800
     and not (fat->fs->>'b2b')::boolean and fav_open >= sz then tired := true; end if;
  if sz >= 7 and sz < 9 and fat ? ds and not (fat->ds->>'b2b')::boolean and fav_open <= sz - 3 then steam := true; end if;
  if ver >= 3 and not weak and sz >= 11 and fat ? ds and fat ? fs and (fat->fs->>'b2b')::boolean and not (fat->ds->>'b2b')::boolean then fav_b2b := true; end if;
  if sz >= 7 and not weak and not tired and not steam then          -- 역배 플핸
    ns := case when raw > 0 then 'home' else 'away' end;
    nl := case when raw = trunc(raw) then raw + sign(raw) * 0.5 else raw end;
  else                                   -- 정배 마핸 (3.5 이하 · 피로 예외)
    ns := case when raw < 0 then 'home' else 'away' end;
    nl := case when raw = trunc(raw) then raw - sign(raw) * 0.5 else raw end;
  end if;
  no := case when nl = raw then (case when ns = 'home' then ol.home_odds else ol.away_odds end) end;
  if no is null then no := case when ns = b.side and nl = b.line then b.odds else 1.91 end; end if;
  st := least(5, (case when weak or tired or steam then (case when ns = b.side then 3 else 2 end) when ns = b.side then 3 else 1 end) + (case when fav_b2b then 1 else 0 end));
  r.side := ns; r.line := nl; r.odds := no;
  r.ctx := jsonb_build_object('zone', case when weak then 'weak_minus' when tired then 'tired_minus' when steam then 'steam_minus' when sz >= 7 then 'big_plus' else 'small_minus' end, 'raw', raw, 'open', o0.line,
                      'flow_side', b.side, 'flow_line', b.line, 'stars', st, 'fat', fat, 'fav_b2b', fav_b2b);
  if b.result_home is not null then
    v := (b.result_home - b.result_away) + nl;
    if ns = 'away' then v := -v; end if;
    r.push := v = 0; r.hit := v > 0;
    r.profit := case when v > 0 then no - 1 when v = 0 then 0 else -1 end;
  end if;
  return r;
end $$;


create or replace function public.nba_size_copy()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare r public.mock_bets; fat jsonb := public.nba_fat(new.game_id);
begin
  for v in 1..3 loop
    r := public.nba_ver_row(new, v, fat);
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
    placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
    values (r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, r.strategy, r.market, r.side, r.line, r.odds,
    r.placed_at, r.ctx, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at)
    on conflict (game_id, timing, strategy) do nothing;
  end loop;
  if r.ctx->>'zone' = 'weak_minus' then
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
    placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
    values (r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, 'nba_weak_b2b', r.market, r.side, r.line, r.odds,
    r.placed_at, r.ctx, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at)
    on conflict (game_id, timing, strategy) do nothing;
  end if;
  r := public.nba_steam_row(new);
  if r.strategy = 'nba_steam_minus' then
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
    placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
    values (r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, r.strategy, r.market, r.side, r.line, r.odds,
    r.placed_at, r.ctx, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at)
    on conflict (game_id, timing, strategy) do nothing;
  end if;
  return null;
end $$;

-- 소급 (12/3~, flow_pick 줄이 있는 경기 — 셋 다 같은 경기·같은 시점)
insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
    placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
select r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, k.key, r.market, r.side, r.line, r.odds,
    r.placed_at, coalesce(r.ctx, '{}'::jsonb) || '{"backfill":true}'::jsonb, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at
from (select b, coalesce(public.nba_fat_hist(b.game_id), public.nba_fat(b.game_id)) fat from public.mock_bets b where b.league = 'NBA' and b.timing = 'pick' and b.strategy = 'flow_pick') s
cross join lateral generate_series(1, 3) v
cross join lateral public.nba_ver_row(s.b, v, s.fat) r
cross join lateral (select r.strategy as key union all select 'nba_weak_b2b' where v = 3 and r.ctx->>'zone' = 'weak_minus') k
on conflict (game_id, timing, strategy) do nothing;
