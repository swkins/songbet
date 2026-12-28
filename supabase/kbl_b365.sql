-- KBL 기준 배당 = Bet365 (2026-12-29 사용자 요청 — NBA와 같은 방식). Bet365 핸디가 있는 경기는 통째로 Bet365, 없으면 통째로 피나클. WKBL은 365Scores에 없어 피나클.
create or replace view public.main_lines with (security_invoker = on) as
  select o.id, o.fetched_at, o.league, o.game_date, o.game_id, o.market, o.line, o.home_odds, o.away_odds, o.open_line, o.open_home, o.open_away, o.books, o.source, o.max_stake, false as b365
    from public.odds_lines o
   where o.source = 'pinnacle' and not (o.league in ('NBA', 'KBL') and exists (select 1 from public.b365_lines b where b.game_id = o.game_id and b.market = 'spread'))
  union all
  select l.id, l.fetched_at, l.league, l.game_date, l.game_id, l.market, l.line, l.home_odds, l.away_odds, null::numeric, null::numeric, null::numeric, l.books, 'bet365'::text, null::numeric, false
    from public.b365_lines l
   where l.league in ('NBA', 'KBL') and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread')
  union all   -- Bet365 오픈 기준점 (첫 기록 1분 전, b365 = true)
  select -l.id, l.fetched_at - interval '1 minute', l.league, l.game_date, l.game_id, l.market, l.open_line, l.open_home, l.open_away, null::numeric, null::numeric, null::numeric, l.books, 'bet365'::text, null::numeric, true
    from (select distinct on (game_id, market) * from public.b365_lines where league in ('NBA', 'KBL') order by game_id, market, fetched_at, id) l
   where l.open_line is not null and l.open_home > 1 and l.open_away > 1 and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread');
create or replace view public.main_odds with (security_invoker = on) as
  select o.id, o.fetched_at, o.league, o.game_date, o.game_id, o.source, o.home_odds, o.away_odds, o.match_name, false as b365
    from public.odds_snapshots o
   where o.source = 'pinnacle' and not (o.league in ('NBA', 'KBL') and exists (select 1 from public.b365_lines b where b.game_id = o.game_id and b.market = 'spread'))
  union all
  select l.id, l.fetched_at, l.league, l.game_date, l.game_id, 'bet365'::text, l.home_odds, l.away_odds, l.match_name, false
    from public.b365_odds l
   where l.league in ('NBA', 'KBL') and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread')
  union all
  select -l.id, l.fetched_at - interval '1 minute', l.league, l.game_date, l.game_id, 'bet365'::text, l.open_home, l.open_away, l.match_name, true
    from (select distinct on (game_id) * from public.b365_odds where league in ('NBA', 'KBL') order by game_id, fetched_at, id) l
   where l.open_home > 1 and l.open_away > 1 and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread');
grant select on public.main_lines, public.main_odds to anon, authenticated, service_role;

