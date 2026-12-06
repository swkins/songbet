-- 자동 정리 (2026-11-21 사용자 요청 — 계속 돌려도 Supabase 무료 한도(DB 500MB) 안에서 버티게)
-- Supabase MCP로는 지우는 SQL을 보낼 수 없어서(확인 질문 → 시간 초과) 대시보드 SQL Editor에서 한 번 실행한다.
-- 매일 04:47 KST (UTC 19:47) public.cleanup_daily() — 쌓이기만 하는 기록만 지우고, 예측·채점·베팅·선수 기록(지난 시즌까지)은 남긴다.
create or replace function public.cleanup_daily() returns jsonb
language plpgsql security definer set search_path = public, cron as $$
declare r jsonb := '{}'; n int;
begin
  delete from cron.job_run_details where start_time < now() - interval '7 days';            get diagnostics n = row_count; r := r || jsonb_build_object('cron_runs', n);
  delete from public.odds_fetch_log where fetched_at < now() - interval '7 days';            get diagnostics n = row_count; r := r || jsonb_build_object('odds_fetch_log', n);
  delete from public.odds_snapshots where game_date < current_date - 14;                     get diagnostics n = row_count; r := r || jsonb_build_object('odds_snapshots', n);
  delete from public.odds_lines where game_date < current_date - 30;                         get diagnostics n = row_count; r := r || jsonb_build_object('odds_lines', n);
  delete from public.soccer_lines where fetched_at < now() - interval '14 days';             get diagnostics n = row_count; r := r || jsonb_build_object('soccer_lines', n);
  delete from public.game_schedules where game_date < current_date - 7;                      get diagnostics n = row_count; r := r || jsonb_build_object('game_schedules', n);
  delete from public.kovo_roster_req where at < now() - interval '3 days';                   get diagnostics n = row_count; r := r || jsonb_build_object('kovo_roster_req', n);
  delete from public.vb_games_req where at < now() - interval '3 days';                      get diagnostics n = row_count; r := r || jsonb_build_object('vb_games_req', n);
  -- KOVO 누적 스냅샷: 14일 지난 것 중 같은 선수·같은 시즌에 더 새 스냅샷이 있는 것만 (시즌 최종 누적은 지난 시즌 체급용으로 남김)
  delete from public.kovo_player_snapshots s where s.snapshot_date < current_date - 14
    and exists (select 1 from public.kovo_player_snapshots t where t.player_code = s.player_code
                and public.vb_season(t.snapshot_date) = public.vb_season(s.snapshot_date) and t.snapshot_date > s.snapshot_date);
                                                                                              get diagnostics n = row_count; r := r || jsonb_build_object('kovo_snapshots', n);
  delete from public.news_check_log where ran_at < now() - interval '14 days';               get diagnostics n = row_count; r := r || jsonb_build_object('news_check_log', n);
  delete from public.player_status where game_date < current_date - 2;                       get diagnostics n = row_count; r := r || jsonb_build_object('player_status', n);
  delete from public.game_news where game_date < current_date - 30;                          get diagnostics n = row_count; r := r || jsonb_build_object('game_news', n);
  delete from public.player_ratings where game_date < current_date - 400;                    get diagnostics n = row_count; r := r || jsonb_build_object('player_ratings', n);
  -- 축구 피나클 배당(pin_odds, 2026-12-06 사용자 요청 — 하루 약 0.5MB라 1년이면 200MB): 시작 14일 지난 경기는
  -- 배당 종류·기준점마다 처음 값 · 시작 5시간 전 마지막 값(모의베팅 h5 시점) · 시작 전 마지막 값(마감)만 남긴다.
  delete from public.pin_odds o using public.pin_matchups m
   where o.matchup_id = m.matchup_id and m.start_at < now() - interval '14 days'
     and o.id not in (
       select x.id from (
         select q.id,
                row_number() over (partition by q.matchup_id, q.market, q.line, q.alt order by q.fetched_at) rn_first,
                row_number() over (partition by q.matchup_id, q.market, q.line, q.alt, (q.fetched_at <= m2.start_at) order by q.fetched_at desc) rn_close,
                (q.fetched_at <= m2.start_at) pre,
                row_number() over (partition by q.matchup_id, q.market, q.line, q.alt, (q.fetched_at <= m2.start_at - interval '5 hours') order by q.fetched_at desc) rn_h5,
                (q.fetched_at <= m2.start_at - interval '5 hours') pre5
           from public.pin_odds q join public.pin_matchups m2 on m2.matchup_id = q.matchup_id
          where m2.start_at < now() - interval '14 days') x
        where x.rn_first = 1 or (x.pre and x.rn_close = 1) or (x.pre5 and x.rn_h5 = 1));
                                                                                              get diagnostics n = row_count; r := r || jsonb_build_object('pin_odds', n);
  -- 모의베팅(mock_bets)은 지우지 않는다 (2026-12-06 사용자 — 최대한 쌓아서 결과를 보고 나서 지운다, 하루 약 0.4MB)
  -- 선수 경기 기록(player_game_stats)·배구 경기 결과(vb_games)·예측은 지우지 않는다 (사용자 — 배구 등 기록을 쌓고 싶다. 한 시즌 약 6~10MB)
  return r;
end $$;
revoke all on function public.cleanup_daily() from public, anon, authenticated;
select cron.schedule('cleanup-daily', '47 19 * * *', 'select public.cleanup_daily()');

-- 지금 한 번 돌려 보기
select public.cleanup_daily();
