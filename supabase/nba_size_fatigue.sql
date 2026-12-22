-- (2026-12-22부터 nba_fat·nba_size_copy는 supabase/nba_versions.sql이 바꿈 — 이 파일은 예전 기록, nba_steam_row만 그대로 씀)
-- NBA 크기 룰 피로 예외 (2026-12-21 사용자 요청, 근거 scripts/nba_bigline_fatigue.py — 화면 nbaSizeRule과 같은 계산):
--  ① 역배 백투백 + 전날 800km↑ 이동 · 정배 백투백 아님 · 정배 9점↑ · 처음 받은 피나클 대비 정배 기준점이 안 커짐 → 정배 마핸 (zone 'tired_minus')
--  ② 정배 백투백 · 역배 아님 · 정배 11점↑ → 역배 플핸 ★+1
--  ③ (2026-12-21 사용자 요청으로 추천에 넣음, zone 'steam_minus') · 모의베팅 nba_steam_minus도 계속: 역배 백투백 아님 · 정배 7~8.5 · 처음 받은 피나클 대비 정배 쪽으로 3점↑ → 정배 마핸
-- 백투백 = 미국 동부 날짜로 전날 경기, 이동 = 직전 경기 홈 구장 → 오늘 홈 구장 (game_schedules — 7일만 남아서 그 전 경기는 피로 모름)

