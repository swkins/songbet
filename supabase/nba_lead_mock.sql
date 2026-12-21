-- NBA 베팅 시각 비교 모의베팅 (2026-12-21 사용자 요청 — 지금 룰대로 시작 몇 시간 전에 거는 게 가장 좋은지)
-- 지금 룰 = nbaSizeRule (정배 7↑ 역배 플핸 · 3.5↓ 정배 마핸 · 그 사이 배당 흐름 추천), 시작 1~15시간 전 매시간 하나씩.
-- Supabase 함수 flow-pick-mock (pg_cron 'flow-pick-mock' 10분마다)이 넣음: timing 'lead', strategy 'nba_lead_01'~'nba_lead_15',
-- 그 시각까지 받은 피나클 기록만 · 기준점을 .5로 옮긴 경우 배당 1.91 가정 (ctx.odds_est). 2026-12-22(KST) 경기부터, 소급 없음.
insert into public.mock_strategies (key, label, market, source, note, sort)
select 'nba_lead_' || lpad(h::text, 2, '0'), 'NBA 지금 룰 · 시작 ' || h || '시간 전', 'spread', 'pinnacle',
       '핸디 크기 구간 + 배당 흐름 (nbaSizeRule), 그 시각 피나클 기록', 700 + h
from generate_series(1, 15) h
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

-- 채점: grade_flow_mock_bets()의 timing 목록에 'lead' 추가
create or replace function public.grade_flow_mock_bets()
 returns integer language plpgsql security definer set search_path to 'public'
as $function$
declare n int;
begin
  with sch as (
    select distinct on (x->>'id') x->>'id' gid, (x->'home'->>'score')::int hs, (x->'away'->>'score')::int aws
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.sport in ('soccer', 'basketball', 'volleyball') and s.game_date >= current_date - 8
      and (x->>'status' ~* 'final|종료') and x->'home'->>'score' ~ '^\d+$' and x->'away'->>'score' ~ '^\d+$'
      and (x->>'start')::timestamptz < now() - interval '90 minutes'
    order by x->>'id', s.game_date desc
  ), wk as (
    select distinct on (x->>'id') x->>'id' gid, t.team_score::int hs, t.opp_score::int aws
    from public.game_schedules s, jsonb_array_elements(s.games) x, public.v_team_games t
    where s.league = 'WKBL' and s.game_date >= current_date - 8 and t.league = 'WKBL' and t.is_home
      and t.game_date = s.game_date and t.team = x->'home'->>'name' and t.team_score is not null
    order by x->>'id'
  ), fin as (
    select * from sch union all select * from wk where wk.gid not in (select gid from sch)
  )
  update public.mock_bets b set result_home = f.hs, result_away = f.aws, graded_at = now(),
    push = case when b.market = 'spread' then (f.hs - f.aws) + b.line = 0 else f.hs + f.aws = b.line end,
    hit = case when b.market = 'spread' then case when (f.hs - f.aws) + b.line = 0 then null else ((f.hs - f.aws) + b.line > 0) = (b.side = 'home') end
               else case when f.hs + f.aws = b.line then null else (f.hs + f.aws > b.line) = (b.side = 'over') end end,
    profit = case when b.market = 'spread' then case when (f.hs - f.aws) + b.line = 0 then 0 when ((f.hs - f.aws) + b.line > 0) = (b.side = 'home') then round(b.odds - 1, 3) else -1 end
                  else case when f.hs + f.aws = b.line then 0 when (f.hs + f.aws > b.line) = (b.side = 'over') then round(b.odds - 1, 3) else -1 end end
  from fin f
  where b.timing in ('h5', 'ov', 'pick', 'cba', 'lead') and f.gid = b.game_id and (b.graded_at is null or b.result_home <> f.hs or b.result_away <> f.aws);
  get diagnostics n = row_count;
  return n;
end $function$;
