-- DB 용량 표시 (2026-12-22 사용자 요청 — 분석 탭 '업데이트 현황' 맨 위, Supabase · 네온 둘 다)
-- 네온(songbet-archive) 쪽 뷰 public.v_db_size(name, bytes; '__total__' = 전체)를 postgres_fdw(neon_archive)로 읽는다. 네온에서 한 번:
--   create or replace view public.v_db_size as select '__total__'::text as name, pg_database_size(current_database())::bigint as bytes
--     union all select c.relname::text, pg_total_relation_size(c.oid)::bigint from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','m');
-- 네온은 쉬다가 깨어나므로 화면에서 바로 부르지 않고 하루 한 번 기록만 읽는다. Supabase는 화면을 열 때 바로 잰다.
create foreign table if not exists neon.v_db_size (name text, bytes bigint) server neon_archive options (schema_name 'public', table_name 'v_db_size');

create table if not exists public.db_size_log (
  day date not null, src text not null, bytes bigint not null, tables jsonb, at timestamptz not null default now(), primary key (day, src)
);
alter table public.db_size_log enable row level security;   -- 정책 없음: 아래 rpc로만 읽는다

create or replace function public.db_size_top() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_agg(jsonb_build_object('name', name, 'bytes', bytes) order by bytes desc) from (
    select c.relname::text as name, pg_total_relation_size(c.oid) as bytes from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'm') order by 2 desc limit 5) x
$$;

create or replace function public.log_db_size() returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Seoul')::date; b bigint; t jsonb;
begin
  insert into db_size_log (day, src, bytes, tables) values (d, 'supabase', pg_database_size(current_database()), db_size_top())
    on conflict (day, src) do update set bytes = excluded.bytes, tables = excluded.tables, at = now();
  begin
    select max(bytes) filter (where name = '__total__') into b from neon.v_db_size;
    select jsonb_agg(jsonb_build_object('name', name, 'bytes', bytes) order by bytes desc) into t
      from (select name, bytes from neon.v_db_size where name <> '__total__' order by bytes desc limit 5) x;
    if b is not null then
      insert into db_size_log (day, src, bytes, tables) values (d, 'neon', b, t)
        on conflict (day, src) do update set bytes = excluded.bytes, tables = excluded.tables, at = now();
    end if;
  exception when others then raise warning 'neon size: %', sqlerrm;   -- 네온이 안 열려도 Supabase 기록은 남긴다
  end;
end $$;

create or replace function public.db_size_status() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'supabase', jsonb_build_object('bytes', pg_database_size(current_database()), 'at', now(), 'tables', db_size_top()),
    'neon', (select jsonb_build_object('bytes', bytes, 'at', at, 'tables', tables) from db_size_log where src = 'neon' order by day desc limit 1),
    'log', (select jsonb_agg(jsonb_build_object('day', day, 'src', src, 'bytes', bytes, 'at', at) order by day) from db_size_log where day >= current_date - 8))
$$;
revoke execute on function public.log_db_size() from public, anon, authenticated;
revoke execute on function public.db_size_top() from public, anon, authenticated;
grant execute on function public.db_size_status() to anon, authenticated;

select cron.schedule('db-size-log', '7 20 * * *', 'select public.log_db_size()');   -- 매일 05:07 KST (04:47 자동 정리 뒤)
select public.log_db_size();
