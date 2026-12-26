-- 축구 지금 추천 네 가지를 '사이트 최소 배당에 걸었다'고 보고 모의베팅 (2026-12-26 사용자 요청): 정배 승 · 2.5 오버 · 역배 +1.5 · 역배 +2.5 (+0.5는 추천에서 뺌).
-- 화면 src/lib/flowSignal.ts favWinPick·o25Pick·dogPick과 같은 계산 — 고치면 여기도. 시작 5시간 전(timing 'h5'), 기준 배당 Bet365(없으면 피나클, soc_odds), 2.5 오버 오픈 = 시작 72시간 전, 소급 없음.
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('fl_s_min_w',   '정배 승 (1.30~1.44)',            'spread', 'bet365', '배당 = 사이트 최소 배당 (기준 × 0.98, 최소 1.30)', 480, true),
 ('fl_s_min_o25', '2.5 오버 (1.30~1.57 · 확률 2%p↑)', 'total',  'bet365', '배당 = 사이트 최소 배당 (4%p↑ × 0.97 · 2~4%p 그대로, 최소 1.30)', 481, true),
 ('fl_s_min_p15', '역배 +1.5 (정배 1.45~1.79)',      'spread', 'bet365', '배당 = 사이트 최소 배당 (0.98 ÷ 과거 적중률 식, 최소 1.30)', 482, true),
 ('fl_s_min_p25', '역배 +2.5 (정배 1.10~1.29)',      'spread', 'bet365', '배당 = 사이트 최소 배당 (0.98 ÷ 과거 적중률 식, 최소 1.30)', 483, true),
 ('fl_s_min_out', '필터로 뺀 플핸 (비교용)', 'spread', 'bet365', '2.5 오버 1.40 미만 · +1.5 정배 1.65~1.79 & 2.5 오버 1.70~1.89 · +1.5 챔피언스리그·터키 · +2.5 분데스리가·프리메이라리가 — 추천 안 함, 필터가 맞았는지 확인', 484, true)
on conflict (key) do update set label = excluded.label, source = excluded.source, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = '역배 플핸 전체 (+0.5 포함, 2026-12-26까지 추천)' where key = 'fl_s_zn_all';
update public.mock_strategies set label = replace(label, ' (지금 추천)', '') where key like 'fl_s_o25_up2%';

create or replace function public.fl_place_soccer_min(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz) returns integer language plpgsql security definer set search_path to 'public' as $$
declare mid bigint; m record; t record; t0 record; f numeric; fav text; dog text; l numeric; p numeric; dt numeric; o numeric; sk text; n int := 0; ctx jsonb;
  bt timestamptz := least(p_start - interval '72 hours', p_asof); ot timestamptz;
begin
  select matchup_id into mid from public.soc_matchups where game_id = p_gid order by last_seen desc limit 1;
  if mid is null then return 0; end if;
  select p1, p2, p3 into m from public.soc_odds where matchup_id = mid and market = 'ml' and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at desc limit 1;
  select p1, p3 into t from public.soc_odds where matchup_id = mid and market = 'total' and line = 2.5 and fetched_at <= p_asof and p1 > 1 and p3 > 1 order by fetched_at desc limit 1;
  if m.p1 is not null then
    fav := case when m.p1 <= m.p3 then 'home' else 'away' end; dog := case fav when 'home' then 'away' else 'home' end; f := least(m.p1, m.p3);
    ctx := jsonb_build_object('asof', p_asof, 'fav_odds', f, 'ml', jsonb_build_array(m.p1, m.p2, m.p3), 'over', t.p1, 'under', t.p3, 'src', case when mid < 0 then 'bet365' else 'pinnacle' end);
    if f >= 1.30 and f < 1.45 then
      perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_min_w', 'spread', fav, case fav when 'home' then -0.5 else 0.5 end, greatest(1.30, ceil(f * 98) / 100), ctx); n := n + 1;
    else
      l := case when f >= 1.45 and f < 1.80 then 1.5 when f >= 1.10 and f < 1.30 then 2.5 end;
      if l is not null and t.p1 is not null then
        p := case l when 1.5 then 1.4389 else 1.6138 end - case l when 1.5 then 1.0047 else 1.0107 end * (1 / f) / (1 / m.p1 + 1 / m.p2 + 1 / m.p3)
           - case l when 1.5 then 0.3465 else 0.2702 end * (1 / t.p1) / (1 / t.p1 + 1 / t.p3);
        sk := case when t.p1 < 1.395 then 'goals' when l = 1.5 and f >= 1.65 and t.p1 >= 1.695 and t.p1 < 1.895 then 'mid' when (l = 1.5 and p_league in ('챔피언스리그', '터키')) or (l = 2.5 and p_league in ('분데스리가', '프리메이라리가')) then 'league' end; -- 화면 dogSkip과 같음
        perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, case when sk is not null then 'fl_s_min_out' when l = 1.5 then 'fl_s_min_p15' else 'fl_s_min_p25' end, 'spread', dog, case dog when 'home' then l else -l end,
          greatest(1.30, ceil(98 / p) / 100), ctx || jsonb_build_object('fair', round(p, 4), 'skip', sk)); n := n + 1;
      end if;
    end if;
  end if;
  if t.p1 >= 1.30 and t.p1 <= 1.575 then
    ot := coalesce((select max(fetched_at) from public.soc_odds where matchup_id = mid and market = 'total' and line = 2.5 and p1 > 1 and p3 > 1 and fetched_at <= bt),
                   (select min(fetched_at) from public.soc_odds where matchup_id = mid and market = 'total' and line = 2.5 and p1 > 1 and p3 > 1 and fetched_at <= p_asof));
    select p1, p3 into t0 from public.soc_odds where matchup_id = mid and market = 'total' and line = 2.5 and fetched_at >= ot and p1 > 1 and p3 > 1 order by fetched_at limit 1;
    dt := public.fl_nv(t.p1, t.p3) - public.fl_nv(t0.p1, t0.p3);
    if dt >= 0.02 then
      o := greatest(1.30, ceil(t.p1 * case when dt >= 0.04 then 97 else 100 end) / 100);
      perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_min_o25', 'total', 'over', 2.5, o,
        jsonb_build_object('asof', p_asof, 'dt', round(dt, 4), 'over_open', t0.p1, 'over_now', t.p1, 'stars', case when dt >= 0.04 then 2 else 1 end, 'src', case when mid < 0 then 'bet365' else 'pinnacle' end)); n := n + 1;
    end if;
  end if;
  return n;
end $$;
-- run_flow_mock_bets가 구간 모의베팅 바로 뒤에 같이 부름
do $do$ declare d text; z text := 'n := n + public.fl_place_soccer_zone(g.league, g.gid, g.st, g.home, g.away, asof);'; begin
  d := pg_get_functiondef('public.run_flow_mock_bets'::regproc);
  if position('fl_place_soccer_min' in d) = 0 then execute replace(d, z, z || E'\n      ' || replace(z, 'soccer_zone', 'soccer_min')); end if;
end $do$;
