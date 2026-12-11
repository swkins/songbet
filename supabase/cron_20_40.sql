-- 배당 수집 주기 공통 (2026-12-06 사용자 요청): 시작 24시간 안 경기가 있으면 20~40분 랜덤, 없으면 60~120분.
-- 배당은 시작 24시간 전부터만 받으니 (collect-soccer v20·collect-odds v13) 주기도 같은 기준 — 예전엔 축구 '한국 날짜 오늘 경기'만 20~40분이라 새벽 경기가 늦었고, 농구·배구 10~20분은 피나클 403이 잦았다.
-- 차단 직후: 축구 90~120분 · 농구·배구 60~90분 (예전 그대로). 리그마다 따로 랜덤, 축구끼리 1분 안이면 1~4분 미룸 (예전 그대로).

create or replace function public.run_collect_odds(p_league text)
 returns void language plpgsql security definer set search_path to 'public', 'cron', 'net'
as $function$
declare
  j public.odds_jobs; nxt timestamptz; u timestamp; blocked boolean; nxt_game timestamptz; mins int;
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  select * into j from public.odds_jobs where league = p_league;
  if not coalesce((select active from cron.job where jobname = j.job), false) then return; end if;
  perform net.http_post(
    url := 'https://rgxjwfsmevfwmivsziyq.supabase.co/functions/v1/collect-odds',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJneGp3ZnNtZXZmd21pdnN6aXlxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEzODIzOTUsImV4cCI6MjA5Njk1ODM5NX0.8eD0N5CLCBoDSrlg0nz3Q2JmOYthHepJlTptHCMYetw'),
    body := jsonb_build_object('league', p_league), timeout_milliseconds := 60000);
  update public.odds_jobs set last_request_at = now(), deferred = 0 where league = p_league;
  blocked := exists (select 1 from (select status from public.odds_fetch_log where league = p_league order by fetched_at desc limit 1) l where l.status = 'blocked');
  select min((x->>'start')::timestamptz) into nxt_game from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.league = p_league and s.game_date between today and today + 1 and (x->>'start')::timestamptz > now();
  mins := case when blocked then 60 + floor(random() * 31)::int
               when nxt_game is not null and nxt_game <= now() + interval '24 hours' then 20 + floor(random() * 21)::int
               else 60 + floor(random() * 61)::int end;
  nxt := now() + make_interval(mins => mins);
  u := nxt at time zone 'UTC';
  update public.odds_jobs set next_at = nxt where league = p_league;
  perform cron.alter_job((select jobid from cron.job where jobname = j.job), schedule := extract(minute from u)::int || ' ' || extract(hour from u)::int || ' * * *');
end $function$;

create or replace function public.run_collect_soccer(p_league text)
 returns void language plpgsql security definer set search_path to 'public', 'cron', 'net'
as $function$
declare
  j public.odds_jobs; mins int; nxt timestamptz; u timestamp; busy boolean; blocked boolean; nxt_game timestamptz;
  bx_set text[] := array['KBL','WKBL','V리그 남자','V리그 여자'];
  is_bx boolean := p_league = any(bx_set);
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  select * into j from public.odds_jobs where league = p_league;
  if not coalesce((select active from cron.job where jobname = j.job), false) then return; end if;
  perform pg_sleep(5 + random() * 20);
  if is_bx then
    busy := exists (select 1 from public.odds_jobs where league = any(bx_set) and league <> p_league and last_request_at > now() - interval '3 minutes');
  else
    -- 2026-12-11: 축구 리그 53개 — 1분에 1번이면 밀려서(미룸 10번까지) 1분에 2번까지
    busy := (select count(*) from public.odds_jobs where job like 'collect-soccer-%' and not (league = any(bx_set)) and league <> p_league and last_request_at > now() - interval '1 minute') >= 2;
  end if;
  busy := busy or exists (select 1 from cron.job_run_details d join cron.job c on c.jobid = d.jobid
                  where c.jobname = 'update-schedule-random' and d.start_time > now() - interval '2 minutes');
  if busy then
    mins := case when is_bx then 3 + floor(random() * 8)::int else 1 + floor(random() * 4)::int end;
    update public.odds_jobs set deferred = deferred + 1 where league = p_league;
  else
    perform net.http_post(
      url := 'https://rgxjwfsmevfwmivsziyq.supabase.co/functions/v1/collect-soccer',
      headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJneGp3ZnNtZXZmd21pdnN6aXlxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEzODIzOTUsImV4cCI6MjA5Njk1ODM5NX0.8eD0N5CLCBoDSrlg0nz3Q2JmOYthHepJlTptHCMYetw"}'::jsonb,
      body := jsonb_build_object('league', p_league), timeout_milliseconds := 60000);
    blocked := exists (select 1 from (select status from public.odds_fetch_log where league = p_league order by fetched_at desc limit 1) l where l.status = 'blocked');
    select min((x->>'start')::timestamptz) into nxt_game from public.game_schedules s, jsonb_array_elements(s.games) x
      where s.league = p_league and s.game_date between today and today + 1 and (x->>'start')::timestamptz > now();
    mins := case when blocked then 90 + floor(random() * 31)::int
                 when nxt_game is not null and nxt_game <= now() + interval '24 hours' then 20 + floor(random() * 21)::int
                 else 60 + floor(random() * 61)::int end;
    update public.odds_jobs set last_request_at = now(), deferred = 0 where league = p_league;
  end if;
  nxt := now() + make_interval(mins => mins); u := nxt at time zone 'UTC';
  update public.odds_jobs set next_at = nxt where league = p_league;
  perform cron.alter_job((select jobid from cron.job where jobname = j.job), schedule := extract(minute from u)::int || ' ' || extract(hour from u)::int || ' * * *');
end $function$;
