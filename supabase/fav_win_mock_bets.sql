-- ※ fl_place_soccer_fw·fl_s_fw_rule은 fav_win_v2_mock_bets.sql이 바꿨다 (2026-12-10 v2). 이 파일의 함수는 예전 판.
-- 축구 롤링 정배 승 모의베팅 (2026-12-10 사용자 요청) — 지금 정배 1.30~1.59, 정배 승무패 확률(마진 뺀 비례) 오픈 → 5시간 전 변화로
--   fl_s_fw_rule      : 2~4%p ↑ (화면 추천과 같음, 무 확률 1%p↓ ★★ → ctx.stars)
--   넓힌 구간 비교    : fl_s_fw_w1_5 (1~5%p) · fl_s_fw_w1_4 · fl_s_fw_w15_45 (1.5~4.5) · fl_s_fw_w2_5
--   1%p 칸            : fl_s_fw_b_n (내림) · b_0 (0~1) · b_1 · b_2 · b_3 · b_4 · b_5 (5~6) · b_6 (6%p↑)
--   정배 승 = 홈 기준 line ∓0.5 + 승무패 정배 배당 (무 = 실패). 24h·[72h] 판 둘 다 (run_flow_mock_bets), 11/28~ 소급. 화면 계산 = src/lib/flowSignal.ts favWinPick
create or replace function public.fl_place_soccer_fw(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  mid bigint; a0 record; a1 record; n0 int; n1 int; ctx jsonb; fav text; fo1 numeric; up numeric; dd numeric; fl numeric; k text; st int;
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
  st := case when dd >= 1 then 2 else 1 end;
  ctx := jsonb_build_object('asof', p_asof, 'open_h', oh, 'fav', fav, 'fav_up', round(up, 2), 'draw_dn', round(dd, 2),
    'ml', jsonb_build_array(a1.p1, a1.p2, a1.p3), 'ml_open', jsonb_build_array(a0.p1, a0.p2, a0.p3));
  fl := case fav when 'home' then -0.5 else 0.5 end;
  for k in select x from unnest(array[
      case when up >= 2 and up < 4 then 'fl_s_fw_rule' end,
      case when up >= 1 and up < 5 then 'fl_s_fw_w1_5' end,
      case when up >= 1 and up < 4 then 'fl_s_fw_w1_4' end,
      case when up >= 1.5 and up < 4.5 then 'fl_s_fw_w15_45' end,
      case when up >= 2 and up < 5 then 'fl_s_fw_w2_5' end,
      'fl_s_fw_b_' || case when up < 0 then 'n' when up >= 6 then '6' else floor(up)::int::text end]) x where x is not null loop
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, k, 'spread', fav, fl, fo1, ctx || jsonb_build_object('stars', st));
  end loop;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'h5';
  return n1 - n0;
end $$;

create or replace function public.run_flow_mock_bets(p_back interval default null) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare g record; n int := 0; asof timestamptz;
begin
  for g in
    select distinct on (x->>'id') s.sport, s.league, x->>'id' gid, (x->>'start')::timestamptz st, x->'home'->>'name' home, x->'away'->>'name' away
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.sport in ('soccer', 'basketball', 'volleyball') and coalesce(x->>'start', '') <> ''
      and case when p_back is null then (x->>'start')::timestamptz > now() + interval '4 hours' and (x->>'start')::timestamptz <= now() + interval '5 hours'
               else (x->>'start')::timestamptz > now() - p_back and (x->>'start')::timestamptz <= now() + interval '5 hours' end
      and not exists (select 1 from public.mock_bets b where b.game_id = x->>'id' and b.timing = 'h5' and (s.sport <> 'soccer' or b.strategy like 'fl\_%\_72'))
    order by x->>'id', s.game_date desc
  loop
    asof := case when p_back is null then now() else least(now(), g.st - interval '5 hours') end;
    if g.sport = 'soccer' then
      perform set_config('fl.open_h', '24', true);
      n := n + public.fl_place_soccer(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_fav(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_o25(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_sg(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_fw(g.league, g.gid, g.st, g.home, g.away, asof);
      perform set_config('fl.open_h', '72', true);
      n := n + public.fl_place_soccer(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_fav(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_o25(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_sg(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_fw(g.league, g.gid, g.st, g.home, g.away, asof);
      perform set_config('fl.open_h', '24', true);
    else n := n + public.fl_place_lines(g.sport, g.league, g.gid, g.st, g.home, g.away, asof); end if;
  end loop;
  return n;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort)
select k || s, case when s = '' then '' else '[72h] ' end || l, 'spread', '사용자 요청 2026-12-10', n || case when s = '' then '' else ' · 오픈 = 시작 72시간 전' end, o + case when s = '' then 0 else 100 end
from (values
  ('fl_s_fw_rule', '롤링 정배 승 (정배 1.30~1.44 · 정배 확률 0~5%p↑)', '화면 추천과 같음 · 2~4%p ★★ = ctx.stars', 360),
  ('fl_s_fw_w1_5', '정배 1.30~1.59 승 · 1~5%p↑', '넓힌 구간', 361),
  ('fl_s_fw_w1_4', '정배 1.30~1.59 승 · 1~4%p↑', '넓힌 구간', 362),
  ('fl_s_fw_w15_45', '정배 1.30~1.59 승 · 1.5~4.5%p↑', '넓힌 구간', 363),
  ('fl_s_fw_w2_5', '정배 1.30~1.59 승 · 2~5%p↑', '넓힌 구간', 364),
  ('fl_s_fw_b_n', '정배 1.30~1.59 승 · 정배 확률 ↓', '1%p 칸', 370),
  ('fl_s_fw_b_0', '정배 1.30~1.59 승 · 0~1%p↑', '1%p 칸', 371),
  ('fl_s_fw_b_1', '정배 1.30~1.59 승 · 1~2%p↑', '1%p 칸', 372),
  ('fl_s_fw_b_2', '정배 1.30~1.59 승 · 2~3%p↑', '1%p 칸', 373),
  ('fl_s_fw_b_3', '정배 1.30~1.59 승 · 3~4%p↑', '1%p 칸', 374),
  ('fl_s_fw_b_4', '정배 1.30~1.59 승 · 4~5%p↑', '1%p 칸', 375),
  ('fl_s_fw_b_5', '정배 1.30~1.59 승 · 5~6%p↑', '1%p 칸', 376),
  ('fl_s_fw_b_6', '정배 1.30~1.59 승 · 6%p↑', '1%p 칸', 377)
) v(k, l, n, o) cross join (values (''), ('_72')) s(s)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;
