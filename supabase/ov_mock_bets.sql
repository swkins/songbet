-- 오버롤 모의베팅 (2026-12-22 사용자 요청 — KBL·WKBL·V리그 남녀, 실제 추천에는 안 씀)
-- 매시 25분 snapshot-predictions mode 'ov'가 시작 3시간 40분~4시간 40분 전 경기의 팀 오버롤(결장 확률 반영)을 ov_snapshots에 한 번 저장
-- → run_ov_mock (10분마다)이 그때 피나클 배당으로 mock_bets에 (timing 'ovb'). 배당이 아직 없으면 시작 1시간 전까지 기다린다.
-- 방법: 일반승 / 핸디, 전 경기 / 차 2점 이상, 박빙, 정배일 때, 역배일 때 플핸, 배당 흐름(0.5%p 이상)과 같은 쪽 / 반대쪽. 채점 = grade_flow_mock_bets
create table if not exists public.ov_snapshots (
  game_id text primary key, sport text not null, league text not null, game_date date not null, start_at timestamptz not null,
  home text, away text, home_ov numeric, away_ov numeric, diff numeric, created_at timestamptz not null default now());
alter table public.ov_snapshots enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'ov_snapshots' and policyname = 'ov_snapshots_read') then
    create policy ov_snapshots_read on public.ov_snapshots for select using (true);
  end if;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('ovb_ml','오버롤 높은 팀 일반승 (전 경기)','spread','사용자 요청 2026-12-22','',301),
 ('ovb_ml2','오버롤 차 2점↑ → 높은 팀 일반승','spread','사용자 요청 2026-12-22','',302),
 ('ovb_tight','박빙(정배 1.60↑) → 오버롤 높은 팀 일반승','spread','사용자 요청 2026-12-22','',303),
 ('ovb_fav','오버롤 높은 팀이 정배 → 정배 일반승','spread','사용자 요청 2026-12-22','배당 1.30 이상만',304),
 ('ovb_hc','오버롤 높은 팀 핸디 (전 경기)','spread','사용자 요청 2026-12-22','정배면 마핸 · 역배면 플핸',305),
 ('ovb_hc2','오버롤 차 2점↑ → 높은 팀 핸디','spread','사용자 요청 2026-12-22','',306),
 ('ovb_dog','오버롤 높은 팀이 역배 → 역배 플핸','spread','사용자 요청 2026-12-22','',307),
 ('ovb_flow','오버롤 & 배당 흐름 같은 쪽 → 그 팀 핸디','spread','사용자 요청 2026-12-22','흐름 = 승패 확률 0.5%p 이상',308),
 ('ovb_xflow','오버롤 & 배당 흐름 반대 → 오버롤 쪽 핸디','spread','사용자 요청 2026-12-22','흐름 = 승패 확률 0.5%p 이상',309)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

create or replace function public.run_ov_mock() returns int
language plpgsql security definer set search_path = public as $$
declare g record; s record; m0 record; m1 record; dp numeric; side text; hh boolean; ml numeric; hc numeric; own numeric; ctx jsonb; n int := 0; c int;
begin
  for g in select * from public.ov_snapshots o where o.start_at > now() + interval '1 hour' and o.diff <> 0
           and not exists (select 1 from public.mock_bets b where b.game_id = o.game_id and b.timing = 'ovb') loop
    select line, home_odds h, away_odds a, fetched_at into s from public.odds_lines where game_id = g.game_id and source = 'pinnacle' and market = 'spread' and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
    select home_odds h, away_odds a into m1 from public.odds_snapshots where game_id = g.game_id and source = 'pinnacle' and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
    select home_odds h, away_odds a into m0 from public.odds_snapshots where game_id = g.game_id and source = 'pinnacle' and home_odds > 1 and away_odds > 1 order by fetched_at limit 1;
    if s.line is null or m1.h is null then continue; end if;
    dp := public.fl_nv(m1.h, m1.a) - public.fl_nv(m0.h, m0.a);
    hh := g.diff > 0; side := case when hh then 'home' else 'away' end;
    ml := case when hh then m1.h else m1.a end; hc := case when hh then s.h else s.a end; own := case when hh then s.line else -s.line end;
    ctx := jsonb_build_object('ov_at', g.created_at, 'line_at', s.fetched_at, 'home_ov', g.home_ov, 'away_ov', g.away_ov, 'diff', g.diff, 'flow', round(dp, 4), 'line', s.line, 'ml', jsonb_build_array(m1.h, m1.a));
    insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
    select g.sport, g.league, g.game_id, g.game_date, g.start_at, g.home, g.away, 'ovb', x.k, 'spread', side,
      -- 일반승 = 농구 0 · 배구 0 (무승부 없음)
      case when x.w then 0 else s.line end, case when x.w then ml else hc end, ctx
    from (values ('ovb_ml', true, true), ('ovb_ml2', true, abs(g.diff) >= 2), ('ovb_tight', true, least(m1.h, m1.a) >= 1.60),
      ('ovb_fav', true, ml = least(m1.h, m1.a) and ml >= 1.30), ('ovb_hc', false, true), ('ovb_hc2', false, abs(g.diff) >= 2), ('ovb_dog', false, own > 0),
      ('ovb_flow', false, abs(dp) >= 0.005 and (dp > 0) = hh), ('ovb_xflow', false, abs(dp) >= 0.005 and (dp > 0) <> hh)) x(k, w, ok) where x.ok
    on conflict (game_id, timing, strategy) do nothing;
    get diagnostics c = row_count; n := n + c;
  end loop;
  return n;
end $$;

-- 채점 함수에 timing 'ovb' 추가
do $$ declare d text := pg_get_functiondef('public.grade_flow_mock_bets()'::regprocedure); begin
  if position('''ovb''' in d) = 0 then execute replace(d, '''cba'', ''lead''', '''cba'', ''lead'', ''ovb'''); end if;
end $$;

select cron.schedule('ov-snapshot', '25 * * * *', $$select public.run_snapshot_predictions('ov')$$);
select cron.schedule('mock-ov', '6-59/10 * * * *', $$select public.run_ov_mock()$$);