create or replace function public.nba_fat(p_game_id text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare g record; res jsonb := '{}'; side text; team text; p record;
begin
  select (x->>'start')::timestamptz st, x->'home'->>'name' h, x->'away'->>'name' a into g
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
    end if;
  end loop;
  return res;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('nba_steam_minus', 'NBA 7~8.5 정배 쪽 3점↑ 이동 → 정배 마핸 (역배 백투백 아님)', 'spread', 'pinnacle', '보류 룰 확인용 — 과거 58경기 62%, 시작 12시간 전', 651)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

create or replace function public.nba_size_row(b public.mock_bets)
returns public.mock_bets language plpgsql stable security definer set search_path to 'public' as $$
declare
  r public.mock_bets := b;
  ol record; o0 record; raw numeric; sz numeric; ns text; nl numeric; no numeric; v numeric;
  fat jsonb; fs text; ds text; fav_open numeric; tired boolean := false; steam boolean := false; fav_b2b boolean := false; st int;
begin
  select line, home_odds, away_odds into ol from public.odds_lines
   where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at
   order by fetched_at desc limit 1;
  r.strategy := 'nba_size_rule';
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
  fat := public.nba_fat(b.game_id);
  if sz >= 9 and fat ? ds and fat ? fs and (fat->ds->>'b2b')::boolean and coalesce((fat->ds->>'km')::numeric, 0) >= 800
     and not (fat->fs->>'b2b')::boolean and fav_open >= sz then tired := true; end if;
  if not tired and sz >= 7 and sz < 9 and fat ? ds and not (fat->ds->>'b2b')::boolean and fav_open <= sz - 3 then steam := true; end if;
  if sz >= 11 and fat ? ds and fat ? fs and (fat->fs->>'b2b')::boolean and not (fat->ds->>'b2b')::boolean then fav_b2b := true; end if;
  if sz >= 7 and not tired and not steam then          -- 역배 플핸
    ns := case when raw > 0 then 'home' else 'away' end;
    nl := case when raw = trunc(raw) then raw + sign(raw) * 0.5 else raw end;
  else                                   -- 정배 마핸 (3.5 이하 · 피로 예외)
    ns := case when raw < 0 then 'home' else 'away' end;
    nl := case when raw = trunc(raw) then raw - sign(raw) * 0.5 else raw end;
  end if;
  no := case when nl = raw then (case when ns = 'home' then ol.home_odds else ol.away_odds end) end;
  if no is null then no := case when ns = b.side and nl = b.line then b.odds else 1.91 end; end if;
  st := least(5, (case when tired or steam then (case when ns = b.side then 3 else 2 end) when ns = b.side then 3 else 1 end) + (case when fav_b2b then 1 else 0 end));
  r.side := ns; r.line := nl; r.odds := no;
  r.ctx := jsonb_build_object('zone', case when tired then 'tired_minus' when steam then 'steam_minus' when sz >= 7 then 'big_plus' else 'small_minus' end, 'raw', raw, 'open', o0.line,
                      'flow_side', b.side, 'flow_line', b.line, 'stars', st, 'fat', fat, 'fav_b2b', fav_b2b);
  if b.result_home is not null then
    v := (b.result_home - b.result_away) + nl;
    if ns = 'away' then v := -v; end if;
    r.push := v = 0; r.hit := v > 0;
    r.profit := case when v > 0 then no - 1 when v = 0 then 0 else -1 end;
  end if;
  return r;
end $$;

-- 보류 룰 모의베팅 (조건이 맞을 때만 한 줄)
create or replace function public.nba_steam_row(b public.mock_bets)
returns public.mock_bets language plpgsql stable security definer set search_path to 'public' as $$
declare r public.mock_bets := b; ol record; o0 record; raw numeric; sz numeric; fav_open numeric; fat jsonb; ds text; nl numeric; no numeric; v numeric;
begin
  select line, home_odds, away_odds into ol from public.odds_lines
   where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  select line into o0 from public.odds_lines
   where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at order by fetched_at, id limit 1;
  if ol.line is null or ol.line = 0 then return null; end if;
  raw := ol.line; sz := abs(raw);
  if sz < 7 or sz >= 9 then return null; end if;
  fav_open := case when raw < 0 then -o0.line else o0.line end;
  if fav_open > sz - 3 then return null; end if;
  fat := public.nba_fat(b.game_id); ds := case when raw < 0 then 'a' else 'h' end;
  if fat is null or not fat ? ds or (fat->ds->>'b2b')::boolean then return null; end if;
  r.strategy := 'nba_steam_minus';
  r.side := case when raw < 0 then 'home' else 'away' end;
  nl := case when raw = trunc(raw) then raw - sign(raw) * 0.5 else raw end;
  no := case when nl = raw then (case when r.side = 'home' then ol.home_odds else ol.away_odds end) else 1.91 end;
  r.line := nl; r.odds := no;
  r.ctx := jsonb_build_object('raw', raw, 'open', o0.line, 'fat', fat, 'odds_est', nl <> raw);
  r.hit := null; r.push := null; r.profit := null;
  if b.result_home is not null then
    v := (b.result_home - b.result_away) + nl;
    if r.side = 'away' then v := -v; end if;
    r.push := v = 0; r.hit := v > 0;
    r.profit := case when v > 0 then no - 1 when v = 0 then 0 else -1 end;
  end if;
  return r;
end $$;

create or replace function public.nba_size_copy()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare r public.mock_bets;
begin
  r := public.nba_size_row(new);
  insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                                placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
  values (r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, r.strategy, r.market, r.side, r.line, r.odds,
          r.placed_at, r.ctx, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at)
  on conflict (game_id, timing, strategy) do nothing;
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

-- 보류 룰 소급 (일정이 남아 있는 경기만 — 피로를 알아야 해서)
insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                              placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
select (x).league, (x).sport, (x).game_id, (x).game_date, (x).start_at, (x).home, (x).away, (x).timing, (x).strategy, (x).market, (x).side, (x).line, (x).odds,
       (x).placed_at, (x).ctx || '{"backfill":true}'::jsonb, (x).result_home, (x).result_away, (x).hit, (x).push, (x).profit, (x).graded_at
from (select public.nba_steam_row(b) x from public.mock_bets b where b.league = 'NBA' and b.timing = 'pick' and b.strategy = 'flow_pick') s
where (x).strategy = 'nba_steam_minus'
on conflict (game_id, timing, strategy) do nothing;
