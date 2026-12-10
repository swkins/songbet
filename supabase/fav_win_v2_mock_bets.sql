-- 축구 롤링 정배 승 v2 (2026-12-10 사용자 결정) — 추천 = 정배 1.30~1.44 & 정배 확률 오픈 대비 0~5%p↑ ★, 2~4%p ★★ (무 조건 없음)
-- 뺀 것은 모의베팅으로 계속:
--   fl_s_fw_old   : 예전 룰 (1.30~1.59 · 2~4%p↑, 무 1%p↓ ★★) — 예전 fl_s_fw_rule 줄을 이 이름으로 옮김
--   fl_s_fw_hi    : 1.45~1.59 · 0~5%p↑ (뺀 배당대)
--   fl_s_fw_draw  : 1.30~1.44 · 2~4%p↑ & 무 1%p↓ (뺀 무 조건)
--   fl_s_fw_rule  : 지금 룰 (ctx.stars)
-- 넓힌 구간·1%p 칸(fl_s_fw_w*·b_*)은 1.30~1.59 그대로. 24h·[72h] 판 둘 다.

update public.mock_bets set strategy = replace(strategy, 'fl_s_fw_rule', 'fl_s_fw_old') where strategy in ('fl_s_fw_rule', 'fl_s_fw_rule_72');

create or replace function public.fl_place_soccer_fw(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  mid bigint; a0 record; a1 record; n0 int; n1 int; ctx jsonb; fav text; fo1 numeric; up numeric; dd numeric; fl numeric; k text; st int; st2 int;
  oh int := coalesce(nullif(current_setting('fl.open_h', true), '')::int, 24);
  bt timestamptz := least(p_start - make_interval(hours => oh), p_asof); oa timestamptz;
begin
  select matchup_id into mid from public.pin_matchups where game_id = p_gid order by last_seen desc limit 1;
  if mid is null then return 0; end if;
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'h5';
  oa := coalesce((select max(fetched_at) from public.pin_odds where matchup_id = mid and market = 'ml' and p1 > 1 and p2 > 1 and p3 > 1 and fetched_at <= bt),
                 (select min(fetched_at) from public.pin_odds where matchup_id = mid and market = 'ml' and p1 > 1 and p2 > 1 and p3 > 1 and fetched_at <= p_asof));
  select p1, p2, p3 into a0 from public.pin_odds where matchup_id = mid and market = 'ml' and fetched_at >= oa and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at limit 1;
  select p1, p2, p3 into a1 from public.pin_odds where matchup_id = mid and market = 'ml' and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at desc limit 1;
  if a1 is null or a0 is null then return 0; end if;
  fav := case when a1.p1 <= a1.p3 then 'home' else 'away' end;
  fo1 := case fav when 'home' then a1.p1 else a1.p3 end;
  if fo1 < 1.30 or fo1 >= 1.60 then return 0; end if;
  up := ((1 / fo1) / (1 / a1.p1 + 1 / a1.p2 + 1 / a1.p3) - (1 / case fav when 'home' then a0.p1 else a0.p3 end) / (1 / a0.p1 + 1 / a0.p2 + 1 / a0.p3)) * 100;
  dd := ((1 / a0.p2) / (1 / a0.p1 + 1 / a0.p2 + 1 / a0.p3) - (1 / a1.p2) / (1 / a1.p1 + 1 / a1.p2 + 1 / a1.p3)) * 100;
  st := case when dd >= 1 then 2 else 1 end;                        -- 예전 룰 별
  st2 := case when up >= 2 and up < 4 then 2 else 1 end;             -- 지금 룰 별
  ctx := jsonb_build_object('asof', p_asof, 'open_h', oh, 'fav', fav, 'fav_up', round(up, 2), 'draw_dn', round(dd, 2),
    'ml', jsonb_build_array(a1.p1, a1.p2, a1.p3), 'ml_open', jsonb_build_array(a0.p1, a0.p2, a0.p3));
  fl := case fav when 'home' then -0.5 else 0.5 end;
  for k in select x from unnest(array[
      case when fo1 < 1.45 and up >= 0 and up < 5 then 'fl_s_fw_rule' end,
      case when up >= 2 and up < 4 then 'fl_s_fw_old' end,
      case when fo1 >= 1.45 and up >= 0 and up < 5 then 'fl_s_fw_hi' end,
      case when fo1 < 1.45 and up >= 2 and up < 4 and dd >= 1 then 'fl_s_fw_draw' end,
      case when up >= 1 and up < 5 then 'fl_s_fw_w1_5' end,
      case when up >= 1 and up < 4 then 'fl_s_fw_w1_4' end,
      case when up >= 1.5 and up < 4.5 then 'fl_s_fw_w15_45' end,
      case when up >= 2 and up < 5 then 'fl_s_fw_w2_5' end,
      'fl_s_fw_b_' || case when up < 0 then 'n' when up >= 6 then '6' else floor(up)::int::text end]) x where x is not null loop
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, k, 'spread', fav, fl, fo1,
      ctx || jsonb_build_object('stars', case when k = 'fl_s_fw_rule' then st2 else st end));
  end loop;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'h5';
  return n1 - n0;
