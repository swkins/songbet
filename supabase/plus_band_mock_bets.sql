-- 축구 역배 플핸 추천 기준 바꿈 + 구간별 모의베팅 (2026-12-10 사용자 요청)
--   추천(화면·fl_s_plus_sig) = 룰(정배 그대로·↑ & 역배 그대로·↓) + 역배 확률 0.5%p↑ 또는 무 확률 1%p↑ (둘 다 ★★★ · 하나 ★★ · 최근 정배 쪽 ★−1 · +0.5 역배 4%p↑ ★)
--   fl_s_plus_filt(_72) = 앞 기준(역배 0.25%p · 무 0.5%p) 비교용으로 계속
--   구간 모의베팅: 룰에 맞는 경기 전부를 역배 확률 변화 구간(fl_s_pb_dog_*) · 무 확률 변화 구간(fl_s_pb_draw_*)으로 하나씩 (+0.5·+1.5·+2.5 같이, 리그·구간별은 표에서)
-- fl_place_soccer가 fl_s_plus_rule을 넣을 때 fl_add가 같이 넣는다. 화면 계산 = src/lib/flowSignal.ts plusPick

-- 역배·무 확률 변화 %p (오픈 → 그때, 승무패 마진 뺀 비례)
create or replace function public.fl_plus_ups(p_ctx jsonb, p_side text) returns numeric[]
language plpgsql immutable as $$
declare i int := case p_side when 'home' then 0 else 2 end; o jsonb := p_ctx->'ml_open'; n jsonb := p_ctx->'ml'; s0 numeric; s1 numeric;
begin
  if o is null or n is null or jsonb_array_length(o) < 3 or jsonb_array_length(n) < 3 then return null; end if;
  s0 := 1 / (o->>0)::numeric + 1 / (o->>1)::numeric + 1 / (o->>2)::numeric;
  s1 := 1 / (n->>0)::numeric + 1 / (n->>1)::numeric + 1 / (n->>2)::numeric;
  return array[((1 / (n->>i)::numeric) / s1 - (1 / (o->>i)::numeric) / s0) * 100,
               ((1 / (n->>1)::numeric) / s1 - (1 / (o->>1)::numeric) / s0) * 100];
end $$;

-- 기준값을 받는 별점 (0 = 추천 아님)
create or replace function public.fl_plus_stars_t(p_ctx jsonb, p_side text, p_line numeric, p_dog numeric, p_draw numeric) returns int
language plpgsql immutable as $$
declare u numeric[] := public.fl_plus_ups(p_ctx, p_side); dog boolean; drw boolean; st int;
begin
  if u is null then return 0; end if;
  dog := u[1] >= p_dog; drw := u[2] >= p_draw;
  if not (dog or drw) then return 0; end if;
  if abs(p_line) = 0.5 and u[1] >= 4 then return 1; end if;
  st := case when dog and drw then 3 else 2 end;
  if coalesce((p_ctx->>'rec')::int, 0) = (case p_side when 'home' then -1 else 1 end) then st := st - 1; end if;
  return greatest(st, 1);
end $$;

create or replace function public.fl_plus_stars(p_ctx jsonb, p_side text, p_line numeric) returns int
language sql immutable as $$ select public.fl_plus_stars_t(p_ctx, p_side, p_line, 0.25, 0.5) $$;

create or replace function public.fl_plus_band_dog(v numeric) returns text language sql immutable as $$
  select case when v is null then null when v < 0 then 'n' when v < 0.25 then '0' when v < 0.5 then '025' when v < 1 then '05' when v < 2 then '1' when v < 4 then '2' else '4' end $$;
create or replace function public.fl_plus_band_draw(v numeric) returns text language sql immutable as $$
  select case when v is null then null when v < 0 then 'n' when v < 0.5 then '0' when v < 1 then '05' when v < 2 then '1' else '2' end $$;

