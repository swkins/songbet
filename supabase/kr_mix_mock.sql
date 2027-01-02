-- KBL 추천 V5 = 흐름 + 역배 모의베팅 (2027-01-02 사용자 요청) — src/lib/krLine.ts kblMix와 같은 계산, 고치면 둘 다. 2027-01-03 경기부터, 소급 없음
--  ① 기준점이 처음보다 1점↑ 움직인 쪽 핸디 ② 승률 2%p↑ 움직인 쪽 핸디 ③ 그대로 & 3.5↑ 역배 플핸 ④ 그대로 & 2.5↓ 원정정배 = 원정 마핸 · 홈정배 = 패스(안 걸림). 시작 4시간 전(kr_rule_kbl3 줄과 같은 시점)
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('kr_v5', 'V5 (KBL 지금 추천): 흐름 있으면 그쪽 · 없으면 역배 플핸, 낮은 기준점은 원정 정배만', 'spread', '사용자 룰', '시작 4시간 전, 2027-01-03 경기부터 · KBL만', -2, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = 'V4 (WKBL 지금 추천 · KBL 예전): 기준점 전환점까지 정배 마핸 · 위는 역배 플핸' where key = 'kr_v4';

create or replace function public.kr_mix_place(p_id bigint) returns int language plpgsql security definer set search_path = public as $$
declare b record; l record; l0 numeric; m record; f record; fav text; dog text; ab numeric; mv numeric; dp numeric := 0; sl text; sm text; sd text; w boolean; bl numeric; od numeric; so numeric; n int;
begin
  select * into b from mock_bets where id = p_id and strategy = 'kr_rule_kbl3' and game_date >= '2027-01-03';
  if not found then return 0; end if;
  select line, home_odds h, away_odds a, source into l from main_lines where game_id = b.game_id and market = 'spread' and line is not null and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  if l.line is null then return 0; end if;
  select line into l0 from main_lines where game_id = b.game_id and market = 'spread' and line is not null and source = l.source and fetched_at <= b.placed_at order by fetched_at limit 1;
  select home_odds h, away_odds a, source into m from main_odds where game_id = b.game_id and home_odds > 1 and away_odds > 1 and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  select home_odds h, away_odds a into f from main_odds where game_id = b.game_id and source = m.source and home_odds > 1 and away_odds > 1 and fetched_at <= b.placed_at order by fetched_at limit 1;
  dp := coalesce(100 * (m.a / (m.h + m.a) - f.a / (f.h + f.a)), 0); mv := l.line - l0;
  fav := case when l.line < 0 then 'home' when l.line > 0 then 'away' when m.a < m.h then 'away' else 'home' end; dog := case fav when 'home' then 'away' else 'home' end;
  ab := greatest(1.5, case when l.line = trunc(l.line) then abs(l.line) + 0.5 else abs(l.line) end);
  sl := case when mv <= -1 then 'home' when mv >= 1 then 'away' end; sm := case when dp >= 2 then 'home' when dp <= -2 then 'away' end;
  sd := coalesce(sl, sm, case when ab > 2.5 then dog else 'away' end);
  if sl is null and sm is null and ab <= 2.5 and fav = 'home' then return 0; end if;
  w := l.line = 0;
  if w then bl := 0; od := case sd when 'home' then m.h else m.a end;
  else
    bl := case fav when 'home' then -ab else ab end; so := case sd when 'home' then l.h else l.a end;
    od := 1 / (1 / so + (bl - l.line) * (case sd when 'home' then 1 else -1 end) * 2 * 0.0175);   -- 기준점을 옮긴 만큼 배당 추정
  end if;
  if od is null then return 0; end if;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values (b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'kr_v5', 'spread', sd, bl, round(od, 2), b.placed_at,
    jsonb_build_object('why', case when sl is not null then 'line' when sm is not null then 'ml' when ab > 2.5 then 'dog' else 'low' end, 'weak', sl is null and coalesce(sm = dog, false), 'kind', case when w then 'win' when sd = fav then 'minus' else 'plus' end, 'line', l.line, 'line0', l0, 'dp', round(dp, 1), 'src', l.source, 'odds_est', not w and bl <> l.line))
  on conflict (game_id, timing, strategy) do nothing;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.kr_mix_place(bigint) from public, anon, authenticated;
create or replace function public.kr_mix_copy() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.kr_mix_place(new.id); return null; end $$;
revoke all on function public.kr_mix_copy() from public, anon, authenticated;
create or replace trigger mock_bets_kr_mix after insert on public.mock_bets for each row when (new.strategy = 'kr_rule_kbl3') execute function public.kr_mix_copy();
