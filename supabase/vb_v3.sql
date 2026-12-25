-- 배구 추천 V2 (모의 키 vb_v3 — vb_v2는 비교용 '늘 홈 승') (2026-12-25 사용자 요청): 홈 승, 처음 받은 피나클 대비 홈 승률 −2%p 이상이면 원정 승. 정배 1.30 미만이면 없음 — src/lib/vbRule.ts vbV2와 같은 계산
--  금액(ctx.stake): 홈 10,000 · 홈 배당 2.20 이상 5,000 · 원정 7,000. timing 'vb' = 시작 4시간 30분 전, 2026-12-26 경기부터
-- 근거 자료: vb_b365_flow = 365Scores 지난 경기 Bet365 처음(oh·oa)·마감(ch·ca) 승패 배당 (2024-12-25~2026-12-24, 497경기)
create table if not exists public.vb_b365_flow (id bigint primary key, league text, start_at timestamptz, home text, away text, hs int, as_ int, oh numeric, oa numeric, ch numeric, ca numeric);
alter table public.vb_b365_flow enable row level security;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('vb_v3', 'V2 (지금 추천): 홈 승, 홈 배당이 오르면 원정 승', 'spread', '사용자 룰', '피나클 승 배당, 2026-12-26 경기부터', 0),
 ('vb_v2_m15', 'V2 (지금 추천): 정배 1.30 미만 → 정배 -1.5세트', 'spread', '사용자 룰', '1.22~1.29 최소 1.60 · 1.15~1.21 홈 정배만 최소 1.40, 피나클 -1.5 배당(없으면 최소 배당), 2026-12-26 경기부터', 1)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;
update public.mock_strategies set label = '비교용: 늘 홈 승, 정배 1.30 미만 경기는 없음' where key = 'vb_v2';
update public.mock_strategies set label = 'V2 포인트 (지금 추천): 과거 확률 높은 쪽, 전 경기' where key = 'vb_v2_pts';

create or replace function public.vb_place_v3(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql as $$
declare o record; c record; dp numeric; aw boolean; hf boolean; f numeric; mn numeric; od numeric;
begin
  if (p_start at time zone 'Asia/Seoul')::date < date '2026-12-26' then return 0; end if;
  select home_odds h, away_odds a into o from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and fetched_at < p_start and home_odds > 1 and away_odds > 1 order by fetched_at limit 1;
  select home_odds h, away_odds a into c from public.odds_snapshots where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and fetched_at < p_start and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  if c.h is null then return 0; end if;
  if least(c.h, c.a) < 1.30 then
    -- 정배 -1.5세트 (vbRule.ts vbHcap): 1.22~1.29 홈·원정 1.60↑ · 1.15~1.21 홈 정배만 1.40↑. 피나클 -1.5 배당이 최소 배당 미만이면 안 검, 피나클에 -1.5가 없으면 최소 배당에 걸었다고 가정(ctx.odds_src 'min')
    hf := c.h <= c.a; f := least(c.h, c.a);
    mn := case when f >= 1.22 then 1.60 when f >= 1.15 and hf then 1.40 end;
    if mn is null then return 0; end if;
    select case when hf then home_odds else away_odds end into od from public.odds_lines where game_id = p_gid and market = 'spread' and source = 'pinnacle'
      and line = case when hf then -1.5 else 1.5 end and fetched_at <= p_asof and fetched_at < p_start order by fetched_at desc limit 1;
    if od < mn then return 0; end if;
    perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_v2_m15', 'spread', case when hf then 'home' else 'away' end, case when hf then -1.5 else 1.5 end, coalesce(od, mn),
      jsonb_build_object('ml', jsonb_build_array(c.h, c.a), 'min', mn, 'odds_src', case when od is null then 'min' else 'pinnacle' end, 'stake', 5000, 'asof', p_asof));
    return 1;
  end if;
  dp := 100 * (c.a / (c.h + c.a) - o.a / (o.h + o.a)); aw := dp <= -2;
  perform public.vb_add(p_league, p_gid, p_start, p_home, p_away, 'vb_v3', 'spread', case when aw then 'away' else 'home' end, 0, case when aw then c.a else c.h end,
    jsonb_build_object('ml', jsonb_build_array(c.h, c.a), 'ml_open', jsonb_build_array(o.h, o.a), 'dp', round(dp, 2), 'stake', case when aw then 7000 when c.h >= 2.20 then 5000 else 10000 end, 'asof', p_asof));
  return 1;
end $$;

do $$ declare f text := pg_get_functiondef('public.run_vb_mock_bets()'::regprocedure); a text := 'n := n + public.vb_place_v2(g.league, g.gid, g.st, g.home, g.away, now());';
begin
  if f like '%vb_place_v3%' then return; end if;
  if position(a in f) = 0 then raise exception 'run_vb_mock_bets에서 vb_place_v2 줄을 못 찾음'; end if;
  execute replace(f, a, a || E'\n    ' || replace(a, 'v2', 'v3'));
end $$;
