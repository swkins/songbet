-- 국내 리그(V리그 남녀·KBL·WKBL) 배지 점수 모의베팅 (2027-01-02 사용자 요청 — 비교용, 화면 추천에는 안 씀). 배지 정의 = src/lib/krNotes.ts, 고치면 둘 다
--  두 팀 배지 점수를 비교해 높은 쪽, 같으면 안 건다. 과거에 배당보다 더/덜 이긴 배지만 ±1, 나머지는 0
--   V리그: +1 4연승↑ · 강팀(승 배당 2.50↑) 잡음 최근 3경기 중 2번↑ / −1 딱 3연패 · 풀세트 뒤 2일 이하 휴식
--   KBL·WKBL: +1 강팀(+4.5↑) 잡음 · 아깝게 짐(강팀에 5점↓ 또는 직전 3점↓ 패) / −1 백투백 · 원정 3연전째↑ · 겨우 이김(약팀에 5점↓ 또는 직전 3점↓ 승)  (WKBL은 과거 검증 자료 없음 — KBL 기준)
--  V리그 = 그 팀 승 (1.30 미만은 안 건다, 피나클 → 없으면 Bet365), 농구 = 그 팀 핸디 (정수는 .5로 옮기고 배당 추정). 시작 4시간~4시간 30분 전
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('vb_badge', '배지 점수 높은 팀 승 (비교용)', 'spread', '사용자 룰', '같으면 안 검 · 승 배당 1.30 이상만, 2027-01-03 경기부터', -1, true),
 ('kr_badge', '배지 점수 높은 팀 핸디 (비교용)', 'spread', '사용자 룰', '같으면 안 검, 2027-01-02 저녁 경기부터', 1, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;

create or replace function public.kr_badge_score(p_league text, p_team text, p_day date, p_home boolean) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record; i int := 0; vb boolean := p_league like 'V리그%'; streak int := 0; alive boolean := true; road int := 1; onroad boolean := true;
  win1 boolean; m1 int; n1 int; d1 date; strongw int := 0; strongl boolean := false; weakw boolean := false; v numeric; s int := 0; b text[] := '{}';
begin
  for r in
    select * from (
      select f.game_id gid, f.game_date d, f.home = p_team h, case when f.home = p_team then f.home_sets else f.away_sets end s, case when f.home = p_team then f.away_sets else f.home_sets end o,
        case when f.home = p_team then f.home_odds else f.away_odds end val
      from v_vb_form f where vb and f.league = p_league and p_team in (f.home, f.away) and f.game_date < p_day
      union all
      select case when t.league = 'WKBL' then 'wkbl-' || to_char(t.game_date, 'YYYYMMDD') || '-' || (select count(distinct x.game_id) from v_team_games x where x.league = 'WKBL' and x.game_date = t.game_date
          and split_part(x.game_id, '-', 3)::int < split_part(t.game_id, '-', 3)::int) else t.game_id end, t.game_date, t.is_home, t.team_score, t.opp_score, null
      from v_team_games t where not vb and t.league = p_league and t.team = p_team and t.game_date < p_day and t.game_date >= make_date(extract(year from p_day - interval '8 months')::int, 10, 1)
    ) q where q.s <> q.o order by q.d desc
  loop
    i := i + 1;
    if i = 1 then win1 := r.s > r.o; m1 := r.s - r.o; n1 := r.s + r.o; d1 := r.d; end if;
    if alive and (r.s > r.o) = win1 then streak := streak + 1; else alive := false; end if;
    if onroad and not r.h then road := road + 1; else onroad := false; end if;
    if i <= 3 then
      if vb then v := r.val; if v >= 2.5 and r.s > r.o then strongw := strongw + 1; end if;
      else
        select case when r.h then l.line else -l.line end into v from main_lines l where l.game_id = r.gid and l.market = 'spread' and l.line is not null order by l.fetched_at desc limit 1;
        if not found then v := null; end if;
        if v >= 4.5 and r.s > r.o then strongw := strongw + 1; end if;
        if v >= 4.5 and r.s < r.o and r.o - r.s <= 5 then strongl := true; end if;
        if v <= -4.5 and r.s > r.o and r.s - r.o <= 5 then weakw := true; end if;
      end if;
    end if;
    exit when i >= 3 and not alive and not onroad;
  end loop;
  if i = 0 then return null; end if;
  if vb then
    if win1 and streak >= 4 then s := s + 1; b := b || (streak || '연승'); end if;
    if not win1 and streak = 3 then s := s - 1; b := b || '3연패'::text; end if;
    if strongw >= 2 then s := s + 1; b := b || ('강팀 잡음 x' || strongw); end if;
    if n1 = 5 and p_day - d1 <= 3 then s := s - 1; b := b || '풀세트 피로'::text; end if;
  else
    if strongw >= 1 then s := s + 1; b := b || '강팀 잡음'::text; end if;
    if strongl or (not win1 and m1 >= -3) then s := s + 1; b := b || '아깝게 짐'::text; end if;
    if p_day - d1 = 1 then s := s - 1; b := b || '백투백'::text; end if;
    if not p_home and road >= 3 then s := s - 1; b := b || ('원정 연전 ' || road); end if;
    if weakw or (win1 and m1 <= 3) then s := s - 1; b := b || '겨우 이김'::text; end if;
  end if;
  return jsonb_build_object('s', s, 'b', to_jsonb(b), 'n', i);
end $$;
revoke all on function public.kr_badge_score(text, text, date, boolean) from public, anon, authenticated;

create or replace function public.run_kr_badge_mock() returns int language plpgsql security definer set search_path = public as $$
declare g record; h jsonb; a jsonb; df int; sd text; l record; m record; od numeric; bl numeric; day date; n int := 0; vb boolean; x jsonb;
begin
  for g in
    select distinct on (e->>'id') s.sport, s.league, e->>'id' gid, (e->>'start')::timestamptz st, e->'home'->>'name' home, e->'away'->>'name' away
    from game_schedules s, jsonb_array_elements(s.games) e
    where s.league in ('V리그 남자', 'V리그 여자', 'KBL', 'WKBL') and coalesce(e->>'start', '') <> ''
      and (e->>'start')::timestamptz between now() + interval '4 hours' and now() + interval '4 hours 30 minutes'
      and not exists (select 1 from mock_bets b where b.game_id = e->>'id' and b.strategy in ('vb_badge', 'kr_badge'))
    order by e->>'id', s.game_date desc
  loop
    vb := g.league like 'V리그%'; day := (g.st at time zone 'Asia/Seoul')::date;
    h := kr_badge_score(g.league, g.home, day, true); a := kr_badge_score(g.league, g.away, day, false);
    if h is null or a is null then continue; end if;
    df := (h->>'s')::int - (a->>'s')::int;
    if df = 0 then continue; end if;
    sd := case when df > 0 then 'home' else 'away' end;
    x := jsonb_build_object('diff', abs(df), 'home', h, 'away', a);
    if vb then
      select * into m from (
        (select 1 k, home_odds ho, away_odds ao, 'pinnacle' src from odds_snapshots where game_id = g.gid and source = 'pinnacle' and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1)
        union all (select 2, home_odds, away_odds, 'bet365' from b365_odds where game_id = g.gid and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1)) y order by k limit 1;
      if not found then continue; end if;
      od := case when sd = 'home' then m.ho else m.ao end;
      if od < 1.30 then continue; end if;
      perform vb_add(g.league, g.gid, g.st, g.home, g.away, 'vb_badge', 'spread', sd, 0, od, x || jsonb_build_object('src', m.src));
    else
      select line, home_odds ho, away_odds ao, source src into l from main_lines where game_id = g.gid and market = 'spread' and line is not null and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
      if not found then continue; end if;
      bl := case when l.line <> 0 and l.line = trunc(l.line) then l.line + 0.5 * sign(l.line) else l.line end;
      if bl = 0 then
        select case when sd = 'home' then home_odds else away_odds end into od from main_odds where game_id = g.gid and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
        if not found then continue; end if;
      else
        od := 1 / (1 / case when sd = 'home' then l.ho else l.ao end + (bl - l.line) * (case when sd = 'home' then 1 else -1 end) * 2 * 0.0175);
      end if;
      insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
      values (g.sport, g.league, g.gid, day, g.st, g.home, g.away, 'pick', 'kr_badge', 'spread', sd, bl, round(od, 2), now(), x || jsonb_build_object('line', l.line, 'src', l.src, 'odds_est', bl <> l.line))
      on conflict (game_id, timing, strategy) do nothing;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.run_kr_badge_mock() from public, anon, authenticated;
select cron.schedule('mock-kr-badge', '6-59/10 * * * *', 'select public.run_kr_badge_mock()');
