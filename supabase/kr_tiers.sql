-- KBL·WKBL 구간 티어 + 성적 쌓기 (2026-12-25 사용자 요청) — 앱 src/lib/krRule.ts가 읽음
--  칸 = 기준점 구간 × 홈/원정 정배. base = 과거 KBL 5시즌·WKBL 5시즌 (scripts/kr_rule_backtest.py, 추정 ±5% 세 번 평균 수익률)
--  새 결과 = 모의베팅 kr_rule_kbl3·kr_rule_wkbl5 채점분 (사용자가 안 건 경기도 모두, 시작 4시간 전 피나클 배당) — 매시 58분 new_*에 쌓기만 한다
--  티어(tier)는 자동으로 안 바뀐다: 2026-27 시즌이 끝나고 2027-28 시작 전에 사용자가 데이터를 보고 직접 바꿈 → update kr_tiers set tier = 'A' where league = 'KBL' and bucket = 5.5 and fav = 'home'
--  score = 그때 참고용 = (과거 경기 × 과거 수익률 + 새 손익 × 100 − 4 × 100) / (과거 경기 + 새 경기 + 100)  (표본이 적으면 −4% 쪽으로 당김)
create table if not exists public.kr_tiers (
  league text not null, bucket numeric not null, fav text not null,
  base_n int not null, base_w int not null, base_roi numeric not null, be numeric not null,
  base_tier text not null, tier text not null,
  new_n int not null default 0, new_w int not null default 0, new_profit numeric not null default 0,
  score numeric, changed_n int not null default 0, changed_at timestamptz,   -- changed_* 안 씀 (자동 조정을 뺌)
  updated_at timestamptz not null default now(),
  primary key (league, bucket, fav));
alter table public.kr_tiers enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where policyname = 'kr_tiers_read') then create policy kr_tiers_read on public.kr_tiers for select using (true); end if;
end $$;

insert into public.kr_tiers (league, bucket, fav, base_n, base_w, base_roi, be, base_tier, tier) values
 ('KBL',1.5,'home',162,78,-2.5,50,'C','C'), ('KBL',2.5,'home',94,50,-3.65,52.6,'C','C'), ('KBL',3.5,'home',101,55,3.73,52.6,'B','B'), ('KBL',4.5,'home',112,61,3.35,52.6,'B','B'),
 ('KBL',5.5,'home',117,68,11.19,52.6,'S','S'), ('KBL',6.5,'home',78,45,5.8,52.6,'A','A'), ('KBL',7.5,'home',92,47,0.88,52.6,'C','C'), ('KBL',9.5,'home',63,28,-14.76,52.6,'X','X'),
 ('KBL',1.5,'away',144,77,3.17,52.6,'B','B'), ('KBL',2.5,'away',100,54,-0.55,52.6,'C','C'), ('KBL',3.5,'away',71,43,14.37,52.6,'A','A'), ('KBL',4.5,'away',49,27,3.22,52.6,'B','B'),
 ('KBL',5.5,'away',68,50,5.67,71,'B','B'), ('KBL',6.5,'away',40,23,17.38,52.6,'A','A'), ('KBL',7.5,'away',35,21,13.55,52.6,'B','B'), ('KBL',9.5,'away',24,10,-30.57,52.6,'X','X')
