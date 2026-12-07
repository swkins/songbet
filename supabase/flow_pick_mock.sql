-- 배당 흐름 추천(실제 추천) 모의베팅 — 2026-12-07 사용자 요청
-- Supabase 함수 flow-pick-mock (src/lib/flowPick.ts nbaFlow를 묶음): NBA 시작 12시간 전·KBL·WKBL 4시간 전 시점 피나클 기록으로 추천을 그대로 mock_bets (timing 'pick', strategy 'flow_pick')
insert into public.mock_strategies (key, label, market, source, note, sort)
values ('flow_pick', '배당 흐름 추천 (실제 추천)', 'spread', '사용자 룰',
        '분석 칸 배당 흐름 추천 그대로 — NBA 시작 12시간 전·KBL·WKBL 4시간 전 피나클 기록, 정수 기준점은 .5로', 1)
on conflict (key) do update set label = excluded.label, note = excluded.note;

create or replace function public.run_flow_pick_mock(p jsonb default '{}'::jsonb)
returns bigint language sql security definer set search_path to 'public', 'net' as $$
  select net.http_post(url := 'https://rgxjwfsmevfwmivsziyq.supabase.co/functions/v1/flow-pick-mock',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJneGp3ZnNtZXZmd21pdnN6aXlxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEzODIzOTUsImV4cCI6MjA5Njk1ODM5NX0.8eD0N5CLCBoDSrlg0nz3Q2JmOYthHepJlTptHCMYetw"}'::jsonb,
    body := p, timeout_milliseconds := 60000) $$;

select cron.schedule('flow-pick-mock', '*/10 * * * *', $$select public.run_flow_pick_mock()$$);
-- 채점: grade_flow_mock_bets()의 timing 목록에 'pick' 추가
-- (grade_flow_mock_bets: where b.timing in ('h5', 'ov', 'pick', 'cba') — 2026-12-07 배포, tier_flow_mock_bets.sql)
