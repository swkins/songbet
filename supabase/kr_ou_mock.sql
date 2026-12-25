-- KBL·WKBL 언오버 모의베팅 kr_ou (2026-12-25 사용자 요청): 피나클 총점이 처음 받은 값 대비 0.2점↑ 움직인 쪽.
-- 계산 src/lib/flowPick.ts ouMicro, 기록 flow-pick-mock(시작 6시간 전), 채점 grade_flow_mock_bets. 2026-12-26 경기부터 새로 쌓음.
insert into public.mock_strategies (key, label, market, source, note, sort, active)
values ('kr_ou', '언오버: 피나클 총점 오픈 대비 지금 방향', 'total', '사용자 룰 2026-12-25', '시작 6시간 전 피나클까지, 처음 받은 값 대비 0.2점(기준점+배당 환산) 이상 움직인 쪽. 마지막 움직임도 같으면 ★★, 아니면 ★. 미만이면 안 검. 정수 기준점은 .5로 옮기고 배당은 추정', 2, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, active = true;
