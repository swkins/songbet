-- 축구 배당 구간별 모의베팅 (2026-12-22 사용자 요청 — 추천은 흐름 없이 구간으로만, 흐름 모의베팅은 그대로 계속)
-- 시점 h5(시작 5시간 전), 그때까지 받은 피나클 마지막 배당. 흐름은 전혀 안 봄.
--   fl_s_zn_all            : 화면 추천과 같음 — 역배 플핸 정배 1.80↑ +0.5 · 1.45~1.79 +1.5 · 1.10~1.29 +2.5 (1.30~1.44는 정배 승 추천이라 뺌)
--   fl_s_zn_p05|p15|p25    : 핸디별 전체 (1.80↑ · 1.40~1.79 · 1.10~1.39)
--   fl_s_zn_p05_180 …      : 정배 배당 구간별
--   fl_s_zn_w_130|145|160  : 정배 승 1.30~1.44 · 1.45~1.59 · 1.60~1.79
--   fl_s_zn_o_130|145|165  : 2.5 오버 1.30~1.44 · 1.45~1.64 · 1.65~1.84
create or replace function public.fl_place_soccer_zone(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  mid bigint; m record; t record; s record; n0 int; n1 int; ctx jsonb; fav text; dog text; f numeric; l numeric; hl numeric; b text; k text; po numeric;
begin
  select matchup_id into mid from public.pin_matchups where game_id = p_gid order by last_seen desc limit 1;
  if mid is null then return 0; end if;
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'h5';
  select p1, p2, p3 into m from public.pin_odds where matchup_id = mid and market = 'ml' and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at desc limit 1;
  if m is null then return 0; end if;
  select p1, p3 into t from public.pin_odds where matchup_id = mid and market = 'total' and line = 2.5 and fetched_at <= p_asof and p1 > 1 and p3 > 1 order by fetched_at desc limit 1;
  fav := case when m.p1 <= m.p3 then 'home' else 'away' end;
  dog := case fav when 'home' then 'away' else 'home' end;
  f := least(m.p1, m.p3);
  ctx := jsonb_build_object('asof', p_asof, 'zone', true, 'fav', fav, 'fav_odds', f, 'ml', jsonb_build_array(m.p1, m.p2, m.p3), 'over', t.p1, 'under', t.p3);
  l := case when f >= 1.8 then 0.5 when f >= 1.4 then 1.5 when f >= 1.1 then 2.5 end;
  if l is not null then
    hl := case dog when 'home' then l else -l end;   -- 홈 기준 핸디
    select p1, p3 into s from public.pin_odds where matchup_id = mid and market = 'spread' and line = hl and fetched_at <= p_asof and p1 > 1 and p3 > 1 order by fetched_at desc limit 1;
    po := case dog when 'home' then s.p1 else s.p3 end;
    if po is not null then
      b := case when f >= 2.6 then '260' when f >= 2.4 then '240' when f >= 2.2 then '220' when f >= 2.0 then '200' when f >= 1.8 then '180'
                else (floor(f * 10) * 10)::int::text end;
      for k in select x from unnest(array[
          case when f < 1.30 or f >= 1.45 then 'fl_s_zn_all' end,
          'fl_s_zn_p' || replace(l::text, '.', ''),
          'fl_s_zn_p' || replace(l::text, '.', '') || '_' || b]) x where x is not null loop
        perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, k, 'spread', dog, hl, po,
          ctx || jsonb_build_object('fair', round((1 / po) / (1 / s.p1 + 1 / s.p3), 4)));
      end loop;
    end if;
  end if;
  if f >= 1.30 and f < 1.80 then
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away,
      'fl_s_zn_w_' || case when f < 1.45 then '130' when f < 1.60 then '145' else '160' end, 'spread', fav, case fav when 'home' then -0.5 else 0.5 end, f, ctx);
  end if;
  if t.p1 >= 1.30 and t.p1 < 1.85 then
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away,
      'fl_s_zn_o_' || case when t.p1 < 1.45 then '130' when t.p1 < 1.65 then '145' else '165' end, 'total', 'over', 2.5, t.p1, ctx);
  end if;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'h5';
  return n1 - n0;
end $$;

-- run_flow_mock_bets: 24h 판에서 한 번만 (구간은 오픈과 상관없음) — 정의를 읽어 한 줄만 끼운다
do $do$
declare d text := pg_get_functiondef('public.run_flow_mock_bets(interval)'::regprocedure); a text := $x$      perform set_config('fl.open_h', '72', true);$x$;
begin
  if position('fl_place_soccer_zone' in d) = 0 then
    execute replace(d, a, $x$      n := n + public.fl_place_soccer_zone(g.league, g.gid, g.st, g.home, g.away, asof);
$x$ || a);
  end if;
