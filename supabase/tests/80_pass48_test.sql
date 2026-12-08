-- 012 처리 당시 역할 기록 검증 (10~70 이후 실행, 같은 조직 사용)
\set ON_ERROR_STOP 1
select id as org from organizations where name = '가연 Test Org' \gset

-- 012 적용 전 기록은 비어 있음 (10_rls_test가 만든 기록)
select tests.eq((select count(*) from action_events where actor_role is not null)::int, 0, '적용 전 상태 변경 기록 — 역할 비어 있음');

-- STAFF: 보내지 않아도 서버가 STAFF로 채움 · 다른 역할을 보내도 STAFF
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select tests.eq(tests.affected(format($$insert into action_events(id, organization_id, growth_action_id, from_status, to_status, actor_name) values ('50000000-0000-0000-0000-000000000001', %L, '30000000-0000-0000-0000-000000000001', 'IN_PROGRESS', 'DONE', 'staff@test.local')$$, :'org')), 1, 'STAFF: 완료 기록');
select tests.eq(tests.affected(format($$insert into action_events(id, organization_id, growth_action_id, from_status, to_status, actor_name, actor_role) values ('50000000-0000-0000-0000-000000000002', %L, '30000000-0000-0000-0000-000000000001', 'IN_PROGRESS', 'DONE', 'staff@test.local', 'OWNER')$$, :'org')), 1, 'STAFF: 역할을 OWNER로 보낸 기록');
select tests.eq(tests.affected(format($$insert into proof_events(id, organization_id, event_type, trigger, decision, decision_method, data_source, actor_role) values ('40000000-0000-0000-0000-000000000048', %L, 'MANUAL', 't', 'd', 'HUMAN', 'MANUAL', 'OWNER')$$, :'org')), 1, 'STAFF: Proof 기록');
commit;
select tests.eq((select count(*) from action_events where id in ('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002') and actor_role = 'STAFF')::int, 2, '서버가 STAFF로 채움 (보낸 OWNER 무시 — 위장 불가)');
select tests.eq((select (actor_role = 'STAFF')::int from proof_events where id = '40000000-0000-0000-0000-000000000048'), 1, 'Proof도 기록 당시 역할 STAFF');

-- ADMIN · OWNER: 각자 역할
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select tests.eq(tests.affected(format($$insert into action_events(id, organization_id, growth_action_id, from_status, to_status, actor_name) values ('50000000-0000-0000-0000-000000000003', %L, '30000000-0000-0000-0000-000000000001', 'REVIEWED', 'IN_PROGRESS', 'admin@test.local')$$, :'org')), 1, 'ADMIN: 착수 기록');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select tests.eq(tests.affected(format($$insert into action_events(id, organization_id, growth_action_id, from_status, to_status, actor_name) values ('50000000-0000-0000-0000-000000000004', %L, '30000000-0000-0000-0000-000000000001', 'IN_PROGRESS', 'DONE', 'owner@test.local')$$, :'org')), 1, 'OWNER: 완료 기록');
-- OWNER가 Proof를 확정해도(고침) 기록 당시 역할은 그대로, 역할을 바꾸려 해도 그대로
select tests.eq(tests.affected($$update proof_events set status = 'RESULT_CONFIRMED', result_confirmed_at = now(), actor_role = 'OWNER' where id = '40000000-0000-0000-0000-000000000048'$$), 1, 'OWNER: STAFF가 기록한 Proof 확정');
commit;
select tests.eq((select (actor_role = 'ADMIN')::int from action_events where id = '50000000-0000-0000-0000-000000000003'), 1, 'ADMIN 기록 = ADMIN');
select tests.eq((select (actor_role = 'OWNER')::int from action_events where id = '50000000-0000-0000-0000-000000000004'), 1, 'OWNER 기록 = OWNER');
select tests.eq((select (actor_role = 'STAFF' and status = 'RESULT_CONFIRMED')::int from proof_events where id = '40000000-0000-0000-0000-000000000048'), 1, '확정 뒤에도 기록 당시 역할 STAFF (바꿀 수 없음)');

