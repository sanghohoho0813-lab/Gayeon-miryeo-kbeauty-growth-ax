// 단위 검사 — PASS 48 (D-164): Evidence Pack 처리 참여 역할 · 대표 외 완료 비율 (EVIDENCE_PLAN §4 '대표 개인의존도 감소')
//   역할은 이름으로 짐작하지 않는다: 처리 당시 기록(migration 012) → 지금 구성원 목록(이메일) → Demo 역할 이름 → 확인 불가.
//   node qa/unit48.mjs
import { check, summary } from "./lib.mjs";
import { loadLib } from "./load-ts.mjs";

const P = await loadLib("evidence-pack.ts");
const L = await loadLib("data/live-source.ts");
const TODAY = "2026-12-09";
const PILOT = "2026-09-07"; // Week 13 → 묶음은 Week 0~12
const base = (over = {}) => ({ org: { name: "t", pilotStartedOn: PILOT, axOwnerName: "대표" }, products: [], inventory: [], production: [], channels: [], sales: [], b2b: [], exports: [], customers: [], customerEvents: [], actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], loadedAt: "", ...over });
const at = (week, day = 1) => { const d = new Date(Date.parse(`${PILOT}T03:00:00.000Z`) + (7 * week + day) * 86_400_000); return d.toISOString(); };
let n = 0;
const ev = (week, to, actorName, actorRole) => ({ id: `e${n++}`, growthActionId: `a${n}`, fromStatus: to === "DONE" ? "IN_PROGRESS" : "REVIEWED", toStatus: to, note: null, actorName, createdAt: at(week), ...(actorRole === undefined ? {} : { actorRole }) });
const proof = (week, actorName, actorRole) => ({ id: `p${n++}`, eventType: "MANUAL", trigger: "t", decision: "d", decisionMethod: "HUMAN", why: "", humanApproval: "", action: "", result: "", kpiBefore: [], kpiAfter: [], dataSource: "SUPABASE LIVE", actorName, createdAt: at(week), status: "RECORDED", ...(actorRole === undefined ? {} : { actorRole }) });

// ── 역할 찾기 순서
{
  const members = new Map([["owner@x.kr", "OWNER"], ["staff@x.kr", "STAFF"]]);
  const r = (name, rec, live = true) => P.resolveActorRole(name, rec, members, live);
  check("처리 당시 기록이 먼저 — 지금 목록이 달라도", JSON.stringify(r("staff@x.kr", "ADMIN")) === JSON.stringify({ role: "ADMIN", source: "recorded" }));
  check("기록이 없으면 지금 구성원 목록(이메일, 대소문자·공백 무시)", JSON.stringify(r(" Owner@X.kr ", null)) === JSON.stringify({ role: "OWNER", source: "members" }));
  check("목록에 없는 사람 — 확인 불가", JSON.stringify(r("left@x.kr", undefined)) === JSON.stringify({ role: null, source: null }));
  check("Demo 역할 이름은 Demo에서만", r("직원 (Demo)", null, false).role === "STAFF" && r("직원 (Demo)", null, false).source === "name" && r("직원 (Demo)", null, true).role === null);
  check("이름에 '대표'가 들어가도 짐작하지 않음", P.resolveActorRole("대표님", null, null, false).role === null && P.resolveActorRole("김대표", null, null, true).role === null);
  check("시스템 기록은 확인 불가", P.resolveActorRole("시스템 (RULE)", null, members, false).role === null);
}

