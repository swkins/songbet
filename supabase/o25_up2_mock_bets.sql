-- 축구 2.5 오버 흐름 2%p로 넓힘 (2026-12-22 사용자 요청): fl_s_o25_up2 = 2%p+ (지금 추천) · fl_s_o25_up24 = 2~4%p만. 예전 up4·up45는 그대로.
do $do$
declare d text := pg_get_functiondef('public.fl_place_soccer_o25'::regproc);
begin
  if position('fl_s_o25_up2''' in d) > 0 then return; end if;
  d := replace(d, 'dt < 0.04 then return 0', 'dt < 0.02 then return 0');
  d := replace(d, 'case when dt < 0.05 then 3 else 1 end', 'case when dt >= 0.04 and dt < 0.05 then 3 else 1 end');
  d := replace(d, $x$  perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_o25_up4',$x$,
$x$  perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_o25_up2', 'total', 'over', 2.5, t1.p1, ctx); n := n + 1;
  if dt < 0.04 then
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_o25_up24', 'total', 'over', 2.5, t1.p1, ctx); return n + 1;
  end if;
  perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_o25_up4',$x$);
  execute d;
end $do$;
insert into public.mock_strategies (key, label, market, source, note, sort)
select k || s, case when s = '' then '' else '[72h] ' end || l, 'total', '사용자 요청 2026-12-22', n || case when s = '' then '' else ' · 오픈 = 시작 72시간 전' end, o + case when s = '' then 0 else 100 end
from (values ('fl_s_o25_up2', '2.5 오버 1.30~1.64 & 오버 확률 2%p+ 상승 (지금 추천)', '4~5%p ★★★ · 그 밖 ★', 347),
             ('fl_s_o25_up24', '2.5 오버 1.30~1.64 & 오버 확률 2~4%p 상승만', '새로 넓힌 구간', 348)) v(k, l, n, o)
cross join (values (''), ('_72')) x(s) on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;
-- 11/28~ 소급: 오버 1.30~1.64였던 경기만 (fl_s_zn_o_130·145)
do $do$
declare g record; h text;
begin
  foreach h in array array['24', '72'] loop
    perform set_config('fl.open_h', h, true);
    for g in select distinct game_id, league, start_at, home, away from public.mock_bets where strategy in ('fl_s_zn_o_130', 'fl_s_zn_o_145') loop
      perform public.fl_place_soccer_o25(g.league, g.game_id, g.start_at, g.home, g.away, least(now(), g.start_at - interval '5 hours'));
    end loop;
  end loop;
end $do$;
update public.mock_bets b set result_home = z.result_home, result_away = z.result_away, hit = z.hit, push = false,
  profit = case when z.hit then b.odds - 1 else -1 end, graded_at = now()
from public.mock_bets z where z.game_id = b.game_id and z.strategy in ('fl_s_zn_o_130', 'fl_s_zn_o_145') and z.hit is not null
  and b.strategy like 'fl\_s\_o25\_up2%' and b.hit is null;