end $$;

-- 11/28~ 소급: 1%p 칸(b_*) 줄에 모든 1.30~1.59 경기가 한 번씩 있으므로 그 줄(같은 배당·결과)로 새 방법 줄을 만든다
insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx,
  result_home, result_away, hit, push, profit, graded_at)
select b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, b.timing, x.k || case when b.strategy like '%\_72' then '_72' else '' end,
  b.market, b.side, b.line, b.odds, b.placed_at, b.ctx || jsonb_build_object('stars', x.st),
  b.result_home, b.result_away, b.hit, b.push, b.profit, b.graded_at
from public.mock_bets b
cross join lateral (values
  (case when b.odds < 1.45 and (b.ctx->>'fav_up')::numeric >= 0 and (b.ctx->>'fav_up')::numeric < 5 then 'fl_s_fw_rule' end,
   case when (b.ctx->>'fav_up')::numeric >= 2 and (b.ctx->>'fav_up')::numeric < 4 then 2 else 1 end),
  (case when b.odds >= 1.45 and (b.ctx->>'fav_up')::numeric >= 0 and (b.ctx->>'fav_up')::numeric < 5 then 'fl_s_fw_hi' end,
   case when (b.ctx->>'draw_dn')::numeric >= 1 then 2 else 1 end),
  (case when b.odds < 1.45 and (b.ctx->>'fav_up')::numeric >= 2 and (b.ctx->>'fav_up')::numeric < 4 and (b.ctx->>'draw_dn')::numeric >= 1 then 'fl_s_fw_draw' end, 2)
) x(k, st)
where b.strategy like 'fl\_s\_fw\_b\_%' and b.timing = 'h5' and x.k is not null
on conflict (game_id, timing, strategy) do nothing;

insert into public.mock_strategies (key, label, market, source, note, sort)
select k || s, case when s = '' then '' else '[72h] ' end || l, 'spread', '사용자 요청 2026-12-10', n || case when s = '' then '' else ' · 오픈 = 시작 72시간 전' end, o + case when s = '' then 0 else 100 end
from (values
  ('fl_s_fw_rule', '롤링 정배 승 (정배 1.30~1.44 · 정배 확률 0~5%p↑)', '화면 추천과 같음 · 2~4%p ★★ = ctx.stars', 360),
  ('fl_s_fw_old', '예전 룰: 정배 1.30~1.59 승 · 2~4%p↑', '무 1%p↓ ★★ = ctx.stars (뺀 것)', 365),
  ('fl_s_fw_hi', '정배 1.45~1.59 승 · 0~5%p↑', '뺀 배당대', 366),
  ('fl_s_fw_draw', '정배 1.30~1.44 승 · 2~4%p↑ & 무 1%p↓', '뺀 무 조건', 367)
) v(k, l, n, o) cross join (values (''), ('_72')) s(s)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;
