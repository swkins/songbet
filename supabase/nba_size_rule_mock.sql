-- NBA 핸디 크기 룰 (2026-12-20 사용자 요청): 시작 12시간 전 피나클 기준점으로
--   정배 7점 이상 → 역배 플핸 · 정배 3.5 이하 → 정배 마핸 · 4.5~6.5 → 배당 흐름 추천(flow_pick) 그대로.
--   구간이 최우선, 배당 흐름(flow_pick 쪽)은 보조: 같은 쪽 ★3 · 반대 ★1 (사용자 요청).
--   flow_pick NBA 줄이 들어올 때 같은 시점 기준점으로 nba_size_rule 줄을 같이 넣는다 (정수 기준점은 .5 — 적특 없음).
insert into public.mock_strategies (key, label, market, source, note, sort)
values ('nba_size_rule', 'NBA 크기 룰 (7↑ 역배 플핸 · 3.5↓ 정배 마핸 · 그 사이 흐름)', 'spread', 'pinnacle',
        '시작 12시간 전 피나클 기준점 — 흐름 추천과 같은 시점', 650)
on conflict (key) do update set label = excluded.label, note = excluded.note;

create or replace function public.nba_size_row(b public.mock_bets)
returns public.mock_bets language plpgsql stable security definer set search_path to 'public' as $$
declare
  r public.mock_bets := b;
  ol record; raw numeric; sz numeric; ns text; nl numeric; no numeric; v numeric;
begin
  select line, home_odds, away_odds into ol from public.odds_lines
   where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at
   order by fetched_at desc limit 1;
  r.strategy := 'nba_size_rule';
  if ol.line is null or ol.line = 0 then
    r.ctx := coalesce(b.ctx, '{}'::jsonb) || jsonb_build_object('zone', 'flow', 'raw', ol.line); return r;
  end if;
  raw := ol.line; sz := abs(raw);
  if sz >= 7 then          -- 역배 플핸
    ns := case when raw > 0 then 'home' else 'away' end;
    nl := case when raw = trunc(raw) then raw + sign(raw) * 0.5 else raw end;
  elsif sz <= 3.5 then     -- 정배 마핸
    ns := case when raw < 0 then 'home' else 'away' end;
    nl := case when raw = trunc(raw) then raw - sign(raw) * 0.5 else raw end;
  else
    r.ctx := coalesce(b.ctx, '{}'::jsonb) || jsonb_build_object('zone', 'flow', 'raw', raw); return r;
  end if;
  no := case when nl = raw then (case when ns = 'home' then ol.home_odds else ol.away_odds end) end;
  if no is null then no := case when ns = b.side and nl = b.line then b.odds else 1.91 end; end if;
  r.side := ns; r.line := nl; r.odds := no;
  r.ctx := jsonb_build_object('zone', case when sz >= 7 then 'big_plus' else 'small_minus' end, 'raw', raw, 'flow_side', b.side, 'flow_line', b.line,
                      'stars', case when ns = b.side then 3 else 1 end);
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
declare r public.mock_bets;
begin
  r := public.nba_size_row(new);
  insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                                placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
  values (r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, r.strategy, r.market, r.side, r.line, r.odds,
          r.placed_at, r.ctx, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at)
  on conflict (game_id, timing, strategy) do nothing;
  return null;
end $$;

create or replace trigger mock_bets_nba_size after insert on public.mock_bets
for each row when (new.league = 'NBA' and new.timing = 'pick' and new.strategy = 'flow_pick')
execute function public.nba_size_copy();

-- 지난 경기 소급 (12/3~)
insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                              placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
select (x).league, (x).sport, (x).game_id, (x).game_date, (x).start_at, (x).home, (x).away, (x).timing, (x).strategy, (x).market, (x).side, (x).line, (x).odds,
       (x).placed_at, (x).ctx || '{"backfill":true}'::jsonb, (x).result_home, (x).result_away, (x).hit, (x).push, (x).profit, (x).graded_at
from (select public.nba_size_row(b) x from public.mock_bets b where b.league = 'NBA' and b.timing = 'pick' and b.strategy = 'flow_pick') s
on conflict (game_id, timing, strategy) do nothing;