end $do$;

insert into public.mock_strategies (key, label, market, source, note, sort)
select k, l, mk, '사용자 요청 2026-12-22', n, o from (values
  ('fl_s_zn_all', '구간 추천: 역배 플핸 전체 (화면 추천과 같음)', 'spread', '정배 1.80↑ +0.5 · 1.45~1.79 +1.5 · 1.10~1.29 +2.5, 흐름 안 봄', 500),
  ('fl_s_zn_p05', '역배 +0.5 전체 (정배 1.80↑)', 'spread', '흐름 안 봄', 510),
  ('fl_s_zn_p05_180', '역배 +0.5 · 정배 1.80~1.99', 'spread', '흐름 안 봄', 511),
  ('fl_s_zn_p05_200', '역배 +0.5 · 정배 2.00~2.19', 'spread', '흐름 안 봄', 512),
  ('fl_s_zn_p05_220', '역배 +0.5 · 정배 2.20~2.39', 'spread', '흐름 안 봄', 513),
  ('fl_s_zn_p05_240', '역배 +0.5 · 정배 2.40~2.59', 'spread', '흐름 안 봄', 514),
  ('fl_s_zn_p05_260', '역배 +0.5 · 정배 2.60↑', 'spread', '흐름 안 봄', 515),
  ('fl_s_zn_p15', '역배 +1.5 전체 (정배 1.40~1.79)', 'spread', '흐름 안 봄', 520),
  ('fl_s_zn_p15_140', '역배 +1.5 · 정배 1.40~1.49', 'spread', '흐름 안 봄', 521),
  ('fl_s_zn_p15_150', '역배 +1.5 · 정배 1.50~1.59', 'spread', '흐름 안 봄', 522),
  ('fl_s_zn_p15_160', '역배 +1.5 · 정배 1.60~1.69', 'spread', '흐름 안 봄', 523),
  ('fl_s_zn_p15_170', '역배 +1.5 · 정배 1.70~1.79', 'spread', '흐름 안 봄', 524),
  ('fl_s_zn_p25', '역배 +2.5 전체 (정배 1.10~1.39)', 'spread', '흐름 안 봄', 530),
  ('fl_s_zn_p25_110', '역배 +2.5 · 정배 1.10~1.19', 'spread', '흐름 안 봄', 531),
  ('fl_s_zn_p25_120', '역배 +2.5 · 정배 1.20~1.29', 'spread', '흐름 안 봄', 532),
  ('fl_s_zn_p25_130', '역배 +2.5 · 정배 1.30~1.39', 'spread', '흐름 안 봄', 533),
  ('fl_s_zn_w_130', '정배 승 · 1.30~1.44', 'spread', '흐름 안 봄', 540),
  ('fl_s_zn_w_145', '정배 승 · 1.45~1.59', 'spread', '흐름 안 봄', 541),
  ('fl_s_zn_w_160', '정배 승 · 1.60~1.79', 'spread', '흐름 안 봄', 542),
  ('fl_s_zn_o_130', '2.5 오버 · 1.30~1.44', 'total', '흐름 안 봄', 550),
  ('fl_s_zn_o_145', '2.5 오버 · 1.45~1.64', 'total', '흐름 안 봄', 551),
  ('fl_s_zn_o_165', '2.5 오버 · 1.65~1.84', 'total', '흐름 안 봄', 552)
) v(k, l, mk, n, o) on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

-- 11/28~ 소급: 이미 채점된 축구 경기 (시작 5시간 전 피나클 배당)
do $do$
declare g record;
begin
  perform set_config('fl.open_h', '24', true);
  for g in select distinct on (game_id) game_id, league, start_at, home, away from public.mock_bets
    where sport = 'soccer' and timing = 'h5' order by game_id, id loop
    perform public.fl_place_soccer_zone(g.league, g.game_id, g.start_at, g.home, g.away, least(now(), g.start_at - interval '5 hours'));
  end loop;
end $do$;
with r as (select distinct on (game_id) game_id, result_home rh, result_away ra from public.mock_bets
    where sport = 'soccer' and result_home is not null and strategy not like 'fl\_s\_zn\_%' order by game_id, graded_at desc),
w as (select b.id, r.rh, r.ra, case b.side when 'over' then r.rh + r.ra > b.line when 'home' then r.rh - r.ra + b.line > 0 else r.ra - r.rh - b.line > 0 end h
    from public.mock_bets b join r using (game_id) where b.strategy like 'fl\_s\_zn\_%' and b.result_home is null)
update public.mock_bets b set result_home = w.rh, result_away = w.ra, hit = w.h, push = false, profit = case when w.h then b.odds - 1 else -1 end, graded_at = now()
from w where w.id = b.id;
