-- 축구: 피나클이 막히면(403·429) 그 리그는 막힌 시각부터 90~120분 쉰다 (2026-12-26 사용자 요청).
-- collect-soccer는 365Scores 일정이 성공하면 피나클이 막혀도 status 'ok'(note.pin.http = 403)라 run_collect_soccer가 20~40분마다 계속 두드렸다.
-- 요청은 비동기라 막힌 걸 다음 차례에 알게 된다 → 차례가 왔을 때 마지막 피나클 결과가 90분 안 차단이면 요청하지 않고 다음 시각만 뒤로 미룬다.
-- 쉬는 동안 경기 결과(run_soccer_results 10분마다, 365Scores)는 그대로 돈다. 키를 파일에 안 적으려고 지금 함수 정의를 고쳐 쓴다.
do $$
declare f text := pg_get_functiondef('public.run_collect_soccer(text)'::regprocedure); g text;
begin
  if position('pin_block' in f) > 0 then return; end if;
  g := replace(f, 'blocked boolean; nxt_game timestamptz;', 'blocked boolean; nxt_game timestamptz; pin_block timestamptz;');
  g := replace(g, E'  if busy then\n', E'  -- 피나클 차단 뒤 쉬기 (2026-12-26): 마지막 피나클 요청이 막혔으면 그 시각\n'
    || E'  select case when l.note->''pin''->>''http'' in (''403'', ''429'') or l.note->''pin''->>''marketsHttp'' in (''403'', ''429'') then l.fetched_at end into pin_block\n'
    || E'    from (select note, fetched_at from public.odds_fetch_log where league = p_league and note ? ''pin'' order by fetched_at desc limit 1) l;\n'
    || E'  if pin_block > now() - interval ''90 minutes'' then\n'
    || E'    mins := greatest(1, ceil(extract(epoch from pin_block + make_interval(mins => 90 + floor(random() * 31)::int) - now()) / 60)::int);\n'
    || E'  elsif busy then\n');
  if g = f or position('elsif busy' in g) = 0 or position('pin_block timestamptz' in g) = 0 then raise exception '고칠 자리를 못 찾음'; end if;
  execute g;
end $$;
