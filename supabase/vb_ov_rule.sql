-- 배구 추천 = 오버롤 룰 + 오버롤 × 배당 흐름 모의베팅 (2026-12-22 사용자 요청). supabase/ov_mock_bets.sql 다음에 실행
-- ov_now = 화면 추천용 최신 오버롤 (매시 25분 snapshot-predictions mode 'ov'가 36시간 안 배구 경기를 덮어씀, src/lib/vbRule.ts가 읽음)
create table if not exists public.ov_now (
  game_id text primary key, sport text not null, league text not null, game_date date not null, start_at timestamptz not null,
  home text, away text, home_ov numeric, away_ov numeric, diff numeric, updated_at timestamptz not null default now());
alter table public.ov_now enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'ov_now' and policyname = 'ov_now_read') then
    create policy ov_now_read on public.ov_now for select using (true);
  end if;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('vbo_rule','배구 추천 룰 전체 (역배 2점↑ + 정배 1.60~1.99)','spread','사용자 요청 2026-12-22','화면 추천과 같음 (src/lib/vbRule.ts)',281),
 ('vbo_dog','오버롤 높은 역배 & 차 2점↑ → 역배 승','spread','과거 4시즌 65경기 +23%','',282),
 ('vbo_fav','오버롤 높은 정배 & 1.60~1.99 → 정배 승','spread','과거 4시즌 141경기 +3.5%','',283),
 ('vbo_rule_with','추천 룰 & 배당 흐름도 같은 쪽 (0.5%p↑) → 승','spread','사용자 요청 2026-12-22','',284),
 ('vbo_rule_against','추천 룰 & 배당 흐름은 반대쪽 (0.5%p↑) → 추천 팀 승','spread','사용자 요청 2026-12-22','',285),
 ('vbo_rule_still','추천 룰 & 배당 거의 안 움직임 → 승','spread','사용자 요청 2026-12-22','',286),
 ('vbo_agree_ml','오버롤 높은 팀 = 배당 떨어진 팀 (0.5%p↑) → 그 팀 승','spread','사용자 요청 2026-12-22','배당 1.30 이상',287),
 ('vbo_agree2_ml','오버롤 높은 팀 = 크게 떨어진 팀 (2%p↑) → 그 팀 승','spread','사용자 요청 2026-12-22','배당 1.30 이상',288),
 ('vbo_dog_flow','오버롤 높은 역배(차 상관없음) & 역배로 돈 (0.5%p↑) → 역배 승','spread','사용자 요청 2026-12-22','',289),
 ('vbo_dog_flow15','오버롤 높은 역배 & 역배로 돈 (0.5%p↑) → 역배 +1.5','spread','사용자 요청 2026-12-22','배당 = 곡선 추정 0.95/p',290),
 ('vbo_split_o35','오버롤과 배당이 엇갈림 → 3.5 세트 오버','total','사용자 아이디어 2026-12-22','과거 58%로 배당 예상 64%보다 낮았음 · 배당 = 곡선 추정 0.95/p',291),
 ('vbo_split_u45','오버롤과 배당이 엇갈림 → 4.5 세트 언더','total','사용자 요청 2026-12-22','배당 = 곡선 추정 0.95/p',292),
 ('vbo_flow_ml','배당 흐름만 (0.5%p↑) → 떨어진 팀 승','spread','사용자 요청 2026-12-22','오버롤 안 봄 · 배당 1.30 이상',293),
 ('vbo_flow2_ml','배당 흐름만 크게 (2%p↑) → 떨어진 팀 승','spread','사용자 요청 2026-12-22','오버롤 안 봄 · 배당 1.30 이상',294),
 ('vbo_fav14_m','남자부 · 오버롤 2점↑ 높은 정배 & 1.40~1.59 → 정배 승','spread','사용자 요청 2026-12-23','모의베팅만 (추천엔 안 넣음) · 과거 4시즌 오버롤 방식 12가지 중 10가지 플러스(−3~+14%, 29~46경기), 앞 2시즌은 마이너스',295)
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