-- 모의베팅 kr_rule_kbl3(핸디만)·kbl4(지금 추천)·kr_v2도 화면과 같은 기준점으로. WKBL은 뷰에서도 피나클 그대로.
--  Bet365 KBL 배당은 마진이 약 8~9%라 피나클 KBL 평균 마진(4.2%)으로 맞춰 적는다 (krRule.ts KR_ML_MARGIN) — 그 전 기록과 수익률을 견줄 수 있게. ctx.src = 출처
create or replace function public.kr_rule_place(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare sp record; ml record; fav text; dog text; ab numeric; bk numeric; sd text; od numeric; ln numeric; fm numeric; key text := case when p_league = 'KBL' then 'kr_rule_kbl3' else 'kr_rule_wkbl5' end;
begin
  if exists (select 1 from mock_bets where game_id = p_gid and timing = 'pick' and strategy = key) then return 0; end if;
  select line, home_odds, away_odds, source, case when source = 'bet365' then 1.0423 / (1 / home_odds + 1 / away_odds) else 1 end k into sp from main_lines
    where game_id = p_gid and market = 'spread' and fetched_at <= p_asof order by fetched_at desc limit 1;
  if not found then return 0; end if;
  select home_odds, away_odds into ml from main_odds
    where game_id = p_gid and fetched_at <= p_asof and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  fav := case when sp.line < 0 then 'home' when sp.line > 0 then 'away' when ml.away_odds < ml.home_odds then 'away' else 'home' end;
  dog := case when fav = 'home' then 'away' else 'home' end;
  ab := abs(sp.line); bk := greatest(1.5, case when ab = trunc(ab) then ab + 0.5 else ab end);
  fm := case when fav = 'home' then ml.home_odds else ml.away_odds end;
  sd := case when bk <= (case when fav = 'home' then 4.5 when p_league = 'KBL' then 2.5 else 0 end) then fav else dog end;
  ln := case when (sd = 'home') = (sd = fav) then -bk else bk end;
  od := case when sd = 'home' then sp.home_odds else sp.away_odds end / sp.k;
  od := 1 / (1 / od + (bk - ab) * 2 * case when sd = fav then -0.0175 else 0.0175 end);
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values ('basketball', p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'pick', key, 'spread', sd, ln, round(od, 2), p_asof,
    jsonb_build_object('bucket', bk, 'fav', fav, 'pin_line', sp.line, 'src', sp.source, 'fav_ml', fm, 'kind', case when sd = fav then 'minus' else 'plus' end, 'odds_est', (bk <> ab or sp.source = 'bet365')));
  return 1;
end $function$;
create or replace function public.kr_win_place(p_id bigint)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare b record; ml record; sp record; k record; key text; fav text; bk numeric; ph numeric; pf numeric; pc numeric; mk numeric; sd numeric; hp numeric; thr numeric; fo numeric; win boolean; n int;
begin
  select * into b from mock_bets where id = p_id and strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5');
  if not found then return 0; end if;
  key := case when b.league = 'KBL' then 'kr_rule_kbl4' else 'kr_rule_wkbl6' end;
  if exists (select 1 from mock_bets where game_id = b.game_id and timing = 'pick' and strategy = key) then return 0; end if;
  fav := b.ctx->>'fav'; bk := (b.ctx->>'bucket')::numeric; sd := case when b.league = 'KBL' then 12.2 else 11.0 end;
  select home_odds, away_odds, source into ml from main_odds where game_id = b.game_id and fetched_at <= b.placed_at and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  select line, home_odds, away_odds into sp from main_lines where game_id = b.game_id and market = 'spread' and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  select * into k from kr_tiers where league = b.league and kr_tiers.fav = b.ctx->>'fav'
    and bucket = case when b.league = 'WKBL' and bk > 10.5 then 11.5 when bk > 8.5 then 9.5 when bk > 6.5 then 7.5 else bk end;
  win := false;
  if ml.home_odds is not null and sp.line is not null and k.fav_n > 0 then
    ph := (1 / ml.home_odds) / (1 / ml.home_odds + 1 / ml.away_odds);
    fo := case when ml.source = 'bet365' then round(1 / (case when fav = 'home' then ph else 1 - ph end * 1.0423), 4) when fav = 'home' then ml.home_odds else ml.away_odds end;
    pf := case when fav = 'home' then ph else 1 - ph end + (k.fav_w::numeric / k.fav_n - k.fav_mkt) * k.fav_n / (k.fav_n + 50);
    hp := (1 / sp.home_odds) / (1 / sp.home_odds + 1 / sp.away_odds);
    mk := 1 / (1 + exp(-(ln(hp / (1 - hp)) + 1.702 * (b.line - sp.line) / sd)));
    if b.side = 'away' then mk := 1 - mk; end if;
    pc := mk + (k.base_w::numeric / k.base_n - 0.5) * k.base_n / (k.base_n + 50);
    thr := greatest(1.30, ceil(greatest(0.98, 0.95 / mk * pc) / pf * 100 - 0.000001) / 100);
    win := fo >= thr;
  end if;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values (b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', key, 'spread', case when win then fav else b.side end,
    case when win then 0 else b.line end, case when win then round(fo, 2) else b.odds end, b.placed_at, b.ctx || jsonb_build_object('kind', case when win then 'win' else b.ctx->>'kind' end, 'win_over', thr, 'fav_ml', fo));
  get diagnostics n = row_count; return n;
end $function$;
