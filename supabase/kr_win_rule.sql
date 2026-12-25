-- KBL·WKBL 핸디 vs 정배 일반승 (2026-12-25 사용자 요청) — 앱 src/lib/krRule.ts krWinOver와 같은 계산, 고치면 둘 다
--  kr_tiers.fav_* = 그 칸 과거 정배 일반승 성적 (경기·승·시장 승률 평균, scripts/kr_win_vs_hcap_backtest.py)
--  모의베팅 kr_rule_kbl4·kr_rule_wkbl6 = 지금 추천(승이 나으면 정배 승, 아니면 핸디). 핸디만 갔을 때 = kbl3·wkbl5가 계속 (티어 성적도 이쪽)
alter table public.kr_tiers add column if not exists fav_n int not null default 0, add column if not exists fav_w int not null default 0, add column if not exists fav_mkt numeric not null default 0;
update public.kr_tiers k set fav_n = v.n, fav_w = v.w, fav_mkt = v.m from (values
 ('KBL',1.5,'home',162,84,0.529),
 ('KBL',2.5,'home',94,50,0.567),
 ('KBL',3.5,'home',101,67,0.600),
 ('KBL',4.5,'home',112,73,0.632),
 ('KBL',5.5,'home',117,85,0.664),
 ('KBL',6.5,'home',78,53,0.700),
 ('KBL',7.5,'home',92,72,0.742),
 ('KBL',9.5,'home',63,55,0.817),
 ('KBL',1.5,'away',144,80,0.527),
 ('KBL',2.5,'away',100,57,0.568),
 ('KBL',3.5,'away',71,36,0.600),
 ('KBL',4.5,'away',49,32,0.633),
 ('KBL',5.5,'away',68,50,0.665),
 ('KBL',6.5,'away',40,30,0.700),
 ('KBL',7.5,'away',35,24,0.741),
 ('KBL',9.5,'away',24,21,0.831),
 ('WKBL',1.5,'home',21,15,0.523),
 ('WKBL',2.5,'home',26,14,0.567),
 ('WKBL',3.5,'home',19,13,0.601),
 ('WKBL',4.5,'home',21,14,0.633),
 ('WKBL',5.5,'home',38,29,0.662),
 ('WKBL',6.5,'home',19,14,0.704),
 ('WKBL',7.5,'home',34,26,0.744),
 ('WKBL',9.5,'home',21,18,0.790),
 ('WKBL',11.5,'home',61,53,0.874),
 ('WKBL',1.5,'away',28,11,0.525),
 ('WKBL',2.5,'away',16,9,0.568),
 ('WKBL',3.5,'away',18,12,0.597),
 ('WKBL',4.5,'away',19,10,0.631),
 ('WKBL',5.5,'away',30,20,0.663),
 ('WKBL',6.5,'away',20,16,0.702),
 ('WKBL',7.5,'away',34,30,0.745),
 ('WKBL',9.5,'away',18,12,0.797),
 ('WKBL',11.5,'away',36,31,0.867)
) v(l, b, f, n, w, m) where k.league = v.l and k.bucket = v.b and k.fav = v.f;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('kr_rule_kbl4', 'KBL 룰 (지금 추천): 핸디 기본 · 정배 승이 나으면 승', 'spread', '사용자 룰', '시작 4시간 전 피나클, 정배 승 배당이 기준(1.30 이상) 넘으면 정배 승', 0),
 ('kr_rule_wkbl6', 'WKBL 룰 (지금 추천): 핸디 기본 · 정배 승이 나으면 승', 'spread', '사용자 룰', '시작 4시간 전 피나클, 정배 승 배당이 기준(1.30 이상) 넘으면 정배 승', 0)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;
update public.mock_strategies set label = 'KBL 룰 (핸디만): 홈 정배 4.5·원정 정배 2.5까지 마핸 · 그 위 플핸' where key = 'kr_rule_kbl3';
update public.mock_strategies set label = 'WKBL 룰 (핸디만): 홈 정배 4.5까지 마핸 · 그 위와 원정 정배는 플핸' where key = 'kr_rule_wkbl5';