create or replace function public.fl_add(p_sport text, p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_strat text, p_market text, p_side text, p_line numeric, p_odds numeric, p_ctx jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare sfx text := case when coalesce(current_setting('fl.open_h', true), '') in ('', '24') then '' else '_' || current_setting('fl.open_h', true) end;
  st int; u numeric[]; k text;
begin
  if p_side is null or p_line is null or not (p_odds > 1) then return; end if;
  insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
  values (p_sport, p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'h5', p_strat || sfx, p_market, p_side, p_line, p_odds, p_ctx)
  on conflict (game_id, timing, strategy) do nothing;
  if p_strat <> 'fl_s_plus_rule' then return; end if;
  u := public.fl_plus_ups(p_ctx, p_side);
  for k, st in select x.k, x.st from (values
      ('fl_s_plus_filt', public.fl_plus_stars_t(p_ctx, p_side, p_line, 0.25, 0.5)),
      ('fl_s_plus_sig', public.fl_plus_stars_t(p_ctx, p_side, p_line, 0.5, 1)),
      ('fl_s_pb_dog_' || public.fl_plus_band_dog(u[1]), 9),
      ('fl_s_pb_draw_' || public.fl_plus_band_draw(u[2]), 9)) x(k, st) where x.k is not null and x.st > 0 loop
    insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
    values (p_sport, p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'h5', k || sfx, p_market, p_side, p_line, p_odds,
      p_ctx || jsonb_build_object('dog_up', round(u[1], 2), 'draw_up', round(u[2], 2)) || case when st < 9 then jsonb_build_object('stars', st) else '{}'::jsonb end)
    on conflict (game_id, timing, strategy) do nothing;
  end loop;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort)
select k || s, case when s = '' then '' else '[72h] ' end || l, 'spread', '사용자 요청 2026-12-10', n || case when s = '' then '' else ' · 오픈 = 시작 72시간 전' end, o + case when s = '' then 0 else 100 end
from (values
  ('fl_s_plus_sig', '축구 역배 플핸 추천 (역배 0.5%p↑ 또는 무 1%p↑)', '화면 추천과 같은 기준 · 둘 다 ★★★ · 하나 ★★ · ★ = ctx.stars', 312),
  ('fl_s_pb_dog_n', '역배 플핸 룰 · 역배 확률 ↓', '룰에 맞는 경기 중 역배 확률 변화 0 미만', 320),
  ('fl_s_pb_dog_0', '역배 플핸 룰 · 역배 확률 0~0.25%p', '구간 비교', 321),
  ('fl_s_pb_dog_025', '역배 플핸 룰 · 역배 확률 0.25~0.5%p', '구간 비교', 322),
  ('fl_s_pb_dog_05', '역배 플핸 룰 · 역배 확률 0.5~1%p', '구간 비교', 323),
  ('fl_s_pb_dog_1', '역배 플핸 룰 · 역배 확률 1~2%p', '구간 비교', 324),
  ('fl_s_pb_dog_2', '역배 플핸 룰 · 역배 확률 2~4%p', '구간 비교', 325),
  ('fl_s_pb_dog_4', '역배 플핸 룰 · 역배 확률 4%p↑', '구간 비교', 326),
  ('fl_s_pb_draw_n', '역배 플핸 룰 · 무 확률 ↓', '구간 비교', 330),
  ('fl_s_pb_draw_0', '역배 플핸 룰 · 무 확률 0~0.5%p', '구간 비교', 331),
  ('fl_s_pb_draw_05', '역배 플핸 룰 · 무 확률 0.5~1%p', '구간 비교', 332),
  ('fl_s_pb_draw_1', '역배 플핸 룰 · 무 확률 1~2%p', '구간 비교', 333),
  ('fl_s_pb_draw_2', '역배 플핸 룰 · 무 확률 2%p↑', '구간 비교', 334)
) v(k, l, n, o) cross join (values (''), ('_72')) s(s)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

-- 소급 (11/28~, 채점 결과 포함)
insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx, placed_at, result_home, result_away, hit, push, profit, graded_at)
select b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, b.timing, x.k || case when b.strategy like '%\_72' then '_72' else '' end, b.market, b.side, b.line, b.odds,
  b.ctx || jsonb_build_object('dog_up', round(u[1], 2), 'draw_up', round(u[2], 2)) || case when x.st < 9 then jsonb_build_object('stars', x.st) else '{}'::jsonb end,
  b.placed_at, b.result_home, b.result_away, b.hit, b.push, b.profit, b.graded_at
from public.mock_bets b
cross join lateral (select public.fl_plus_ups(b.ctx, b.side) u) uu
cross join lateral (values
  ('fl_s_plus_sig', public.fl_plus_stars_t(b.ctx, b.side, b.line, 0.5, 1)),
  ('fl_s_pb_dog_' || public.fl_plus_band_dog(uu.u[1]), 9),
  ('fl_s_pb_draw_' || public.fl_plus_band_draw(uu.u[2]), 9)) x(k, st)
cross join lateral (select uu.u) z(u)
where b.strategy in ('fl_s_plus_rule', 'fl_s_plus_rule_72') and x.k is not null and x.st > 0
on conflict (game_id, timing, strategy) do nothing;
