-- 축구 베팅 시각 비교 모의베팅 (2026-12-21 사용자 요청 — 지금 룰대로 시작 1~24시간 전 매시간, 오늘부터)
-- Supabase 함수 soccer-lead-mock (src/lib/flowSignal.ts plusPick·favWinPick·favSteamPick을 묶음), pg_cron 'soccer-lead-mock' 10분마다.
-- strategy 'soc_lead_<fw|plus|fs|all>_<01~24>', timing 'lead', 채점 grade_flow_mock_bets (timing 'lead' — nba_lead_mock.sql).
insert into public.mock_strategies (key, label, market, source, note, sort)
select 'soc_lead_' || r.k || '_' || lpad(h::text, 2, '0'), r.lb || ' · 시작 ' || h || '시간 전', 'spread', 'pinnacle',
       r.nt, 800 + r.o * 30 + h
from generate_series(1, 24) h,
     (values ('all', '축구 지금 룰 (하나만)', '정배 승 → 역배 플핸 → 역배 핸디 순으로 하나', 0),
             ('fw', '축구 롤링 정배 승', '피나클 정배 1.30~1.44 (사이트 최소 배당 조건은 모의에선 안 봄)', 1),
             ('plus', '축구 역배 플핸', '정배 그대로·↑ & 역배 그대로·↓ — 피나클 그 핸디 배당 (없으면 1.91)', 2),
             ('fs', '축구 정배 쪽 돈 → 역배 핸디', '흐름 2%p+ 반대쪽 주력 핸디 플러스', 3)) r(k, lb, nt, o)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

create or replace function public.run_soccer_lead_mock(p jsonb default '{}'::jsonb)
returns bigint language sql security definer set search_path to 'public', 'net' as $$
  select net.http_post(url := 'https://rgxjwfsmevfwmivsziyq.supabase.co/functions/v1/soccer-lead-mock',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJneGp3ZnNtZXZmd21pdnN6aXlxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEzODIzOTUsImV4cCI6MjA5Njk1ODM5NX0.8eD0N5CLCBoDSrlg0nz3Q2JmOYthHepJlTptHCMYetw"}'::jsonb,
    body := p, timeout_milliseconds := 60000) $$;

select cron.schedule('soccer-lead-mock', '2-59/10 * * * *', $$select public.run_soccer_lead_mock()$$);

-- 시간대별 성적 (NBA·축구): select * from v_lead_stats order by rule, lead_h;
create or replace view public.v_lead_stats as
select case when strategy like 'nba_lead_%' then 'nba' else split_part(strategy, '_', 3) end rule,
       right(strategy, 2)::int lead_h, count(*) filter (where graded_at is not null and not coalesce(push, false)) n,
       count(*) filter (where hit) hits, round(sum(profit) filter (where graded_at is not null), 2) profit,
       round(100.0 * sum(profit) filter (where graded_at is not null) / nullif(count(*) filter (where graded_at is not null), 0), 1) roi,
       count(*) filter (where graded_at is null) pending
from public.mock_bets where timing = 'lead'
group by 1, 2;
