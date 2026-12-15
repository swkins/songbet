-- 가계부 (2026-12-15 사용자 요청 — 분석 오른쪽 '가계부' 탭, 지출 위주)
-- household_fixed: 매달 고정 항목(구독비·전기세 등) — 금액만 달마다 입력
-- household_entries: 내역 한 줄 (fixed_id가 있으면 그 달 고정 항목 입력분)
create table if not exists public.household_fixed (
  id bigint generated always as identity primary key,
  name text not null,
  category text not null default '고정비',
  default_amount bigint,          -- 지난달 금액 미리 채우기용 (없으면 빈칸)
  pay_day int,                    -- 매달 나가는 날 (표시·정렬용)
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.household_entries (
  id bigint generated always as identity primary key,
  entry_date date not null default (now() at time zone 'Asia/Seoul')::date,
  type text not null default 'expense' check (type in ('expense','income')),
  amount bigint not null,
  category text not null default '기타',
  memo text,
  fixed_id bigint references public.household_fixed(id) on update cascade,
  fixed_month text,               -- 'YYYY-MM' (고정 항목 입력분만)
  created_at timestamptz not null default now()
);
create unique index if not exists household_entries_fixed_month on public.household_entries(fixed_id, fixed_month) where fixed_id is not null;
create index if not exists household_entries_date on public.household_entries(entry_date);
alter table public.household_fixed enable row level security;
alter table public.household_entries enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename='household_fixed' and policyname='anon_all_household_fixed') then
    create policy anon_all_household_fixed on public.household_fixed for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename='household_entries' and policyname='anon_all_household_entries') then
    create policy anon_all_household_entries on public.household_entries for all using (true) with check (true);
  end if;
end $$;
