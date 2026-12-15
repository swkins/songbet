-- NBA 예전 방법 세분화 (2026-12-15 사용자 요청 — 좋은 방법만 더 잘게)
-- 부모 방법(dog_all · move_follow1 · tmove_follow2 · fat_model3) 줄이 들어오면
-- 트리거가 같은 베팅을 조건별 세부 방법(nx_*)으로 한 줄씩 복사한다. 채점은 grade_nba_mock_bets가 game_id로 같이 함.

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('nx_dog_h_s',  '역배 · 홈 역배 1~4.5',            'spread', 'NBA 세분화', '전 경기 역배 나눔', 301),
 ('nx_dog_h_m',  '역배 · 홈 역배 5~9.5',            'spread', 'NBA 세분화', '전 경기 역배 나눔', 302),
 ('nx_dog_h_l',  '역배 · 홈 역배 10+',              'spread', 'NBA 세분화', '전 경기 역배 나눔', 303),
 ('nx_dog_a_s',  '역배 · 원정 역배 1~4.5',          'spread', 'NBA 세분화', '전 경기 역배 나눔', 304),
 ('nx_dog_a_m',  '역배 · 원정 역배 5~9.5',          'spread', 'NBA 세분화', '전 경기 역배 나눔', 305),
 ('nx_dog_a_l',  '역배 · 원정 역배 10+',            'spread', 'NBA 세분화', '전 경기 역배 나눔', 306),
 ('nx_dog_mvdog','역배 · 라인이 역배 쪽으로 이동',    'spread', 'NBA 세분화', '오픈 → 그 시점 0.5점+', 307),
 ('nx_dog_mvfav','역배 · 라인이 정배 쪽으로 이동',    'spread', 'NBA 세분화', '오픈 → 그 시점 0.5점+', 308),
 ('nx_mf_dog',   '라인 1점+ 따라감 · 오픈 역배 쪽',  'spread', 'NBA 세분화', '라인 이동 따라감 나눔', 311),
 ('nx_mf_fav',   '라인 1점+ 따라감 · 오픈 정배 쪽',  'spread', 'NBA 세분화', '라인 이동 따라감 나눔', 312),
 ('nx_mf_s',     '라인 따라감 · 1~1.5점 이동',       'spread', 'NBA 세분화', '라인 이동 따라감 나눔', 313),
 ('nx_mf_m',     '라인 따라감 · 2~3점 이동',         'spread', 'NBA 세분화', '라인 이동 따라감 나눔', 314),
 ('nx_mf_l',     '라인 따라감 · 3.5점+ 이동',        'spread', 'NBA 세분화', '라인 이동 따라감 나눔', 315),
 ('nx_mf_h',     '라인 따라감 · 홈 쪽',              'spread', 'NBA 세분화', '라인 이동 따라감 나눔', 316),
 ('nx_mf_a',     '라인 따라감 · 원정 쪽',            'spread', 'NBA 세분화', '라인 이동 따라감 나눔', 317),
 ('nx_tm_over',  '총점 2점+ 따라감 · 오버',          'total',  'NBA 세분화', '총점 이동 따라감 나눔', 321),
 ('nx_tm_under', '총점 2점+ 따라감 · 언더',          'total',  'NBA 세분화', '총점 이동 따라감 나눔', 322),
 ('nx_tm_s',     '총점 따라감 · 2점 이동',           'total',  'NBA 세분화', '총점 이동 따라감 나눔', 323),
 ('nx_tm_m',     '총점 따라감 · 2.5~4.5점 이동',     'total',  'NBA 세분화', '총점 이동 따라감 나눔', 324),
 ('nx_tm_l',     '총점 따라감 · 5점+ 이동',          'total',  'NBA 세분화', '총점 이동 따라감 나눔', 325),
 ('nx_fat_dog',  '모델+피로 3배 · 역배 쪽일 때',     'spread', 'NBA 세분화', '모델+피로 3배 나눔', 331),
 ('nx_fat_fav',  '모델+피로 3배 · 정배 쪽일 때',     'spread', 'NBA 세분화', '모델+피로 3배 나눔', 332)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

-- 부모 줄 하나 → 세부 방법 키 목록
create or replace function public.mock_sub_keys(b public.mock_bets) returns text[]
language plpgsql immutable as $$
declare
  mv numeric := (b.ctx->>'move')::numeric; op numeric := (b.ctx->>'open')::numeric;
  tmv numeric := (b.ctx->>'tmove')::numeric; al numeric := abs(b.line); k text[] := '{}';
begin
  if b.strategy = 'dog_all' then
    k := k || ('nx_dog_' || case b.side when 'home' then 'h' else 'a' end || '_' ||
               case when al <= 4.5 then 's' when al <= 9.5 then 'm' else 'l' end);
    if mv is not null then
      if (b.side = 'home' and mv <= -0.5) or (b.side = 'away' and mv >= 0.5) then k := k || 'nx_dog_mvdog'::text;
      elsif (b.side = 'home' and mv >= 0.5) or (b.side = 'away' and mv <= -0.5) then k := k || 'nx_dog_mvfav'::text; end if;
    end if;
  elsif b.strategy = 'move_follow1' and mv is not null then
    if op is not null and op <> 0 then
      k := k || case when (b.side = 'home') = (op > 0) then 'nx_mf_dog' else 'nx_mf_fav' end;
    end if;
    k := k || case when abs(mv) <= 1.5 then 'nx_mf_s' when abs(mv) <= 3 then 'nx_mf_m' else 'nx_mf_l' end;
    k := k || case b.side when 'home' then 'nx_mf_h' else 'nx_mf_a' end;
  elsif b.strategy = 'tmove_follow2' and tmv is not null then
    k := k || case b.side when 'over' then 'nx_tm_over' else 'nx_tm_under' end;
    k := k || case when abs(tmv) < 2.5 then 'nx_tm_s' when abs(tmv) <= 4.5 then 'nx_tm_m' else 'nx_tm_l' end;
  elsif b.strategy = 'fat_model3' and b.line <> 0 then
    k := k || case when (b.side = 'home') = (b.line > 0) then 'nx_fat_dog' else 'nx_fat_fav' end;
  end if;
  return k;
end $$;

create or replace function public.mock_sub_copy() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                                placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
  select new.league, new.sport, new.game_id, new.game_date, new.start_at, new.home, new.away, new.timing, k, new.market, new.side, new.line, new.odds,
         new.placed_at, new.ctx, new.result_home, new.result_away, new.hit, new.push, new.profit, new.graded_at
  from unnest(public.mock_sub_keys(new)) k
  on conflict (game_id, timing, strategy) do nothing;
  return null;
end $$;

create or replace trigger mock_bets_sub after insert on public.mock_bets
for each row when (new.league = 'NBA' and new.timing in ('pre22', 'close')
  and new.strategy in ('dog_all', 'move_follow1', 'tmove_follow2', 'fat_model3'))
execute function public.mock_sub_copy();

-- 지난 기록 소급 (채점 결과까지 그대로 복사)
insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                              placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
select b.league, b.sport, b.game_id, b.game_date, b.start_at, b.home, b.away, b.timing, k, b.market, b.side, b.line, b.odds,
       b.placed_at, b.ctx, b.result_home, b.result_away, b.hit, b.push, b.profit, b.graded_at
from public.mock_bets b, unnest(public.mock_sub_keys(b)) k
where b.league = 'NBA' and b.timing in ('pre22', 'close')
  and b.strategy in ('dog_all', 'move_follow1', 'tmove_follow2', 'fat_model3')
on conflict (game_id, timing, strategy) do nothing;
