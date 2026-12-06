-- 업데이트 현황 맨 위 '데이터 출처 · 신뢰도' 그리드 (2026-11-22 사용자 요청)
-- rpc data_sources_health() → 출처마다 한 줄: 종목·데이터·출처·주소·기대 주기(분)·마지막 성공·마지막 시도·최근 24시간 성공/차단/오류/건너뜀·오늘~내일 경기 수·주석.
-- 신뢰도(높음·보통·낮음)는 화면(src/components/UpdateStatus.tsx `reliability`)이 계산: 성공률·최신성·직전 결과.

-- 수집 기록(odds_fetch_log) 요약: leagues 중, mode 'all' | '365'(note.src='365') | 'non365'
create or replace function public.ds_log(p_leagues text[], p_mode text default 'all') returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with l as (
    select status, fetched_at, note from public.odds_fetch_log
    where league = any(p_leagues) and fetched_at > now() - interval '7 days'
      and (p_mode = 'all' or (p_mode = '365' and note->>'src' = '365') or (p_mode = 'non365' and coalesce(note->>'src', '') <> '365'))
  )
  select jsonb_build_object(
    'ok24', count(*) filter (where status = 'ok' and fetched_at > now() - interval '24 hours'),
    'blocked24', count(*) filter (where status = 'blocked' and fetched_at > now() - interval '24 hours'),
    'error24', count(*) filter (where status = 'error' and fetched_at > now() - interval '24 hours'),
    'skipped24', count(*) filter (where status = 'skipped' and fetched_at > now() - interval '24 hours'),
    'last_ok', max(fetched_at) filter (where status = 'ok'),
    'last_at', max(fetched_at),
    'last_status', (select status from l order by fetched_at desc limit 1),
    'unmatched', (select count(*) from l, jsonb_array_elements_text(case when jsonb_typeof(l.note->'unmatched') = 'array' then l.note->'unmatched' else '[]'::jsonb end) u
                  where l.fetched_at > now() - interval '24 hours' and u not ilike '%429%' and u not ilike 'Pinnacle%'))
  from l
$$;

create or replace function public.data_sources_health() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'cron' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  espn_soccer text[] := array(select league from public.odds_jobs where job like 'collect-soccer-%');  -- 이름은 예전 그대로 (2026-12-06부터 축구 일정 = 365Scores)
  vb365 text[] := array['이탈리아 남자','이탈리아 여자','폴란드 남자','폴란드 여자','터키 남자','터키 여자','브라질 남자','브라질 여자','체코 남자','벨기에 여자'];
  rows jsonb := '[]'::jsonb;
  sched_runs jsonb;
