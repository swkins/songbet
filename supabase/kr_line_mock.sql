-- KBL·WKBL 추천 V4 = 기준점 전환점 모의베팅 (2027-01-02 사용자 요청) — src/lib/krLine.ts와 같은 표, 고치면 둘 다. 2027-01-03 경기부터, 소급 없음
--  시작 4시간 전 (kr_rule_kbl3·kr_rule_wkbl5 줄이 들어오면 같은 시점), 기준 배당 main_lines·main_odds. ctx.base 3 = 과거 본전 이상 구간, 1 = 그 밖 · ctx.stars = 처음 → 지금 승률 2%p↑ 흐름이 같은 쪽 +1, 반대 −1 (최소 1)
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('kr_v4', 'V4 (지금 추천): 기준점 전환점까지 정배 마핸 · 위는 역배 플핸', 'spread', '사용자 룰', '시작 4시간 전, 2027-01-03 경기부터', -1, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = replace(label, '(지금 추천)', '(예전 추천)') where key = 'kr_v3';

create or replace function public.kr_line_place(p_id bigint) returns int language plpgsql security definer set search_path = public as $$
declare b record; l record; m record; fh boolean; ab numeric; mi boolean; sh boolean; bl numeric; od numeric; so numeric; cell numeric; st int; n int; f record; dp numeric := 0; fs int;
begin
  select * into b from mock_bets where id = p_id and strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5') and game_date >= '2027-01-03';
  if not found then return 0; end if;
  select line, home_odds h, away_odds a, source into l from main_lines where game_id = b.game_id and market = 'spread' and line is not null and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  if l.line is null then return 0; end if;
  select home_odds h, away_odds a, source into m from main_odds where game_id = b.game_id and home_odds > 1 and away_odds > 1 and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  fh := case when l.line <> 0 then l.line < 0 else coalesce(m.a >= m.h, true) end;
  ab := greatest(1.5, case when l.line = trunc(l.line) then abs(l.line) + 0.5 else abs(l.line) end);
  mi := ab <= case when b.league = 'KBL' then case when fh then 4.5 else 2.5 end else case when fh then 7.5 else 4.5 end end;
  sh := fh = mi;
  select max(c) into cell from unnest(array[1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 9.5, 12.5]) c where c <= ab;
  st := case when cell = any (case
    when b.league = 'KBL' and fh then array[3.5, 4.5, 5.5, 6.5]
    when b.league = 'KBL' then array[1.5, 3.5, 4.5, 6.5, 7.5]
    when fh then array[1.5, 3.5, 4.5, 5.5, 7.5, 12.5]
    else array[2.5, 3.5, 4.5, 5.5, 9.5, 12.5] end) then 3 else 1 end;
  select home_odds h, away_odds a into f from main_odds where game_id = b.game_id and source = m.source and home_odds > 1 and away_odds > 1 and fetched_at <= b.placed_at order by fetched_at limit 1;
  dp := coalesce(100 * (m.a / (m.h + m.a) - f.a / (f.h + f.a)), 0);
  fs := case when abs(dp) < 2 then st else greatest(1, st + case when (dp > 0) = sh then 1 else -1 end) end;
  if l.line = 0 then
    bl := 0; od := case when sh then m.h else m.a end;
  else
    bl := case when fh then -ab else ab end;   -- 홈 기준
    so := case when sh then l.h else l.a end;
    od := 1 / (1 / so + (bl - l.line) * (case when sh then 1 else -1 end) * 2 * 0.0175);   -- 기준점을 옮긴 만큼 배당 추정 (kr_v3와 같은 식)
  end if;
  if od is null then return 0; end if;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values (b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'kr_v4', 'spread', case when sh then 'home' else 'away' end, bl, round(od, 2), b.placed_at,
    jsonb_build_object('stars', fs, 'base', st, 'flow_home', round(dp, 1), 'kind', case when l.line = 0 then 'win' when mi then 'minus' else 'plus' end, 'fav', case when fh then 'home' else 'away' end, 'cell', cell, 'line', l.line, 'src', l.source, 'odds_est', bl <> l.line))
  on conflict (game_id, timing, strategy) do nothing;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.kr_line_place(bigint) from public, anon, authenticated;
create or replace function public.kr_line_copy() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.kr_line_place(new.id); return null; end $$;
revoke all on function public.kr_line_copy() from public, anon, authenticated;
create or replace trigger mock_bets_kr_line after insert on public.mock_bets for each row when (new.strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5')) execute function public.kr_line_copy();
