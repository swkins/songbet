-- 농구 핸디 크기 구간 모의베팅 (2026-12-21 사용자 요청 — 농구도 모의베팅할 만한 것 더)
--   NBA 크기 룰(정배 7↑ 역배 플핸 · 3.5↓ 정배 마핸)이 모의 +20%라, 구간 경계를 바꿔 보고 KBL·WKBL에도 같은 방식을 건다.
--   시점·기준점 = 배당 흐름 추천(flow_pick)과 같음 (NBA 시작 12시간 전 · KBL·WKBL 4시간 전, 그때 마지막 피나클 핸디).
--   flow_pick 줄이 들어올 때 트리거가 같이 넣는다. 정수 기준점은 .5로 (적특 없음) — 그때 배당은 1.91 가정, 같은 기준점이면 피나클 배당.
--   키 bsz_<리그>_p<n> = 정배 n점 이상이면 역배 플핸 · bsz_<리그>_m<n> = 정배 n점 이하면 정배 마핸 · kbl_size_rule = KBL 크기 룰 (5.5↑ 역배 플핸 · 2.5↓ 정배 마핸 · 그 사이 흐름 추천).
--   채점은 grade_flow_mock_bets (timing 'pick').

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('bsz_nba_p6',  'NBA 정배 6점↑ → 역배 플핸', 'spread', 'pinnacle', '크기 구간 — 시작 12시간 전 피나클 기준점', 651),
 ('bsz_nba_p8',  'NBA 정배 8점↑ → 역배 플핸', 'spread', 'pinnacle', '크기 구간 — 시작 12시간 전 피나클 기준점', 652),
 ('bsz_nba_p10', 'NBA 정배 10점↑ → 역배 플핸', 'spread', 'pinnacle', '크기 구간 — 시작 12시간 전 피나클 기준점', 653),
 ('bsz_nba_m2',  'NBA 정배 2.5점↓ → 정배 마핸', 'spread', 'pinnacle', '크기 구간 — 시작 12시간 전 피나클 기준점', 654),
 ('bsz_nba_m4',  'NBA 정배 4.5점↓ → 정배 마핸', 'spread', 'pinnacle', '크기 구간 — 시작 12시간 전 피나클 기준점', 655),
 ('bsz_kbl_p4',  'KBL 정배 4점↑ → 역배 플핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 661),
 ('bsz_kbl_p6',  'KBL 정배 6점↑ → 역배 플핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 662),
 ('bsz_kbl_p8',  'KBL 정배 8점↑ → 역배 플핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 663),
 ('bsz_kbl_m2',  'KBL 정배 2.5점↓ → 정배 마핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 664),
 ('bsz_kbl_m4',  'KBL 정배 4.5점↓ → 정배 마핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 665),
 ('kbl_size_rule', 'KBL 크기 룰 (5.5↑ 역배 플핸 · 2.5↓ 정배 마핸 · 그 사이 흐름)', 'spread', 'pinnacle', 'NBA 크기 룰을 KBL 점수 폭(σ 11 ≈ NBA의 0.8배)으로 — 흐름 같은 쪽 ★3 · 반대 ★1', 666),
 ('bsz_wkbl_p4', 'WKBL 정배 4점↑ → 역배 플핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 671),
 ('bsz_wkbl_p6', 'WKBL 정배 6점↑ → 역배 플핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 672),
 ('bsz_wkbl_p8', 'WKBL 정배 8점↑ → 역배 플핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 673),
 ('bsz_wkbl_m2', 'WKBL 정배 2.5점↓ → 정배 마핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 674),
 ('bsz_wkbl_m4', 'WKBL 정배 4.5점↓ → 정배 마핸', 'spread', 'pinnacle', '크기 구간 — 시작 4시간 전 피나클 기준점', 675)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

create or replace function public.bsz_rows(b public.mock_bets)
returns setof public.mock_bets language plpgsql stable security definer set search_path to 'public' as $$
declare
  r public.mock_bets; ol record; raw numeric; sz numeric; v_lg text; k record; ns text; nl numeric; no numeric; v numeric; zone text;
begin
  v_lg := case b.league when 'NBA' then 'nba' when 'KBL' then 'kbl' when 'WKBL' then 'wkbl' end;
  if v_lg is null then return; end if;
  select line, home_odds, away_odds into ol from public.odds_lines
   where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at
   order by fetched_at desc limit 1;
  if ol.line is null or ol.line = 0 then return; end if;
  raw := ol.line; sz := abs(raw);
  for k in
    select * from (values
      ('nba','bsz_nba_p6','p',6.0), ('nba','bsz_nba_p8','p',8.0), ('nba','bsz_nba_p10','p',10.0), ('nba','bsz_nba_m2','m',2.5), ('nba','bsz_nba_m4','m',4.5),
      ('kbl','bsz_kbl_p4','p',4.0), ('kbl','bsz_kbl_p6','p',6.0), ('kbl','bsz_kbl_p8','p',8.0), ('kbl','bsz_kbl_m2','m',2.5), ('kbl','bsz_kbl_m4','m',4.5),
      ('kbl','kbl_size_rule','r',0.0),
      ('wkbl','bsz_wkbl_p4','p',4.0), ('wkbl','bsz_wkbl_p6','p',6.0), ('wkbl','bsz_wkbl_p8','p',8.0), ('wkbl','bsz_wkbl_m2','m',2.5), ('wkbl','bsz_wkbl_m4','m',4.5)
    ) t(lg, key, kind, th) where t.lg = v_lg
  loop
    ns := null; zone := null;
    if k.kind = 'p' and sz >= k.th then ns := 'dog';
    elsif k.kind = 'm' and sz <= k.th then ns := 'fav';
    elsif k.kind = 'r' then
      ns := case when sz >= 5.5 then 'dog' when sz <= 2.5 then 'fav' else 'flow' end;
      zone := case ns when 'dog' then 'big_plus' when 'fav' then 'small_minus' else 'flow' end;
    end if;
    continue when ns is null;
    r := b; r.id := null; r.strategy := k.key;
    if ns = 'flow' then
      r.ctx := coalesce(b.ctx, '{}'::jsonb) || jsonb_build_object('zone', zone, 'raw', raw);
      return next r; continue;
    end if;
    -- raw = 홈 기준 핸디 (+ = 홈 플핸). 역배 = 플러스 받는 쪽
    if ns = 'dog' then
      r.side := case when raw > 0 then 'home' else 'away' end;
      nl := case when raw = trunc(raw) then raw + sign(raw) * 0.5 else raw end;
    else
      r.side := case when raw < 0 then 'home' else 'away' end;
      nl := case when raw = trunc(raw) then raw - sign(raw) * 0.5 else raw end;
    end if;
    no := case when nl = raw then (case when r.side = 'home' then ol.home_odds else ol.away_odds end) end;
    if no is null or no <= 1 then no := 1.91; end if;
    r.line := nl; r.odds := no;
    r.ctx := jsonb_build_object('raw', raw, 'flow_side', b.side, 'flow_line', b.line, 'zone', coalesce(zone, case ns when 'dog' then 'big_plus' else 'small_minus' end))
             || case when k.kind = 'r' then jsonb_build_object('stars', case when r.side = b.side then 3 else 1 end) else '{}'::jsonb end;
    r.hit := null; r.push := null; r.profit := null; r.graded_at := null;
    if b.result_home is not null then
      v := (b.result_home - b.result_away) + nl;
      if r.side = 'away' then v := -v; end if;
      r.push := v = 0; r.hit := case when v = 0 then null else v > 0 end;
      r.profit := case when v > 0 then round(no - 1, 3) when v = 0 then 0 else -1 end;
      r.graded_at := b.graded_at;
    end if;
    return next r;
  end loop;
end $$;

create or replace function public.bsz_copy()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                                placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
  select d.league, d.sport, d.game_id, d.game_date, d.start_at, d.home, d.away, d.timing, d.strategy, d.market, d.side, d.line, d.odds,
         d.placed_at, d.ctx, d.result_home, d.result_away, d.hit, d.push, d.profit, d.graded_at
  from public.bsz_rows(new) d
  on conflict (game_id, timing, strategy) do nothing;
  return null;
end $$;

create or replace trigger mock_bets_bsz after insert on public.mock_bets
for each row when (new.league in ('NBA', 'KBL', 'WKBL') and new.timing = 'pick' and new.strategy = 'flow_pick')
execute function public.bsz_copy();

-- 지난 경기 소급 (12/3~)
insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                              placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
select d.league, d.sport, d.game_id, d.game_date, d.start_at, d.home, d.away, d.timing, d.strategy, d.market, d.side, d.line, d.odds,
       d.placed_at, d.ctx || '{"backfill":true}'::jsonb, d.result_home, d.result_away, d.hit, d.push, d.profit, d.graded_at
from public.mock_bets b, lateral public.bsz_rows(b) d
where b.league in ('NBA', 'KBL', 'WKBL') and b.timing = 'pick' and b.strategy = 'flow_pick'
on conflict (game_id, timing, strategy) do nothing;
