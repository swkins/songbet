-- 모의베팅 파생 방법 (2026-12-15 사용자 요청)
--  · 좋은 방법은 조건별로 세분화(kind 'sub' → 키 <방법>_sx_<값>[_72])
--  · 나쁜 방법 중 반대 방법이 없는 것은 반대쪽(kind 'rv' → 키 <방법>_rv[_72])
-- 부모 줄이 들어오면 트리거가 복사(세분화) 또는 쪽을 뒤집어(반대) 넣는다. 채점은 기존 채점 함수가 game_id로 같이 한다.
-- 반대쪽 배당은 기록에 없어 피나클 마진 3.5% 가정 추정: 1 / (1.035 − 1/부모 배당).
-- 고른 기준(2026-12-15 성적): 세분화 = 24h·72h 판 모두 플러스이고 표본 큰 것 · 반대 = 수익률 −10% 이하·20건 이상·반대 방법 없음.
-- NBA 예전 방법 세분화(nx_*)는 nba_mock_sub.sql.

create table if not exists public.mock_derive (
  parent text not null, sport text not null, kind text not null check (kind in ('sub', 'rv')),
  dims text[] not null default '{}', primary key (parent, sport, kind));
alter table public.mock_derive enable row level security;

insert into public.mock_derive (parent, sport, kind, dims) values
 -- 축구 세분화 (ha = 홈/원정, sz = 핸디 크기, df = 역배/정배 쪽, ou = 오버/언더)
 ('fl_s_plus_sig','soccer','sub','{ha,sz}'), ('fl_s_plus_sig_72','soccer','sub','{ha,sz}'),
 ('fl_s_draw_dog','soccer','sub','{ha}'), ('fl_s_draw_dog_72','soccer','sub','{ha}'),
 ('fl_s_pb_dog_05','soccer','sub','{ha,sz}'), ('fl_s_pb_dog_05_72','soccer','sub','{ha,sz}'),
 ('fl_s_sg_dog_0','soccer','sub','{ha}'), ('fl_s_sg_dog_0_72','soccer','sub','{ha}'),
 ('fl_s_sg_fav_2_x','soccer','sub','{ha}'), ('fl_s_sg_fav_2_x_72','soccer','sub','{ha}'),
 ('fl_reversal','soccer','sub','{ha,df,sz}'), ('fl_reversal_72','soccer','sub','{ha,df,sz}'),
 ('fl_t_excess_fade','soccer','sub','{ou}'), ('fl_t_excess_fade_72','soccer','sub','{ou}'),
 -- 2026-12-21: 강한 흐름 반대를 역배/정배 쪽으로 (정배 쪽 돈 → 역배 주력 핸디 = 롤링 후보, 과거 5시즌 마감 +1.3%)
 ('fl_fade2','soccer','sub','{df}'), ('fl_fade2_72','soccer','sub','{df}'),
 -- 농구 세분화 (st = 추천 별 수)
 ('fl_t_follow','basketball','sub','{ou}'), ('fl_t_follow2','basketball','sub','{ou}'),
 ('fl_follow','basketball','sub','{ha,df}'), ('fl_follow2','basketball','sub','{ha,df}'),
 ('flow_pick','basketball','sub','{ha,df,st}'),
 -- 축구 반대
 ('fl_s_fw_hi','soccer','rv','{}'), ('fl_s_fw_hi_72','soccer','rv','{}'),
 ('fl_s_fw_w1_4','soccer','rv','{}'), ('fl_s_fw_w1_4_72','soccer','rv','{}'),
 ('fl_s_fw_w15_45','soccer','rv','{}'), ('fl_s_fw_w15_45_72','soccer','rv','{}'),
 ('fl_s_fw_w1_5_72','soccer','rv','{}'), ('fl_s_fw_w2_5_72','soccer','rv','{}'),
 ('fl_s_fw_b_0','soccer','rv','{}'), ('fl_s_fw_b_0_72','soccer','rv','{}'), ('fl_s_fw_b_n','soccer','rv','{}'),
 ('fl_mix_72','soccer','rv','{}'), ('fl_s_pb_draw_0_72','soccer','rv','{}'),
 ('fl_s_fav13_hold','soccer','rv','{}'), ('fl_s_fav13_hold_72','soccer','rv','{}'),
 -- 농구 반대
 ('model_ou','basketball','rv','{}'), ('model_ou_move','basketball','rv','{}'),
 ('kbl_mindless','basketball','rv','{}'), ('fl_reversal','basketball','rv','{}'), ('ov_tier','basketball','rv','{}')
on conflict (parent, sport, kind) do update set dims = excluded.dims;

-- 키 이름: _72 꼬리는 맨 뒤에 둔다 (화면이 _72로 24h/72h 판을 나눈다)
create or replace function public.mock_derive_key(p_parent text, p_mid text) returns text
language sql immutable as $$
  select case when p_parent like '%\_72' then left(p_parent, -3) || p_mid || '_72' else p_parent || p_mid end
$$;