begin
  select jsonb_build_object('ok24', count(*) filter (where d.status = 'succeeded'), 'error24', count(*) filter (where d.status <> 'succeeded'))
    into sched_runs
    from cron.job_run_details d join cron.job c on c.jobid = d.jobid
   where c.jobname = 'update-schedule-random' and d.start_time > now() - interval '24 hours';

  with sch as (select league, max(fetched_at) f, sum(jsonb_array_length(games)) filter (where game_date between today and today + 1) up from public.game_schedules group by league),
  defs(ord, sport, kind, source, url, every_min, last_ok, logs, upcoming, note) as (values
    (10, '축구', '일정·결과', '365Scores', 'webws.365scores.com/web/games', 600,
       (select max(f) from sch where league = any(espn_soccer)), public.ds_log(espn_soccer), (select sum(up) from sch where league = any(espn_soccer))::int,
       '19개 리그 (2026-12-06부터 — 그 전엔 ESPN·K리그 공식·J리그 사이트). 일정은 10시간마다, 결과는 시작 45분 뒤부터 10분마다. 막히면 2시간 쉬고 ESPN·K리그·J2 사이트로 점수만 채움.'),
    (13, '농구', '일정·결과', 'ESPN', 'site.api.espn.com/…/basketball/nba/scoreboard', 90,
       (select max(f) from sch where league = 'NBA'), sched_runs, (select sum(up) from sch where league = 'NBA')::int, null),
    (14, '농구', '일정·결과', 'KBL 공식', 'api.kbl.or.kr', 90,
       (select max(f) from sch where league = 'KBL'), sched_runs, (select sum(up) from sch where league = 'KBL')::int, null),
    (15, '농구', '일정', 'WKBL 홈페이지', 'wkbl.or.kr 일정 HTML', 90,
       (select max(f) from sch where league = 'WKBL'), sched_runs, (select sum(up) from sch where league = 'WKBL')::int,
       '일정에 점수가 없다 — 최종 점수는 다음 날 새벽 선수 기록(v_team_games)에서. 365Scores에도 없어 백업 없음.'),
    (16, '배구', '일정·결과', 'KOVO 공식', 'kovo.co.kr API', 90,
       (select max(f) from sch where league in ('V리그 남자','V리그 여자')), sched_runs, (select sum(up) from sch where league in ('V리그 남자','V리그 여자'))::int, null),
    (22, '축구', '승무패·핸디·오버 배당', '피나클', 'guest.api.arcadia.pinnacle.com', 120,
       (select max(fetched_at) from public.odds_snapshots where source = 'pinnacle' and league = any(espn_soccer)), public.ds_log(espn_soccer), (select sum(up) from sch where league = any(espn_soccer))::int,
       '축구 배당은 피나클 하나 (2026-12-06 — DraftKings·Action Network·BetExplorer 뺌). 사이트 공개 키를 쓴다 — 키가 바뀌면 끊긴다.'),
    (23, '농구', '승패·기준점·언오버', 'Action Network', 'api.actionnetwork.com/web/v2/scoreboard/nba', 75,
       (select max(fetched_at) from public.odds_lines where league = 'NBA'), public.ds_log(array['NBA']), (select sum(up) from sch where league = 'NBA')::int,
       '북메이커 9곳 평균 + 오픈 + 대중 티켓 %.'),
    (24, '농구', '승패 배당', 'BetExplorer', 'betexplorer.com/basketball/south-korea', 75,
       null, public.ds_log(array['KBL','WKBL']), (select sum(up) from sch where league in ('KBL','WKBL'))::int,
       '서버 IP를 여럿이 같이 써서 429 차단이 잦다(막히면 다른 지역으로 한 번 더). 핸디·언오버 없음.'),
    (25, '배구', 'V리그 승패 배당', '365Scores · Bet365', 'webws.365scores.com (userCountryId=1)', 60,
       (select max(fetched_at) from public.odds_snapshots where source = 'pinnacle' and league like 'V리그%'), public.ds_log(array['V리그 남자','V리그 여자'], '365'), (select sum(up) from sch where league in ('V리그 남자','V리그 여자'))::int,
       '메인. Bet365 승패만(세트 핸디·언오버 없음). 경기 당일에야 배당이 붙는 경우가 많다.'),
    (26, '배구', 'V리그 승패 배당 (백업)', 'BetExplorer', 'betexplorer.com/volleyball/south-korea', 75,
       (select max(fetched_at) from public.odds_snapshots where source = 'betexplorer' and league like 'V리그%'), public.ds_log(array['V리그 남자','V리그 여자'], 'non365'), null,
       '365Scores에 배당이 있으면 건너뜀(skipped). 429 차단이 잦다.'),
    (31, '농구', 'KBL 선수 기록', 'KBL 공식', 'api.kbl.or.kr 박스스코어', 1440,
       (select max(created_at) from public.player_game_stats where league = 'KBL'), null, null, '매일 03~04시(KST) 한 번.'),
    (32, '농구', 'WKBL 선수 기록', 'WKBL 홈페이지', 'wkbl.or.kr 경기 기록 HTML', 1440,
       (select max(created_at) from public.player_game_stats where league = 'WKBL'), null, null, '매일 03~04시(KST) 한 번. 일정 점수도 여기서 채운다.'),
    (33, '배구', 'V리그 선수 누적·경기 결과', 'KOVO 공식', 'kovo.co.kr API', 1440,
       greatest((select max(snapshot_date)::timestamptz from public.kovo_player_snapshots), (select max(updated_at) from public.vb_games)), null, null,
       '선수는 경기별이 아니라 시즌 누적 — 경기별 세트 점수 없음.'),
    (35, '공통', '출전 확률 판단', 'Claude 예약 작업 (뉴스 검색)', 'claude.ai 예약 작업', 1440,
       (select max(checked_at) from public.player_status), null, null,
       '예약 작업에 Supabase 연결이 비어 있으면 저장이 안 된다 — claude.ai 예약 작업 화면에서 연결을 붙여야 한다.'),
    (36, 'LoL', '선수 기록', 'gol.gg · Leaguepedia', 'gol.gg/players · lol.fandom.com', 100000,
       (select max(updated_at) from public.lol_player_stats), null, null, '자동 타이머 없음 — 시즌마다 손으로 다시 받는다.')
  )
  select coalesce(jsonb_agg(jsonb_build_object('sport', sport, 'kind', kind, 'source', source, 'url', url, 'every_min', every_min,
           'last_ok', last_ok, 'logs', logs, 'upcoming', upcoming, 'note', note) order by ord), '[]'::jsonb)
    into rows from defs;
  return jsonb_build_object('now', now(), 'rows', rows);