-- ovb_ml(전 경기 일반승) 줄이 들어오면 같은 시점 ctx(오버롤 차·흐름·승 배당)로 배구 방법들을 같이 넣는다
create or replace function public.mock_bets_vbo() returns trigger
language plpgsql security definer set search_path = public as $$
declare h numeric; a numeric; d numeric; dp numeric; hh boolean; fh boolean; mine numeric; oth numeric; dog boolean; r_dog boolean; r_fav boolean; ph numeric; ds numeric[]; o35 numeric; u45 numeric; p15 numeric; fs text; fo numeric;
begin
  if new.strategy <> 'ovb_ml' or new.timing <> 'ovb' or new.sport <> 'volleyball' then return new; end if;
  h := (new.ctx->'ml'->>0)::numeric; a := (new.ctx->'ml'->>1)::numeric; d := (new.ctx->>'diff')::numeric; dp := coalesce((new.ctx->>'flow')::numeric, 0);
  if h is null or a is null or h = a or d = 0 then return new; end if;
  hh := d > 0; fh := h < a; mine := case when hh then h else a end; oth := case when hh then a else h end; dog := mine > oth;
  r_dog := dog and abs(d) >= 2; r_fav := not dog and mine >= 1.60 and mine < 2.00;
  ph := public.fl_nv(h, a);
  ds := public.vb_set_dist(case when new.league = 'V리그 남자' then 'M' else 'W' end || case when ph >= 0.5 then '_home' else '_away' end, ph);
  o35 := round(0.95 / (1 - ds[1] - ds[6]), 2); u45 := round(0.95 / (1 - ds[3] - ds[4]), 2);
  p15 := round(0.95 / (1 - case when fh then ds[1] + ds[2] else ds[5] + ds[6] end), 2);
  fs := case when dp > 0 then 'home' else 'away' end; fo := case when dp > 0 then h else a end;
  insert into public.mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
  select new.sport, new.league, new.game_id, new.game_date, new.start_at, new.home, new.away, 'ovb', x.k, x.m, x.s, x.l, x.o, new.ctx
  from (values
    ('vbo_rule', 'spread', new.side, 0.0, mine, r_dog or r_fav),
    ('vbo_dog', 'spread', new.side, 0.0, mine, r_dog),
    ('vbo_fav', 'spread', new.side, 0.0, mine, r_fav),
    ('vbo_rule_with', 'spread', new.side, 0.0, mine, (r_dog or r_fav) and abs(dp) >= 0.005 and (dp > 0) = hh),
    ('vbo_rule_against', 'spread', new.side, 0.0, mine, (r_dog or r_fav) and abs(dp) >= 0.005 and (dp > 0) <> hh),
    ('vbo_rule_still', 'spread', new.side, 0.0, mine, (r_dog or r_fav) and abs(dp) < 0.005),
    ('vbo_agree_ml', 'spread', new.side, 0.0, mine, abs(dp) >= 0.005 and (dp > 0) = hh and mine >= 1.30),
    ('vbo_agree2_ml', 'spread', new.side, 0.0, mine, abs(dp) >= 0.02 and (dp > 0) = hh and mine >= 1.30),
    ('vbo_dog_flow', 'spread', new.side, 0.0, mine, dog and abs(dp) >= 0.005 and (dp > 0) = hh),
    ('vbo_dog_flow15', 'spread', new.side, case when hh then 1.5 else -1.5 end, p15, dog and abs(dp) >= 0.005 and (dp > 0) = hh),
    ('vbo_split_o35', 'total', 'over', 3.5, o35, dog),
    ('vbo_split_u45', 'total', 'under', 4.5, u45, dog),
    ('vbo_flow_ml', 'spread', fs, 0.0, fo, abs(dp) >= 0.005 and fo >= 1.30),
    ('vbo_flow2_ml', 'spread', fs, 0.0, fo, abs(dp) >= 0.02 and fo >= 1.30),
    ('vbo_fav14_m', 'spread', new.side, 0.0, mine, new.league = 'V리그 남자' and not dog and abs(d) >= 2 and mine >= 1.40 and mine < 1.60)) x(k, m, s, l, o, ok)
  where x.ok and x.o > 1
  on conflict (game_id, timing, strategy) do nothing;
  return new;
end $$;
create or replace trigger mock_bets_vbo after insert on public.mock_bets for each row execute function public.mock_bets_vbo();
