-- CBA 전부 지우기 (2026-12-11 사용자 요청 — CBA는 안 한다).
-- 지우는 SQL이라 Supabase 대시보드 SQL Editor에서 실행 (MCP로 보내면 확인 질문이 떠서 멈춤).
-- 이미 한 것: cron collect-odds-cba·mock-cba 꺼 둠(active false), update-schedule v10에서 CBA 뺌, 화면 목록에서 뺌.
-- 실제 베팅(bets, league 'CBA')과 리그 관리의 CBA 리그·팀은 여기서 안 지운다.
begin;
delete from mock_bets where league = 'CBA';                -- 모의베팅 (cba_ 전용 + 흐름 공통·흐름 추천 픽의 CBA 줄)
delete from mock_strategies where key like 'cba\_%';         -- CBA 전용 방법 31개
delete from odds_snapshots where league = 'CBA';
delete from odds_lines where league = 'CBA';
delete from game_schedules where league = 'CBA';
delete from odds_fetch_log where league = 'CBA';
delete from odds_jobs where league = 'CBA';
select cron.unschedule(jobname) from cron.job where jobname in ('collect-odds-cba', 'mock-cba');
commit;