end $$;

grant execute on function public.data_sources_health() to anon, authenticated;

-- 리그 카드 (2026-11-22 사용자 요청 — 경기 일정·배당을 리그마다 네모로): rpc league_status_cards()
-- 리그마다: 종목, 어제·오늘·내일 경기 수, 일정 받은 시각, 배당 출처들(최근 3일), 마지막 배당 저장, 24시간 배당 저장 수, 마지막 수집 기록, 다음 예정
create or replace function public.league_status_cards() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with today as (select (now() at time zone 'Asia/Seoul')::date d),
  lg as (
    select league from public.game_schedules, today where game_date between today.d - 1 and today.d + 1
    union select league from public.odds_jobs union select league from public.collect_365_jobs
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'league', lg.league,
    'sport', coalesce((select sport from public.game_schedules s where s.league = lg.league order by game_date desc limit 1), (select sport from public.game_schedules s where s.league = lg.league limit 1)),
    'yday', (select sum(jsonb_array_length(games)) from public.game_schedules s, today where s.league = lg.league and game_date = today.d - 1),
    'today', (select sum(jsonb_array_length(games)) from public.game_schedules s, today where s.league = lg.league and game_date = today.d),
    'tomorrow', (select sum(jsonb_array_length(games)) from public.game_schedules s, today where s.league = lg.league and game_date = today.d + 1),
    'sched_at', (select max(fetched_at) from public.game_schedules s where s.league = lg.league),
    'odds_sources', (select jsonb_agg(distinct source) from public.odds_snapshots o where o.league = lg.league and o.fetched_at > now() - interval '3 days'),
    'odds_at', (select max(fetched_at) from public.odds_snapshots o where o.league = lg.league),
    'odds_n24', (select count(*) from public.odds_snapshots o where o.league = lg.league and o.fetched_at > now() - interval '24 hours'),
    'logs', (select jsonb_agg(jsonb_build_object('at', fetched_at, 'status', status, 'note', note) order by fetched_at desc)
             from (select * from public.odds_fetch_log f where f.league = lg.league order by fetched_at desc limit 3) x),
    'next_at', least((select next_at from public.odds_jobs j where j.league = lg.league), (select next_at from public.collect_365_jobs j where j.league = lg.league))
  ) order by lg.league), '[]'::jsonb) from lg
$$;
grant execute on function public.league_status_cards() to anon, authenticated;