-- 줄 하나의 세분화 값 (dims 순서대로)
create or replace function public.mock_dim_vals(b public.mock_bets, p_dims text[]) returns text[]
language plpgsql immutable as $$
declare v text[] := '{}'; d text; al numeric := abs(b.line); sp text := coalesce(b.sport, 'basketball');
begin
  foreach d in array p_dims loop
    if d = 'ha' and b.market = 'spread' then v := v || case b.side when 'home' then 'h' else 'a' end;
    elsif d = 'ou' and b.market = 'total' then v := v || case b.side when 'over' then 'o' else 'u' end;
    elsif d = 'df' and b.market = 'spread' and b.line <> 0 then
      v := v || case when (b.side = 'home') = (b.line > 0) then 'dog' else 'fav' end;
    elsif d = 'sz' and b.market = 'spread' then
      v := v || case when sp = 'soccer' then case when al <= 0.5 then 'l05' when al <= 1.5 then 'l15' else 'l25' end
                     else case when al <= 4.5 then 's' when al <= 9.5 then 'm' else 'l' end end;
    elsif d = 'st' and (b.ctx->>'stars') ~ '^\d+$' then v := v || ('st' || least((b.ctx->>'stars')::int, 5));
    end if;
  end loop;
  return v;
end $$;

-- 반대쪽 배당 추정 (피나클 마진 3.5%)
create or replace function public.mock_opp_odds(p_odds numeric) returns numeric
language sql immutable as $$
  select case when p_odds is null or 1.035 - 1 / p_odds <= 0.05 then 1.91 else round(1 / (1.035 - 1 / p_odds), 3) end
$$;

-- 부모 줄 → 파생 줄 (채점 결과가 있으면 같이: 세분화는 그대로, 반대는 뒤집어서)
create or replace function public.mock_derive_rows(b public.mock_bets)
returns setof public.mock_bets language plpgsql stable as $$
declare r record; x text; o public.mock_bets; oo numeric;
begin
  for r in select * from public.mock_derive d where d.parent = b.strategy and d.sport = coalesce(b.sport, 'basketball') loop
    if r.kind = 'sub' then
      foreach x in array public.mock_dim_vals(b, r.dims) loop
        o := b; o.id := null; o.strategy := public.mock_derive_key(b.strategy, '_sx_' || x);
        return next o;
      end loop;
    else
      o := b; o.id := null; o.strategy := public.mock_derive_key(b.strategy, '_rv');
      o.side := case b.side when 'home' then 'away' when 'away' then 'home' when 'over' then 'under' else 'over' end;
      oo := public.mock_opp_odds(b.odds); o.odds := oo;
      if b.graded_at is not null then
        o.hit := case when b.hit is null then null else not b.hit end;
        o.profit := case when coalesce(b.push, false) or b.hit is null then 0 when b.hit then -1 else round(oo - 1, 3) end;
      end if;
      return next o;
    end if;
  end loop;
end $$;

create or replace function public.mock_derive_copy() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if pg_trigger_depth() > 1 then return null; end if;
  insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                                placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
  select d.league, d.sport, d.game_id, d.game_date, d.start_at, d.home, d.away, d.timing, d.strategy, d.market, d.side, d.line, d.odds,
         d.placed_at, d.ctx, d.result_home, d.result_away, d.hit, d.push, d.profit, d.graded_at
  from public.mock_derive_rows(new) d
  on conflict (game_id, timing, strategy) do nothing;
  return null;
end $$;

create or replace trigger mock_bets_derive after insert on public.mock_bets
for each row execute function public.mock_derive_copy();

-- 이름표 (화면 표시)
insert into public.mock_strategies (key, label, market, source, note, sort)
select k.key, coalesce(p.label, d.parent) || k.lab, p.market,
       case d.kind when 'sub' then '세분화' else '반대' end,
       case d.kind when 'sub' then coalesce(p.label, d.parent) || ' 나눔' else coalesce(p.label, d.parent) || '의 반대쪽 — 배당은 마진 3.5% 가정 추정' end,
       coalesce(p.sort, 900) + case d.kind when 'sub' then 1 else 2 end
from public.mock_derive d
left join public.mock_strategies p on p.key = d.parent
cross join lateral (
  select public.mock_derive_key(d.parent, '_rv') key, ' · 반대' lab where d.kind = 'rv'
  union all
  select public.mock_derive_key(d.parent, '_sx_' || v.val), ' · ' || v.lab
  from (values ('ha','h','홈'), ('ha','a','원정'), ('ou','o','오버'), ('ou','u','언더'), ('df','dog','역배 쪽'), ('df','fav','정배 쪽'),
               ('st','st1','★1'), ('st','st2','★2'), ('st','st3','★3'), ('st','st4','★4'), ('st','st5','★5')) v(dim, val, lab)
  where d.kind = 'sub' and v.dim = any(d.dims)
  union all
  select public.mock_derive_key(d.parent, '_sx_' || v.val), ' · ' || v.lab
  from (values ('l05','±0.5'), ('l15','±1.5'), ('l25','±2.5')) v(val, lab)
  where d.kind = 'sub' and 'sz' = any(d.dims) and d.sport = 'soccer'
  union all
  select public.mock_derive_key(d.parent, '_sx_' || v.val), ' · ' || v.lab
  from (values ('s','1~4.5'), ('m','5~9.5'), ('l','10+')) v(val, lab)
  where d.kind = 'sub' and 'sz' = any(d.dims) and d.sport = 'basketball'
) k
on conflict (key) do update set label = excluded.label, market = excluded.market, source = excluded.source, note = excluded.note, sort = excluded.sort;

-- 지난 기록 소급
insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds,
                              placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
select d.league, d.sport, d.game_id, d.game_date, d.start_at, d.home, d.away, d.timing, d.strategy, d.market, d.side, d.line, d.odds,
       d.placed_at, d.ctx, d.result_home, d.result_away, d.hit, d.push, d.profit, d.graded_at
from public.mock_bets b, lateral public.mock_derive_rows(b) d
where b.strategy in (select parent from public.mock_derive)
on conflict (game_id, timing, strategy) do nothing;
