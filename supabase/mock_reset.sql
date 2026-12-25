-- 모의 베팅 결과 통계 초기화 (2026-12-25 사용자 요청): 농구·배구는 2026-12-25 경기부터만 집계 (축구는 전체, NBA v4만 실제로 기록을 시작한 12-23부터 — 그 전은 소급 계산). 기록(mock_bets)은 그대로 남아 있다
-- 시작일을 바꾸면 src/components/MockBetReport.tsx RESET_FROM도 같이
create or replace view public.v_mock_bet_stats as
 select b.strategy, b.timing, b.market, s.label, s.source, s.note, s.sort,
    count(*) filter (where b.graded_at is not null and not coalesce(b.push, false)) as n,
    count(*) filter (where b.hit) as hits,
    count(*) filter (where b.push) as pushes,
    round(sum(b.profit) filter (where b.graded_at is not null), 2) as profit,
    count(*) filter (where b.graded_at is not null and not coalesce(b.push, false) and b.game_date >= (current_date - 7)) as n7,
    count(*) filter (where b.hit and b.game_date >= (current_date - 7)) as hits7,
    count(*) filter (where b.graded_at is null) as pending,
    max(b.game_date) as last_date, b.league, max(b.sport) as sport, coalesce(s.active, true) as active
   from public.mock_bets b left join public.mock_strategies s on s.key = b.strategy
  where b.sport = 'soccer' or b.game_date >= date '2026-12-25' or (b.strategy = 'nba_v4' and b.game_date >= date '2026-12-23')
  group by b.strategy, b.timing, b.market, s.label, s.source, s.note, s.sort, b.league, s.active;
