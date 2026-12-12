-- 축구 역배 플핸 · 흐름 모양 모의베팅 (2026-12-12 사용자 요청 — 추천은 그대로, 확인용)
--   대상 = 역배 플핸 룰(fl_s_plus_rule)에 맞는 경기 전부, 오픈 → 베팅 시점 피나클 승무패 역배 배당 흐름 모양으로
--   fl_s_plus_steady = 꾸준히 내려감: 역배 배당이 오픈 위로 한 번도 안 감 & 역배 확률 ~ 시간 상관 0.5↑
--   fl_s_plus_click  = 막판 딸깍: 기록의 절반 이상이 오픈보다 높았고 오픈 이하는 마지막 1~2번뿐
--   (분석 11/28~12/11 129경기: 꾸준히 31건 54.8% vs 피나클 예상 57.5% · 딸깍 7건 85.7% vs 61.6% · 중간에 위로 갔다 옴 82건 65.9% vs 58.0%)
--   fl_add가 fl_s_plus_rule을 넣을 때 같이 넣는다 (24h · [72h] 판 모두, 오픈 = fl.open_h).

create or replace function public.fl_plus_shape(p_gid text, p_start timestamptz, p_side text, p_open_h int, p_asof timestamptz)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with o as (
    select x.fetched_at, case when p_side = 'home' then x.p1 else x.p3 end dodd,
      (case when p_side = 'home' then 1 / x.p1 else 1 / x.p3 end) / (1 / x.p1 + 1 / x.p2 + 1 / x.p3) dp
    from public.pin_matchups pm join public.pin_odds x on x.matchup_id = pm.matchup_id and x.market = 'ml'
    where pm.game_id = p_gid and x.fetched_at <= p_asof and x.fetched_at < p_start
      and x.p1 is not null and x.p2 is not null and x.p3 is not null
  ), op as (
    select fetched_at oat, dodd dodd0 from o
    order by (fetched_at <= p_start - make_interval(hours => p_open_h)) desc,
      case when fetched_at <= p_start - make_interval(hours => p_open_h) then -extract(epoch from fetched_at) else extract(epoch from fetched_at) end
    limit 1
  ), s as (select o.*, op.dodd0 from o, op where o.fetched_at >= op.oat)
  select case when count(*) < 2 then null else jsonb_build_object(
    'shape', case
      when avg((dodd > dodd0)::int) = 0 and coalesce(corr(dp, extract(epoch from fetched_at)), 0) >= 0.5 then 'steady'
      when avg((dodd > dodd0)::int) >= 0.5 and count(*) filter (where dodd <= dodd0) <= 2 then 'click'
      else 'mid' end,
    'above_share', round(avg((dodd > dodd0)::int), 2),
    'below_rows', count(*) filter (where dodd <= dodd0),
    'trend_corr', round(coalesce(corr(dp, extract(epoch from fetched_at)), 0)::numeric, 2),
    'rows', count(*)) end
  from s
$$;

create or replace function public.fl_add(p_sport text, p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_strat text, p_market text, p_side text, p_line numeric, p_odds numeric, p_ctx jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare sfx text := case when coalesce(current_setting('fl.open_h', true), '') in ('', '24') then '' else '_' || current_setting('fl.open_h', true) end;
  st int; u numeric[]; k text; sh jsonb;
begin
  if p_side is null or p_line is null or not (p_odds > 1) then return; end if;
  insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
  values (p_sport, p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'h5', p_strat || sfx, p_market, p_side, p_line, p_odds, p_ctx)
  on conflict (game_id, timing, strategy) do nothing;
  if p_strat <> 'fl_s_plus_rule' then return; end if;
  u := public.fl_plus_ups(p_ctx, p_side);
  sh := public.fl_plus_shape(p_gid, p_start, p_side, coalesce(nullif(current_setting('fl.open_h', true), ''), '24')::int, now());
  for k, st in select x.k, x.st from (values
      ('fl_s_plus_filt', public.fl_plus_stars_t(p_ctx, p_side, p_line, 0.25, 0.5)),
      ('fl_s_plus_sig', public.fl_plus_stars_t(p_ctx, p_side, p_line, 0.5, 1)),
      ('fl_s_pb_dog_' || public.fl_plus_band_dog(u[1]), 9),
      ('fl_s_pb_draw_' || public.fl_plus_band_draw(u[2]), 9),
      (case sh->>'shape' when 'steady' then 'fl_s_plus_steady' when 'click' then 'fl_s_plus_click' end, 9)) x(k, st) where x.k is not null and x.st > 0 loop
    insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
    values (p_sport, p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'h5', k || sfx, p_market, p_side, p_line, p_odds,
      p_ctx || jsonb_build_object('dog_up', round(u[1], 2), 'draw_up', round(u[2], 2)) || case when st < 9 then jsonb_build_object('stars', st) else '{}'::jsonb end
        || case when k like 'fl_s_plus_steady%' or k like 'fl_s_plus_click%' then sh else '{}'::jsonb end)
    on conflict (game_id, timing, strategy) do nothing;
  end loop;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort)
select k || s, case when s = '' then '' else '[72h] ' end || l, 'spread', '사용자 요청 2026-12-12', n || case when s = '' then '' else ' · 오픈 = 시작 72시간 전' end, o + case when s = '' then 0 else 100 end
from (values
  ('fl_s_plus_steady', '역배 플핸 룰 · 꾸준히 내려감', '역배 배당이 오픈 위로 한 번도 안 감 & 하락 추세 뚜렷(상관 0.5↑)', 314),
  ('fl_s_plus_click', '역배 플핸 룰 · 오르다가 막판 딸깍', '기록 절반 이상 오픈보다 높다가 마지막 1~2번만 오픈 이하', 315)
) v(k, l, n, o) cross join (values (''), ('_72')) s(s)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

-- 소급 (11/28~): 그 베팅 시점(소급으로 넣은 줄은 시작 5시간 전)까지의 기록으로 모양을 다시 셈
insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx, placed_at, result_home, result_away, hit, push, profit, graded_at)
select b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, b.timing,
  case sh->>'shape' when 'steady' then 'fl_s_plus_steady' else 'fl_s_plus_click' end || case when b.strategy like '%\_72' then '_72' else '' end,
  b.market, b.side, b.line, b.odds, b.ctx || sh, b.placed_at, b.result_home, b.result_away, b.hit, b.push, b.profit, b.graded_at
from public.mock_bets b
cross join lateral (select public.fl_plus_shape(b.game_id, b.start_at, b.side, case when b.strategy like '%\_72' then 72 else 24 end,
  case when b.placed_at < b.start_at then b.placed_at else b.start_at - interval '5 hours' end) sh) z
where b.strategy in ('fl_s_plus_rule', 'fl_s_plus_rule_72') and sh->>'shape' in ('steady', 'click')
on conflict (game_id, timing, strategy) do nothing;
