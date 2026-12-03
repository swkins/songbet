-- 배당 = 피나클만 (2026-12-03 사용자 요청 — NBA·KBL·WKBL·V리그 남·여, 백업 출처 안 받음)
-- 1) run_collect_odds: 오늘·내일 남은 경기 있으면 10~20분 랜덤, 없으면 60~120분, 직전 차단이면 60~90분 (BetExplorer 3분 띄우기 없앰)
--    키는 파일에 적지 않으려고 지금 정의에서 읽어 다시 만든다.
do $$
declare d text; k text;
begin
  d := pg_get_functiondef('public.run_collect_odds(text)'::regprocedure);
  k := substring(d from 'Bearer (eyJ[A-Za-z0-9._-]+)');
  execute format($f$
create or replace function public.run_collect_odds(p_league text) returns void
language plpgsql security definer set search_path to 'public', 'cron', 'net' as $b$
declare
  j public.odds_jobs; nxt timestamptz; u timestamp; blocked boolean; nxt_game timestamptz; mins int;
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  select * into j from public.odds_jobs where league = p_league;
  if not coalesce((select active from cron.job where jobname = j.job), false) then return; end if;
  perform net.http_post(
    url := 'https://rgxjwfsmevfwmivsziyq.supabase.co/functions/v1/collect-odds',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer %s'),
    body := jsonb_build_object('league', p_league), timeout_milliseconds := 60000);
  update public.odds_jobs set last_request_at = now(), deferred = 0 where league = p_league;
  blocked := exists (select 1 from (select status from public.odds_fetch_log where league = p_league order by fetched_at desc limit 1) l where l.status = 'blocked');
  select min((x->>'start')::timestamptz) into nxt_game from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.league = p_league and s.game_date between today and today + 1 and (x->>'start')::timestamptz > now();
  mins := case when blocked then 60 + floor(random() * 31)::int
               when nxt_game is not null then 10 + floor(random() * 11)::int
               else 60 + floor(random() * 61)::int end;
  nxt := now() + make_interval(mins => mins);
  u := nxt at time zone 'UTC';
  update public.odds_jobs set next_at = nxt where league = p_league;
  perform cron.alter_job((select jobid from cron.job where jobname = j.job), schedule := extract(minute from u)::int || ' ' || extract(hour from u)::int || ' * * *');
end $b$;
$f$, k);
end $$;
-- 2) 365Scores 수집(V리그·KBL)·NBA 21:15 추가 수집 끄기 (오지 않는 날짜)
select cron.alter_job(jobid, schedule := '0 0 31 2 *', active := false) from cron.job
 where jobname in ('collect-365-kbl','collect-365-kbl-pre-wd','collect-365-kbl-pre-we','collect-365-vm','collect-365-vw','collect-odds-nba-pre');
-- 3) KBL 모의베팅 기준점 = 피나클 (run_kbl_mock_bets·kbl_mock_place_game의 '365-bet365' → 'pinnacle', mock_strategies.source도)
