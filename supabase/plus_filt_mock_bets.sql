-- 축구 역배 플핸 룰 + 신호 필터 모의베팅 (2026-12-10 사용자 요청) — 예전 룰 fl_s_plus_rule(_72)은 비교용으로 그대로
--   룰 위에 신호 하나 이상: 역배 승무패 확률(마진 뺀 비례) 오픈 대비 0.25%p 이상 ↑ 또는 무 확률 0.5%p 이상 ↑ (+0.5 역배 4%p 이상은 ★ 하나 — 테스트)
--   별: 둘 다 ★★★ · 하나 ★★ · 마지막 움직임(ctx.rec)이 정배 쪽이면 ★−1 (빼지는 않음) → ctx.stars
-- fl_place_soccer가 fl_s_plus_rule을 넣을 때 fl_add가 필터를 통과하면 fl_s_plus_filt도 같이 넣는다. 화면 계산 = src/lib/flowSignal.ts plusPick

create or replace function public.fl_plus_stars(p_ctx jsonb, p_side text, p_line numeric) returns int
language plpgsql immutable as $$
declare i int := case p_side when 'home' then 0 else 2 end; o jsonb := p_ctx->'ml_open'; n jsonb := p_ctx->'ml';
  s0 numeric; s1 numeric; up numeric; dd numeric; st int; dog boolean; drw boolean; recfav boolean;
begin
  if o is null or n is null or jsonb_array_length(o) < 3 or jsonb_array_length(n) < 3 then return 0; end if;
  s0 := 1 / (o->>0)::numeric + 1 / (o->>1)::numeric + 1 / (o->>2)::numeric;
  s1 := 1 / (n->>0)::numeric + 1 / (n->>1)::numeric + 1 / (n->>2)::numeric;
  up := ((1 / (n->>i)::numeric) / s1 - (1 / (o->>i)::numeric) / s0) * 100;
  dd := ((1 / (n->>1)::numeric) / s1 - (1 / (o->>1)::numeric) / s0) * 100;
  dog := up >= 0.25; drw := dd >= 0.5;
  if not (dog or drw) then return 0; end if;
  st := case when dog and drw then 3 else 2 end;
  recfav := coalesce((p_ctx->>'rec')::int, 0) = case p_side when 'home' then -1 else 1 end;
  if recfav then st := st - 1; end if;
  if abs(p_line) = 0.5 and up >= 4 then return 1; end if;   -- 역배 4%p 이상 몰린 +0.5 = ★ 하나 (테스트, 빼지 않음)
  return greatest(st, 1);
end $$;

create or replace function public.fl_add(p_sport text, p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_strat text, p_market text, p_side text, p_line numeric, p_odds numeric, p_ctx jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare sfx text := case when coalesce(current_setting('fl.open_h', true), '') in ('', '24') then '' else '_' || current_setting('fl.open_h', true) end;
  st int;
begin
  if p_side is null or p_line is null or not (p_odds > 1) then return; end if;
  insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
  values (p_sport, p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'h5', p_strat || sfx, p_market, p_side, p_line, p_odds, p_ctx)
  on conflict (game_id, timing, strategy) do nothing;
  if p_strat = 'fl_s_plus_rule' then
    st := public.fl_plus_stars(p_ctx, p_side, p_line);
    if st > 0 then
      insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
      values (p_sport, p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'h5', 'fl_s_plus_filt' || sfx, p_market, p_side, p_line, p_odds, p_ctx || jsonb_build_object('stars', st))
      on conflict (game_id, timing, strategy) do nothing;
    end if;
  end if;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('fl_s_plus_filt', '축구 역배 플핸 룰 + 확률 필터', 'spread', '사용자 요청 2026-12-10', '룰 + 역배 확률 0.25%p↑ 또는 무 확률 0.5%p↑ (+0.5 역배 4%p↑는 ★ 하나) · ★ = ctx.stars', 311),
 ('fl_s_plus_filt_72', '[72h] 축구 역배 플핸 룰 + 확률 필터', 'spread', '사용자 요청 2026-12-10', '오픈 = 시작 72시간 전 · 룰 + 역배 확률 0.25%p↑ 또는 무 확률 0.5%p↑ (+0.5 역배 4%p↑는 ★ 하나)', 411)
on conflict (key) do update set note = excluded.note;

-- 소급: 예전 룰 베팅에서 필터를 통과한 것 복사 (채점 결과 포함)
insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx, placed_at, result_home, result_away, hit, push, profit, graded_at)
select sport, league, game_id, game_date, start_at, home, away, timing, replace(strategy, 'fl_s_plus_rule', 'fl_s_plus_filt'), market, side, line, odds,
  ctx || jsonb_build_object('stars', public.fl_plus_stars(ctx, side, line)), placed_at, result_home, result_away, hit, push, profit, graded_at
from public.mock_bets where strategy in ('fl_s_plus_rule', 'fl_s_plus_rule_72') and public.fl_plus_stars(ctx, side, line) > 0
on conflict (game_id, timing, strategy) do nothing;

-- 별점 다시 매김 (무 신호 추가 뒤)
update public.mock_bets set ctx = ctx || jsonb_build_object('stars', public.fl_plus_stars(ctx, side, line))
where strategy in ('fl_s_plus_filt', 'fl_s_plus_filt_72');