// ── Live — 기록된 역할 + 구성원 목록 보충
{
  const actionEvents = [
    ev(1, "IN_PROGRESS", "owner@x.kr", "OWNER"), ev(1, "DONE", "owner@x.kr", "OWNER"), ev(2, "DONE", "owner@x.kr", "OWNER"), ev(3, "DONE", "owner@x.kr", "OWNER"), ev(4, "DONE", "staff@x.kr", "STAFF"),
    ev(9, "DONE", "staff@x.kr", "STAFF"), ev(10, "DONE", "admin@x.kr", "ADMIN"), ev(11, "DONE", "owner@x.kr", "OWNER"), ev(12, "DONE", "staff@x.kr", null), // 마지막: 012 적용 전 기록 → 목록으로
    ev(12, "DONE", "left@x.kr", null), // 구성원에서 빠진 사람 → 확인 불가
    ev(5, "REVIEWED", "staff@x.kr", "STAFF"), // 착수·완료가 아니면 세지 않음
  ];
  const proofEvents = [proof(3, "staff@x.kr", "STAFF"), proof(10, "admin@x.kr", null)];
  const s = base({ actionEvents, proofEvents });
  const members = [{ email: "owner@x.kr", role: "OWNER" }, { email: "admin@x.kr", role: "ADMIN" }, { email: "staff@x.kr", role: "STAFF" }];
  const pk = P.buildEvidencePack(s, TODAY, true, { members });
  const d = pk.delegation;
  check("완료 — 대표 4 · 관리자 1 · 직원 3 · 확인 불가 1", d.done.OWNER === 4 && d.done.ADMIN === 1 && d.done.STAFF === 3 && d.done.unknown === 1, JSON.stringify(d.done));
  check("대표 외 완료 비율 = 4/8 (확인 불가는 분모에서 뺌)", d.othersShare === 0.5 && d.othersKnown === 8, String(d.othersShare));
  check("착수 — 대표 1 · Proof — 직원 1 · 관리자 1(목록)", d.started.OWNER === 1 && d.started.STAFF === 0 && d.proofs.STAFF === 1 && d.proofs.ADMIN === 1);
  check("역할 출처 — 기록 9 · 목록 2 · 확인 불가 1 (착수·완료·Proof만)", d.sources.recorded === 9 && d.sources.members === 2 && d.sources.name === 0 && d.sources.unknown === 1, JSON.stringify(d.sources));
  check("처음 4주(Week 1~4) 1/4 → 마지막 4주(Week 9~12) 3/4 (확인 불가 뺌)", d.trend && d.trend.early.label === "Week 1~4" && d.trend.recent.label === "Week 9~12" && d.trend.early.share === 0.25 && d.trend.recent.share === 0.75 && d.trend.early.known === 4 && d.trend.recent.known === 4, JSON.stringify(d.trend));
  const w12 = pk.weeks.find((w) => w.week === 12), w1 = pk.weeks.find((w) => w.week === 1);
  check("주별 — Week 12 대표 외 1 · 확인 불가 1 · Week 1 대표 1", w12.doneByOthers === 1 && w12.doneByOwner === 0 && w12.doneRoleUnknown === 1 && w1.doneByOwner === 1 && w1.doneByOthers === 0, JSON.stringify([w1, w12].map((w) => [w.doneByOwner, w.doneByOthers, w.doneRoleUnknown])));
  check("주별 합 = 완료 수", pk.weeks.every((w) => w.doneByOwner + w.doneByOthers + w.doneRoleUnknown === w.actionsDone));
  const staff = pk.people.find((x) => x.name === "staff@x.kr"), left = pk.people.find((x) => x.name === "left@x.kr");
  check("사람별 — 역할과 출처(가장 최근 기록) · 빠진 사람은 확인 불가", staff.role === "STAFF" && staff.roleSource === "members" && left.role === null && left.roleSource === null, JSON.stringify([staff, left]));
  check("채워야 할 것 — 역할을 모르는 처리 1건", pk.gaps.some((g) => /역할을 확인할 수 없는 처리 기록 1건/.test(g)), pk.gaps.join(" | "));
  const csv = P.packWeeksCsv(pk);
  check("주별 CSV — 완료(대표)·완료(대표 외)·완료(역할 모름) 열", ["완료(대표)", "완료(대표 외)", "완료(역할 모름)"].every((k) => k in csv[0]) && csv.reduce((a, r) => a + Number(r["완료(대표 외)"] || 0), 0) === 4);
  // 구성원 목록을 못 받으면(직원 화면 등) 기록된 역할만
  const noList = P.buildEvidencePack(s, TODAY, true, { members: null }).delegation;
  check("구성원 목록 없음 — 기록된 역할만 · 나머지 확인 불가", noList.sources.members === 0 && noList.sources.unknown === 3 && noList.done.unknown === 2 && noList.done.STAFF === 2);
}

