-- 012 PASS 48 — 처리한 사람의 역할을 기록에 남긴다 (R-49, D-164)
-- 'STAFF 처리 Action 비율'(EVIDENCE_PLAN §4, 대표 개인의존도 감소)을 이름으로 짐작하지 않고 처리 당시 역할로 센다.
-- 001~011 적용 후 실행. 재실행 안전. 새 프로젝트는 supabase/setup_all.sql 한 번이면 포함된다.
-- 앱은 이 열을 보내지 않는다 — 서버가 로그인 계정의 그 순간 역할로 채운다(위장 불가). 만든 뒤에는 바꿀 수 없다.
-- 적용 전에 쌓인 기록은 actor_role이 비어 있다 → 앱은 '지금 구성원 목록 기준'으로 보충하고 그렇게 밝힌다.
-- 이 파일을 적용하지 않아도 앱은 그대로 동작한다(열을 보내지 않으므로). 그때는 모든 기록이 '지금 구성원 목록 기준'.

alter table public.action_events add column if not exists actor_role text;
alter table public.proof_events add column if not exists actor_role text;

alter table public.action_events drop constraint if exists action_events_actor_role_check;
alter table public.action_events add constraint action_events_actor_role_check check (actor_role is null or actor_role in ('OWNER', 'ADMIN', 'STAFF'));
alter table public.proof_events drop constraint if exists proof_events_actor_role_check;
alter table public.proof_events add constraint proof_events_actor_role_check check (actor_role is null or actor_role in ('OWNER', 'ADMIN', 'STAFF'));

-- 만들 때: 로그인 계정의 그 조직 역할(구성원이 아니거나 로그인 안 했으면 null) · 고칠 때: 처음 값 그대로
create or replace function public.stamp_actor_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.actor_role := public.member_role(new.organization_id);
  else
    new.actor_role := old.actor_role;
  end if;
  return new;
end $$;

drop trigger if exists trg_action_events_actor_role on public.action_events;
create trigger trg_action_events_actor_role before insert or update on public.action_events for each row execute function public.stamp_actor_role();
drop trigger if exists trg_proof_events_actor_role on public.proof_events;
create trigger trg_proof_events_actor_role before insert or update on public.proof_events for each row execute function public.stamp_actor_role();

comment on column public.action_events.actor_role is '처리 당시 역할 (PASS 48): 서버가 로그인 계정의 역할로 채움, 변경 불가 — Evidence Pack 대표 외 처리 비율 (src/lib/evidence-pack.ts)';
comment on column public.proof_events.actor_role is '기록 당시 역할 (PASS 48): 서버가 로그인 계정의 역할로 채움, 변경 불가';