-- 핸디만 모의베팅(kbl3·wkbl5) 줄을 보고 같은 시점에 승/핸디 하나를 넣는다
create or replace function public.kr_win_place(p_id bigint) returns int language plpgsql security definer set search_path = public as $$
declare b record; ml record; sp record; k record; key text; fav text; bk numeric; ph numeric; pf numeric; pc numeric; mk numeric; sd numeric; hp numeric; thr numeric; fo numeric; win boolean; n int;
begin
  select * into b from mock_bets where id = p_id and strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5');
  if not found then return 0; end if;
  key := case when b.league = 'KBL' then 'kr_rule_kbl4' else 'kr_rule_wkbl6' end;
  if exists (select 1 from mock_bets where game_id = b.game_id and timing = 'pick' and strategy = key) then return 0; end if;
  fav := b.ctx->>'fav'; bk := (b.ctx->>'bucket')::numeric; sd := case when b.league = 'KBL' then 12.2 else 11.0 end;
  select home_odds, away_odds into ml from odds_snapshots where game_id = b.game_id and source = 'pinnacle' and fetched_at <= b.placed_at and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  select line, home_odds, away_odds into sp from odds_lines where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at order by fetched_at desc limit 1;
  select * into k from kr_tiers where league = b.league and kr_tiers.fav = b.ctx->>'fav'
    and bucket = case when b.league = 'WKBL' and bk > 10.5 then 11.5 when bk > 8.5 then 9.5 when bk > 6.5 then 7.5 else bk end;
  win := false;
  if ml.home_odds is not null and sp.line is not null and k.fav_n > 0 then
    ph := (1 / ml.home_odds) / (1 / ml.home_odds + 1 / ml.away_odds);
    fo := case when fav = 'home' then ml.home_odds else ml.away_odds end;
    pf := case when fav = 'home' then ph else 1 - ph end + (k.fav_w::numeric / k.fav_n - k.fav_mkt) * k.fav_n / (k.fav_n + 50);
    hp := (1 / sp.home_odds) / (1 / sp.home_odds + 1 / sp.away_odds);
    mk := 1 / (1 + exp(-(ln(hp / (1 - hp)) + 1.702 * (b.line - sp.line) / sd)));   -- 홈이 b.line 핸디를 넘을 확률
    if b.side = 'away' then mk := 1 - mk; end if;
    pc := mk + (k.base_w::numeric / k.base_n - 0.5) * k.base_n / (k.base_n + 50);
    thr := greatest(1.30, ceil(greatest(0.98, 0.95 / mk * pc) / pf * 100 - 0.000001) / 100);
    win := fo >= thr;
  end if;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values (b.sport, b.league, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', key, 'spread', case when win then fav else b.side end,
    case when win then 0 else b.line end, case when win then fo else b.odds end, b.placed_at, b.ctx || jsonb_build_object('kind', case when win then 'win' else b.ctx->>'kind' end, 'win_over', thr, 'fav_ml', fo));
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.kr_win_place(bigint) from public, anon, authenticated;
create or replace function public.kr_win_copy() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.kr_win_place(new.id); return null; end $$;
revoke all on function public.kr_win_copy() from public, anon, authenticated;
create or replace trigger mock_bets_kr_win after insert on public.mock_bets for each row when (new.strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5')) execute function public.kr_win_copy();
-- 소급 (12/3~) + 채점
select sum(public.kr_win_place(id)) from mock_bets where strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5');
update mock_bets b set result_home = r.hs, result_away = r.aws, graded_at = now(), push = false,
  hit = ((r.hs - r.aws) + b.line > 0) = (b.side = 'home'),
  profit = case when ((r.hs - r.aws) + b.line > 0) = (b.side = 'home') then round(b.odds - 1, 3) else -1 end
from (select game_id, max(result_home) hs, max(result_away) aws from mock_bets where strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5') and result_home is not null group by 1) r
where b.strategy in ('kr_rule_kbl4', 'kr_rule_wkbl6') and b.game_id = r.game_id and b.graded_at is null;
