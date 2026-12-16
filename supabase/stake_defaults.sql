-- 베팅슬립 베팅옵션별 기본 금액 (2026-12-16 사용자 요청)
-- sport = soccer·basketball·volleyball·baseball…, opt = 옵션 이름(슬립 설정 창에 보이는 이름), amount = 원
create table if not exists public.stake_defaults (
  sport text not null,
  opt text not null,
  amount numeric not null,
  updated_at timestamptz not null default now(),
  primary key (sport, opt)
);
alter table public.stake_defaults enable row level security;
do $$ begin
  if not exists (select 1 from pg_policy where polname = 'anon_all_stake_defaults') then
    create policy anon_all_stake_defaults on public.stake_defaults for all using (true) with check (true);
  end if;
end $$;
