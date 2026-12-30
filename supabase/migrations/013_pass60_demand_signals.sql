-- 013 PASS 60 — 국가별 수요: 확정 선주문·문의 (D-178)
-- 나라별 확정 선주문(PREORDER)과 문의·예상(INQUIRY)을 사람이 입력한다. 앱이 재고·생산기간·최소수량과 맞대어
-- '재고로 충족 · 생산 추천 · 납기 불가 · 보류'를 계산한다 (계산은 앱, 이 표는 입력 기록만).
-- 001~012 적용 후 실행. 재실행 안전. 없으면 앱은 국가별 수요 화면에서 입력을 막고 안내한다.
-- 권한: 보기 = 구성원 누구나(생산 판단 공유), 입력·고치기·지우기 = 대표·관리자 (상품·거래처 수정과 같음).

create table if not exists public.demand_signals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  country text not null check (char_length(btrim(country)) between 1 and 40),
  product_id uuid not null references public.products(id) on delete cascade,
  kind text not null check (kind in ('PREORDER', 'INQUIRY')),
  quantity integer not null check (quantity between 1 and 10000000),
  due_on date,
  counterparty text check (char_length(counterparty) <= 80),
  note text check (char_length(note) <= 200),
  status text not null default 'OPEN' check (status in ('OPEN', 'DONE', 'CANCELLED')),
  created_by uuid default auth.uid(),
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_demand_signals_org on public.demand_signals(organization_id, status, due_on);

-- 기록자·시각은 로그인 계정·서버 시각 (위장 불가). 고칠 때 만든 사람·시각·조직은 바뀌지 않는다
create or replace function public.guard_demand_signal()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_by_email := (select email from auth.users where id = auth.uid());
    new.created_at := now();
  else
    new.organization_id := old.organization_id;
    new.created_by := old.created_by;
    new.created_by_email := old.created_by_email;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_demand_signal_guard on public.demand_signals;
create trigger trg_demand_signal_guard before insert or update on public.demand_signals for each row execute function public.guard_demand_signal();

alter table public.demand_signals enable row level security;
drop policy if exists demand_select on public.demand_signals;
create policy demand_select on public.demand_signals for select
  using (public.is_member(organization_id));
drop policy if exists demand_insert on public.demand_signals;
create policy demand_insert on public.demand_signals for insert
  with check (public.member_role(organization_id) in ('OWNER', 'ADMIN'));
drop policy if exists demand_update on public.demand_signals;
create policy demand_update on public.demand_signals for update
  using (public.member_role(organization_id) in ('OWNER', 'ADMIN'))
  with check (public.member_role(organization_id) in ('OWNER', 'ADMIN'));
drop policy if exists demand_delete on public.demand_signals;
create policy demand_delete on public.demand_signals for delete
  using (public.member_role(organization_id) in ('OWNER', 'ADMIN'));
