-- V리그 경기 전체 포인트 기준점 = Bet365(365Scores) (2026-12-25 사용자 요청 — 피나클엔 없음). 수집 = 함수 collect-365 → odds_lines market 'pts_total', source '365-bet365'
-- 모의베팅 기준점: 그 시점까지 받은 Bet365 값, 없으면 예전 추정(vb_pts_line). ctx.pts_src 'bet365' | 'est'
create or replace function public.vb_pts_real(p_gid text, p_start timestamptz, p_asof timestamptz) returns numeric language sql stable as $$
  select line from public.odds_lines where game_id = p_gid and market = 'pts_total' and source = '365-bet365' and fetched_at <= p_asof and fetched_at < p_start order by fetched_at desc limit 1
$$;
do $$
declare f text; g text; n text;
begin
  foreach n in array array['vb_place_rule', 'vb_place_v2'] loop
    f := pg_get_functiondef(('public.' || n)::regproc);
    if f like '%vb_pts_real%' then continue; end if;
    g := regexp_replace(f, 'pl := (public\.vb_pts_line\([^;]*\));', 'pl := coalesce(public.vb_pts_real(p_gid, p_start, p_asof), \1);');
    g := replace(g, '''shift'', round(sh, 2)', '''shift'', round(sh, 2), ''pts_src'', case when public.vb_pts_real(p_gid, p_start, p_asof) is null then ''est'' else ''bet365'' end');
    if g not like '%vb_pts_real%pts_src%' then raise exception '% 못 바꿈', n; end if;
    execute g;
  end loop;
  -- 수집 켜기: 지금부터 1~3분 뒤 첫 실행, 그다음부터 run_collect_365가 랜덤 (경기 당일 15~30분)
  for n in select jobname from cron.job where jobname in ('collect-365-vm', 'collect-365-vw') loop
    perform cron.alter_job((select jobid from cron.job where jobname = n),
      schedule := (select extract(minute from t)::int || ' ' || extract(hour from t)::int || ' * * *' from (select (now() at time zone 'UTC') + case when n like '%vw' then interval '1 minute' else interval '3 minutes' end t) q), active := true);
  end loop;
end $$;
update public.mock_strategies set note = 'Bet365 기준점(없으면 추정) · 1.85 가정, 2026-12-25 경기부터' where key = 'vb_v2_pts';
