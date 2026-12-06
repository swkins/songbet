-- 축구 결과 확인 (2026-12-06 — 일정·결과를 365Scores로 통일하면서).
-- 10분마다: 리그마다 시작 45분이 지났는데 아직 끝나지 않은 경기(종료·연기·중단·취소 아님, 30시간 안)가 있으면
-- collect-soccer를 mode 'results'로 부른다 (365Scores 요청 1번, 피나클은 안 부름). 같은 리그는 9분 안에 다시 안 부름.
-- 경기가 없는 시간엔 요청 0번. 수집 작업(collect-soccer-<코드>)이 꺼진 리그는 건너뜀.
create or replace function public.run_soccer_results()
returns void language plpgsql security definer set search_path to 'public', 'cron', 'net' as $$
declare r record; n int := 0;
begin
  for r in
    select distinct s.league
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.sport = 'soccer'
      and s.game_date between (now() at time zone 'Asia/Seoul')::date - 1 and (now() at time zone 'Asia/Seoul')::date + 1
      and (x->>'start')::timestamptz < now() - interval '45 minutes'
      and (x->>'start')::timestamptz > now() - interval '30 hours'
      and coalesce(x->>'status', '') not in ('종료', '연기', '중단', '취소')
      and exists (select 1 from public.odds_jobs j join cron.job c on c.jobname = j.job where j.league = s.league and c.active)
      and not exists (select 1 from public.odds_fetch_log l where l.league = s.league and l.note->>'s365mode' = 'results' and l.fetched_at > now() - interval '9 minutes')
  loop
    perform net.http_post(
      url := 'https://rgxjwfsmevfwmivsziyq.supabase.co/functions/v1/collect-soccer',
      headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJneGp3ZnNtZXZmd21pdnN6aXlxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEzODIzOTUsImV4cCI6MjA5Njk1ODM5NX0.8eD0N5CLCBoDSrlg0nz3Q2JmOYthHepJlTptHCMYetw"}'::jsonb,
      body := jsonb_build_object('league', r.league, 'mode', 'results'), timeout_milliseconds := 60000);
    n := n + 1;
    exit when n >= 8;  -- 한 번에 많아야 8개 리그 (나머지는 10분 뒤)
  end loop;
end $$;

select cron.schedule('soccer-results', '*/10 * * * *', $$select public.run_soccer_results()$$);
