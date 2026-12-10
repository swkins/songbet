-- 축구 배당 흐름 구간별 모의베팅 (2026-12-10 사용자 요청 — 예전 '배당 흐름 추천' 칸(SoccerFlowSignal)을 화면에서 빼면서 그 구간들을 모의베팅으로)
--   돈 쪽 = 피나클 승무패(마진 뺀 비례) 오픈 → 5시간 전 확률이 더 많이 오른 쪽 (홈·원정, 둘 다 안 올랐으면 안 검)
--   정배가 돈 쪽: 0~2 · 2~5 · 5%p↑ → 따라가기 = 정배 승 (fl_s_sg_fav_<0|2|5>) / 반대 = 역배 +0.5 (fl_s_sg_fav_<..>_x)
--   역배가 돈 쪽: 0~1 · 1~2 · 2~3.5 · 3.5%p↑ → 따라가기 = 역배 +0.5 (fl_s_sg_dog_<0|1|2|35>) / 반대 = 정배 승 (fl_s_sg_dog_<..>_x)
--   정배 승 = 홈 기준 line ∓0.5 + 승무패 정배 배당(무 = 실패), 정배 배당 1.30 미만은 안 검 / 역배 +0.5 = 피나클 +0.5 핸디 배당
--   24h·[72h] 판 둘 다 (run_flow_mock_bets), 11/28~ 소급
create or replace function public.fl_place_soccer_sg(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  mid bigint; a0 record; a1 record; pr record; n0 int; n1 int; ctx jsonb;
  fav text; dog text; fo1 numeric; pf numeric; pd numeric; band text; money text; dogo numeric; fl numeric;
  oh int := coalesce(nullif(current_setting('fl.open_h', true), '')::int, 24);
  bt timestamptz := least(p_start - make_interval(hours => oh), p_asof); oa timestamptz;
begin
  select matchup_id into mid from public.pin_matchups where game_id = p_gid order by last_seen desc limit 1;
  if mid is null then return 0; end if;
  select count(*) into n0 from public.mock_bets where game_id = p_gid and timing = 'h5';
  oa := coalesce((select max(fetched_at) from public.pin_odds where matchup_id = mid and market = 'ml' and p1 > 1 and p2 > 1 and p3 > 1 and fetched_at <= bt),
                 (select min(fetched_at) from public.pin_odds where matchup_id = mid and market = 'ml' and p1 > 1 and p2 > 1 and p3 > 1 and fetched_at <= p_asof));
  select p1, p2, p3 into a0 from public.pin_odds where matchup_id = mid and market = 'ml' and fetched_at >= oa and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at limit 1;
  select p1, p2, p3 into a1 from public.pin_odds where matchup_id = mid and market = 'ml' and fetched_at <= p_asof and p1 > 1 and p2 > 1 and p3 > 1 order by fetched_at desc limit 1;
  if a1 is null or a0 is null then return 0; end if;
  fav := case when a1.p1 <= a1.p3 then 'home' else 'away' end; dog := public.fl_opp(fav);
  fo1 := case fav when 'home' then a1.p1 else a1.p3 end;
  pf := ((1 / fo1) / (1 / a1.p1 + 1 / a1.p2 + 1 / a1.p3) - (1 / case fav when 'home' then a0.p1 else a0.p3 end) / (1 / a0.p1 + 1 / a0.p2 + 1 / a0.p3)) * 100;
  pd := ((1 / case dog when 'home' then a1.p1 else a1.p3 end) / (1 / a1.p1 + 1 / a1.p2 + 1 / a1.p3) - (1 / case dog when 'home' then a0.p1 else a0.p3 end) / (1 / a0.p1 + 1 / a0.p2 + 1 / a0.p3)) * 100;
  if greatest(pf, pd) <= 0 then return 0; end if;
  if pf >= pd then money := 'fav'; band := case when pf < 2 then '0' when pf < 5 then '2' else '5' end;
  else money := 'dog'; band := case when pd < 1 then '0' when pd < 2 then '1' when pd < 3.5 then '2' else '35' end; end if;
  ctx := jsonb_build_object('asof', p_asof, 'open_h', oh, 'fav', fav, 'money', money, 'fav_up', round(pf, 2), 'dog_up', round(pd, 2),
    'ml', jsonb_build_array(a1.p1, a1.p2, a1.p3), 'ml_open', jsonb_build_array(a0.p1, a0.p2, a0.p3));
  fl := case fav when 'home' then -0.5 else 0.5 end;
  select p1, p3 into pr from public.pin_odds where matchup_id = mid and market = 'spread' and fetched_at <= p_asof and p1 > 1 and p3 > 1
    and line = case dog when 'home' then 0.5 else -0.5 end order by fetched_at desc limit 1;
  dogo := case when pr is null then null when dog = 'home' then pr.p1 else pr.p3 end;
  -- 정배 승 쪽
  if fo1 >= 1.30 then
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_sg_' || money || '_' || band || case money when 'fav' then '' else '_x' end, 'spread', fav, fl, fo1, ctx);
  end if;
  -- 역배 +0.5 쪽
  if dogo is not null then
    perform public.fl_add('soccer', p_league, p_gid, p_start, p_home, p_away, 'fl_s_sg_' || money || '_' || band || case money when 'dog' then '' else '_x' end, 'spread', dog, fl, dogo, ctx);   -- line은 홈 기준이라 정배 −0.5 = 역배 +0.5 같은 숫자
  end if;
  select count(*) into n1 from public.mock_bets where game_id = p_gid and timing = 'h5';
  return n1 - n0;
end $$;

create or replace function public.run_flow_mock_bets(p_back interval default null) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare g record; n int := 0; asof timestamptz;
begin
  for g in
    select distinct on (x->>'id') s.sport, s.league, x->>'id' gid, (x->>'start')::timestamptz st, x->'home'->>'name' home, x->'away'->>'name' away
    from public.game_schedules s, jsonb_array_elements(s.games) x
    where s.sport in ('soccer', 'basketball', 'volleyball') and coalesce(x->>'start', '') <> ''
      and case when p_back is null then (x->>'start')::timestamptz > now() + interval '4 hours' and (x->>'start')::timestamptz <= now() + interval '5 hours'
               else (x->>'start')::timestamptz > now() - p_back and (x->>'start')::timestamptz <= now() + interval '5 hours' end
      and not exists (select 1 from public.mock_bets b where b.game_id = x->>'id' and b.timing = 'h5' and (s.sport <> 'soccer' or b.strategy like 'fl\_%\_72'))
    order by x->>'id', s.game_date desc
  loop
    asof := case when p_back is null then now() else least(now(), g.st - interval '5 hours') end;
    if g.sport = 'soccer' then
      perform set_config('fl.open_h', '24', true);
      n := n + public.fl_place_soccer(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_fav(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_o25(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_sg(g.league, g.gid, g.st, g.home, g.away, asof);
      perform set_config('fl.open_h', '72', true);
      n := n + public.fl_place_soccer(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_fav(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_o25(g.league, g.gid, g.st, g.home, g.away, asof);
      n := n + public.fl_place_soccer_sg(g.league, g.gid, g.st, g.home, g.away, asof);
      perform set_config('fl.open_h', '24', true);
    else n := n + public.fl_place_lines(g.sport, g.league, g.gid, g.st, g.home, g.away, asof); end if;
  end loop;
  return n;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort)
select k || s, case when s = '' then '' else '[72h] ' end || l, 'spread', '사용자 요청 2026-12-10', n || case when s = '' then '' else ' · 오픈 = 시작 72시간 전' end, o + case when s = '' then 0 else 100 end
from (values
  ('fl_s_sg_fav_0', '돈 쪽 정배 0~2%p → 정배 승', '예전 흐름 칸 ''노이즈'' 구간 따라가기', 340),
  ('fl_s_sg_fav_2', '돈 쪽 정배 2~5%p → 정배 승', '예전 흐름 칸 ''신호'' 구간 따라가기', 341),
  ('fl_s_sg_fav_5', '돈 쪽 정배 5%p↑ → 정배 승', '예전 흐름 칸 ''강한 신호'' 구간 따라가기', 342),
  ('fl_s_sg_fav_0_x', '돈 쪽 정배 0~2%p → 반대 역배 +0.5', '반대', 343),
  ('fl_s_sg_fav_2_x', '돈 쪽 정배 2~5%p → 반대 역배 +0.5', '반대', 344),
  ('fl_s_sg_fav_5_x', '돈 쪽 정배 5%p↑ → 반대 역배 +0.5', '반대', 345),
  ('fl_s_sg_dog_0', '돈 쪽 역배 0~1%p → 역배 +0.5', '예전 흐름 칸 ''함정'' 구간 따라가기', 346),
  ('fl_s_sg_dog_1', '돈 쪽 역배 1~2%p → 역배 +0.5', '예전 흐름 칸 ''함정'' 구간 따라가기', 347),
  ('fl_s_sg_dog_2', '돈 쪽 역배 2~3.5%p → 역배 +0.5', '예전 흐름 칸 ''함정'' 구간 따라가기', 348),
  ('fl_s_sg_dog_35', '돈 쪽 역배 3.5%p↑ → 역배 +0.5', '예전 흐름 칸 ''확실한 신호'' 구간 따라가기', 349),
  ('fl_s_sg_dog_0_x', '돈 쪽 역배 0~1%p → 반대 정배 승', '반대', 350),
  ('fl_s_sg_dog_1_x', '돈 쪽 역배 1~2%p → 반대 정배 승', '반대', 351),
  ('fl_s_sg_dog_2_x', '돈 쪽 역배 2~3.5%p → 반대 정배 승', '반대', 352),
  ('fl_s_sg_dog_35_x', '돈 쪽 역배 3.5%p↑ → 반대 정배 승', '반대', 353)
) v(k, l, n, o) cross join (values (''), ('_72')) s(s)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;