// ── 겹치면 처음·최근 비교 안 함 · 완료 없음
{
  const s = base({ org: { name: "t", pilotStartedOn: "2026-11-02", axOwnerName: "대표" }, actionEvents: [] });
  const pk = P.buildEvidencePack(s, TODAY, true, { members: [] });
  check("Week 5 — 처음 4주와 최근 4주가 겹쳐 비교하지 않음 · 완료 없으면 비율 없음", pk.currentWeek === 5 && pk.delegation.trend === null && pk.delegation.othersShare === null && pk.delegation.othersKnown === 0);
}

// ── Pilot 미지정 — 12~9주 전 vs 최근 4주
{
  const t0 = Date.parse(`${TODAY}T03:00:00.000Z`);
  const ago = (days) => new Date(t0 - days * 86_400_000).toISOString();
  const actionEvents = [
    { id: "x1", growthActionId: "a", fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "대표 (Demo)", createdAt: ago(84) },
    { id: "x2", growthActionId: "b", fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "직원 (Demo)", createdAt: ago(3) },
    { id: "x3", growthActionId: "c", fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "관리자 (Demo)", actorRole: "ADMIN", createdAt: ago(10) },
  ];
  const pk = P.buildEvidencePack(base({ org: { name: "t", pilotStartedOn: null }, actionEvents }), TODAY, false);
  check("Demo — 역할 이름 2건 · 기록 1건", pk.delegation.sources.name === 2 && pk.delegation.sources.recorded === 1 && pk.delegation.done.OWNER === 1 && pk.delegation.done.STAFF === 1 && pk.delegation.done.ADMIN === 1);
  check("Pilot 미지정 비교 — '12~9주 전' 0% → '최근 4주' 100%", pk.delegation.trend?.early.label === "12~9주 전" && pk.delegation.trend.early.share === 0 && pk.delegation.trend.recent.label === "최근 4주" && pk.delegation.trend.recent.share === 1, JSON.stringify(pk.delegation.trend));
}

// ── Live 행 → 화면 모양: actor_role (012 적용 전이면 열이 없음 → null)
{
  const a = L.toActionEvent({ id: "1", growth_action_id: "g", from_status: "IN_PROGRESS", to_status: "DONE", note: null, actor_name: "a@x", actor_role: "STAFF", created_at: "2026-12-01T00:00:00Z" });
  const b = L.toActionEvent({ id: "2", growth_action_id: "g", from_status: null, to_status: "NEW", note: null, actor_name: "b@x", created_at: "2026-12-01T00:00:00Z" });
  const c = L.toActionEvent({ id: "3", growth_action_id: "g", from_status: null, to_status: "NEW", note: null, actor_name: "c@x", actor_role: "BOSS", created_at: "2026-12-01T00:00:00Z" });
  const pr = L.toProof({ id: "p", event_type: "MANUAL", trigger: "t", decision: "d", decision_method: "HUMAN", kpi_before: [], kpi_after: [], data_source: "SUPABASE LIVE", actor_name: "a@x", actor_role: "ADMIN", created_at: "2026-12-01T00:00:00Z", status: "RECORDED" });
  check("Live 행 — actor_role → actorRole · 열이 없으면 null · 정해지지 않은 값은 null", a.actorRole === "STAFF" && b.actorRole === null && c.actorRole === null && pr.actorRole === "ADMIN");
}

summary("unit48 (Evidence Pack 처리 참여 역할 · 대표 외 완료 비율)");