on conflict (league, bucket, fav) do nothing;
-- 핸디만 (2026-12-25 사용자 요청 — 추천은 언제나 핸디): KBL 승이던 두 칸 + WKBL 5시즌 479경기. 핸디 배당 1.90 가정.
--  DB에 남은 mkt 칸과 WKBL bucket 8 줄은 승 추천을 섞었던 버전의 흔적 — 안 쓴다
insert into public.kr_tiers (league, bucket, fav, base_n, base_w, base_roi, be, base_tier, tier) values
 ('KBL',1.5,'home',162,82,-1.9,52.6,'C','C'),
 ('KBL',5.5,'away',68,37,8.2,52.6,'B','B'),
 ('WKBL',1.5,'home',21,14,25.2,52.6,'A','A'),
 ('WKBL',2.5,'home',26,13,-5.0,52.6,'C','C'),
 ('WKBL',3.5,'home',19,10,-0.9,52.6,'C','C'),
 ('WKBL',4.5,'home',21,13,15.1,52.6,'A','A'),
 ('WKBL',5.5,'home',38,20,-3.3,52.6,'C','C'),
 ('WKBL',6.5,'home',19,10,-4.7,52.6,'C','C'),
 ('WKBL',7.5,'home',34,18,-4.1,52.6,'C','C'),
 ('WKBL',9.5,'home',21,13,21.7,52.6,'B','B'),
 ('WKBL',11.5,'home',61,39,23.2,52.6,'S','S'),
 ('WKBL',1.5,'away',28,18,23.0,52.6,'A','A'),
 ('WKBL',2.5,'away',16,8,2.3,52.6,'C','C'),
 ('WKBL',3.5,'away',18,10,-0.2,52.6,'C','C'),
 ('WKBL',4.5,'away',19,10,-1.8,52.6,'C','C'),
 ('WKBL',5.5,'away',30,19,16.3,52.6,'A','A'),
 ('WKBL',6.5,'away',20,12,-0.3,52.6,'C','C'),
 ('WKBL',7.5,'away',34,21,14.4,52.6,'A','A'),
 ('WKBL',9.5,'away',18,11,-5.4,52.6,'C','C'),
 ('WKBL',11.5,'away',36,21,13.6,52.6,'B','B')
on conflict (league, bucket, fav) do update set base_n = excluded.base_n, base_w = excluded.base_w, base_roi = excluded.base_roi, be = excluded.be, base_tier = excluded.base_tier, tier = excluded.tier;
-- 전환점 하나로 바뀐 칸 (2026-12-25 사용자 요청 — 홈정배 4.5·KBL 원정정배 2.5까지 마핸, 그 위 플핸). 과거 45% 미만이면 X(위험)
insert into public.kr_tiers (league, bucket, fav, base_n, base_w, base_roi, be, base_tier, tier) values
 ('KBL',1.5,'home',162,80,-8.1,52.6,'C','C'),
 ('KBL',2.5,'home',94,44,-6.3,52.6,'C','C'),
 ('KBL',5.5,'away',68,31,-18.2,52.6,'C','C'),
 ('WKBL',2.5,'home',26,13,-5.0,52.6,'C','C'),
 ('WKBL',5.5,'home',38,18,-6.7,52.6,'C','C'),
 ('WKBL',7.5,'home',34,16,-5.9,52.6,'C','C'),
 ('WKBL',9.5,'home',21,8,-31.7,52.6,'X','X'),
 ('WKBL',2.5,'away',16,8,-12.3,52.6,'C','C'),
 ('WKBL',3.5,'away',18,8,-9.8,52.6,'X','X'),
 ('WKBL',6.5,'away',20,8,-9.7,52.6,'X','X'),
 ('WKBL',7.5,'away',34,13,-24.4,52.6,'X','X')
on conflict (league, bucket, fav) do update set base_n = excluded.base_n, base_w = excluded.base_w, base_roi = excluded.base_roi, be = excluded.be, base_tier = excluded.base_tier, tier = excluded.tier;
create or replace function public.refresh_kr_tiers() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update kr_tiers k set new_n = coalesce(m.n, 0), new_w = coalesce(m.w, 0), new_profit = coalesce(m.p, 0), updated_at = now(),
    score = round((k.base_n * k.base_roi + coalesce(m.p, 0) * 100 - 400) / (k.base_n + coalesce(m.n, 0) + 100), 2)
  from kr_tiers k2 left join (
    select b.league, case when b.league = 'WKBL' and (ctx->>'bucket')::numeric > 10.5 then 11.5 when (ctx->>'bucket')::numeric > 8.5 then 9.5 when (ctx->>'bucket')::numeric > 6.5 then 7.5 else (ctx->>'bucket')::numeric end bk,
      ctx->>'fav' fv, count(*) n, count(*) filter (where hit) w, sum(profit) p
    from mock_bets b where strategy in ('kr_rule_kbl3', 'kr_rule_wkbl5') and graded_at is not null and hit is not null and b.game_date >= date '2026-12-25' group by 1, 2, 3) m
  on m.league = k2.league and m.bk = k2.bucket and m.fv = k2.fav
  where k.league = k2.league and k.bucket = k2.bucket and k.fav = k2.fav;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.refresh_kr_tiers() from public, anon, authenticated;
select cron.schedule('kr-tiers', '58 * * * *', 'select public.refresh_kr_tiers()');
select public.refresh_kr_tiers();
