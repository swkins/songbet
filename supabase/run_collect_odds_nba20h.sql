-- 2026-12-02 사용자 요청: NBA 배당 경기 20시간 전부터 5~15분, 그 전 30~60분 (20시간 경계를 넘지 않게 맞춤). DB에 적용함.
CREATE OR REPLACE FUNCTION public.run_collect_odds(p_league text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'cron', 'net'
AS $function$
declare
  j public.odds_jobs; nxt timestamptz; u timestamp; busy boolean; blocked boolean; nxt_game timestamptz; mins int; edge int;
  bx_set text[] := array['KBL','WKBL','V리그 남자','V리그 여자'];
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  select * into j from public.odds_jobs where league = p_league;
  if not coalesce((select active from cron.job where jobname = j.job), false) then return; end if;
  busy := p_league <> 'NBA' and exists (select 1 from public.odds_jobs where league = any(bx_set)
                                          and league <> p_league and last_request_at > now() - interval '3 minutes');
  if busy then
    nxt := now() + make_interval(mins => 3 + floor(random() * 8)::int);
    update public.odds_jobs set deferred = deferred + 1 where league = p_league;
  else
    perform net.http_post(
      url := 'https://rgxjwfsmevfwmivsziyq.supabase.co/functions/v1/collect-odds',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJneGp3ZnNtZXZmd21pdnN6aXlxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEzODIzOTUsImV4cCI6MjA5Njk1ODM5NX0.8eD0N5CLCBoDSrlg0nz3Q2JmOYthHepJlTptHCMYetw'),
      body := jsonb_build_object('league', p_league), timeout_milliseconds := 60000);
    update public.odds_jobs set last_request_at = now(), deferred = 0 where league = p_league;
    blocked := exists (select 1 from (select status from public.odds_fetch_log where league = p_league order by fetched_at desc limit 1) l where l.status = 'blocked');
    select min((x->>'start')::timestamptz) into nxt_game from public.game_schedules s, jsonb_array_elements(s.games) x
      where s.league = p_league and s.game_date between today - 1 and today + 1 and (x->>'start')::timestamptz > now();
    mins := case
      when blocked then 90 + floor(random() * 31)::int
      when p_league = 'NBA' and nxt_game < now() + interval '20 hours' then 5 + floor(random() * 11)::int         -- NBA 경기 20시간 전부터 5~15분 (2026-12-02 사용자 요청)
      when p_league = 'NBA' then 30 + floor(random() * 31)::int                                                      -- 그 외 30~60분
      when p_league in ('KBL','WKBL') and (nxt_game at time zone 'Asia/Seoul')::date = today then 20 + floor(random() * 21)::int  -- 경기 당일 20~40분
      when p_league in ('KBL','WKBL') then 60 + floor(random() * 61)::int
      else 30 + floor(random() * 91)::int end;                                                                     -- V리그 BetExplorer 백업은 그대로
    -- NBA 긴 간격이 20시간 경계를 넘지 않게: 경계 뒤 0~5분 안에 다시
    if p_league = 'NBA' and not blocked and nxt_game is not null and mins > 15 then
      edge := ceil(extract(epoch from (nxt_game - interval '20 hours' - now())) / 60)::int;
      if edge > 0 and edge < mins then mins := edge + floor(random() * 6)::int; end if;
    end if;
    nxt := now() + make_interval(mins => mins);
  end if;
  u := nxt at time zone 'UTC';
  update public.odds_jobs set next_at = nxt where league = p_league;
  perform cron.alter_job((select jobid from cron.job where jobname = j.job), schedule := extract(minute from u)::int || ' ' || extract(hour from u)::int || ' * * *');
end $function$;
