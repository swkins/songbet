-- KBL·WKBL 추천 V1 · V2 (2026-12-25 사용자 요청 — 오늘 만든 룰 = V2, 그 전 = V1, 통계는 오늘 경기부터 새로)
--  kr_v2 = 지금 추천(kr_rule_kbl4·kr_rule_wkbl6 줄 복사), kr_v1 = KBL 배당 흐름(처음 받은 피나클 대비 승패 확률 2%p 이상 오른 쪽 핸디, 그 밖은 안 검) · WKBL wkbl_rule 줄 복사
--  같은 시점(시작 4시간 전), timing 'pick', 채점 grade_flow_mock_bets. 예전 키(kr_rule_*·wkbl_rule)는 바탕 줄로 계속 쌓이고 화면(MockBetReport)에서만 숨긴다
insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('kr_v2', 'V2 (지금 추천): 기준점 룰 · 핸디 기본, 정배 승이 나으면 승', 'spread', '사용자 룰', '시작 4시간 전 피나클, 2026-12-25 경기부터', 1),
 ('kr_v1', 'V1 (예전 추천): KBL 배당 흐름 2%p↑ · WKBL 역배 고정 룰', 'spread', '사용자 룰', '시작 4시간 전 피나클, 2026-12-25 경기부터. KBL은 흐름이 2%p 넘은 경기만', 2)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

create or replace function public.kr_ver_place(p_id bigint) returns int language plpgsql security definer set search_path = public as $$
declare b record; m0 record; m1 record; s0 record; s1 record; d numeric; sd text; l numeric; bl numeric; od numeric; n int;
begin
  select * into b from mock_bets where id = p_id and strategy in ('kr_rule_kbl4', 'kr_rule_wkbl6', 'wkbl_rule', 'kr_rule_kbl3') and game_date >= date '2026-12-25';
  if not found then return 0; end if;
  if b.strategy <> 'kr_rule_kbl3' then
    insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
    values (b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', case when b.strategy = 'wkbl_rule' then 'kr_v1' else 'kr_v2' end, b.market, b.side, b.line, b.odds, b.placed_at, b.ctx)
    on conflict (game_id, timing, strategy) do nothing;
    get diagnostics n = row_count; return n;
  end if;
  -- V1 KBL = 배당 흐름
  select line into s0 from odds_lines where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at order by fetched_at limit 1;
  select line, home_odds, away_odds into s1 from odds_lines where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  if s1.line is null then return 0; end if;
  select home_odds h, away_odds a into m0 from odds_snapshots where game_id = b.game_id and source = 'pinnacle' and fetched_at <= b.placed_at and home_odds > 1 and away_odds > 1 order by fetched_at limit 1;
  select home_odds h, away_odds a into m1 from odds_snapshots where game_id = b.game_id and source = 'pinnacle' and fetched_at <= b.placed_at and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  d := case when m1.h is not null then 100 * (m1.a / (m1.h + m1.a) - m0.a / (m0.h + m0.a)) else (s0.line - s1.line) * 3 end;
  if abs(d) < 2 then return 0; end if;
  sd := case when d > 0 then 'home' else 'away' end;
  l := case when sd = 'home' then s1.line else -s1.line end;
  bl := case when l = trunc(l) then l + 0.5 else l end;
  od := case when sd = 'home' then s1.home_odds else s1.away_odds end;
  od := 1 / (1 / od + (bl - l) * 2 * 0.0175);
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values (b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'kr_v1', 'spread', sd, case when sd = 'home' then bl else -bl end, round(od, 2), b.placed_at,
    jsonb_build_object('flow_pp', round(d, 1), 'pin_line', s1.line, 'odds_est', bl <> l))
  on conflict (game_id, timing, strategy) do nothing;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.kr_ver_place(bigint) from public, anon, authenticated;
create or replace function public.kr_ver_copy() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.kr_ver_place(new.id); return null; end $$;
revoke all on function public.kr_ver_copy() from public, anon, authenticated;
create or replace trigger mock_bets_kr_ver after insert on public.mock_bets for each row when (new.strategy in ('kr_rule_kbl4', 'kr_rule_wkbl6', 'wkbl_rule', 'kr_rule_kbl3')) execute function public.kr_ver_copy();
-- 오늘(12/25) 이미 걸린 아직 시작 전 경기
select sum(public.kr_ver_place(id)) from mock_bets where strategy in ('kr_rule_kbl4', 'kr_rule_wkbl6', 'wkbl_rule', 'kr_rule_kbl3') and game_date >= date '2026-12-25';
