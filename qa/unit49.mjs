// 단위 검사 — PASS 49 (D-165): 12주 계획 판정 — EVIDENCE_PLAN §2의 '완료 판정'을 기록으로
//   node qa/unit49.mjs
import { check, summary } from "./lib.mjs";
import { loadLib } from "./load-ts.mjs";

const P = await loadLib("evidence-pack.ts");
const N = await loadLib("notifications.ts");
const { buildModel } = await loadLib("model.ts");
const PILOT = "2026-09-07"; // 월요일. W0 끝 09-13 · W1~4 끝 10-11 · W5~8 끝 11-08 · W9~12 끝 12-06
const base = (over = {}) => ({ org: { name: "t", pilotStartedOn: PILOT, axOwnerName: "담당" }, products: [], inventory: [], production: [], channels: [], sales: [], b2b: [], exports: [], customers: [], customerEvents: [], actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], importBatches: [], loadedAt: "", ...over });
const kst = (day, hh = 12) => new Date(Date.parse(`${day}T${String(hh).padStart(2, "0")}:00:00+09:00`)).toISOString();
const bl = (kpiKey, day, value, unit, sup) => ({ id: `b-${kpiKey}-${day}`, kpiKey, value, unit, method: "검수", source: "SELF_REPORT", lockedBy: "대표", lockedAt: kst(day), supersededAt: sup ? kst(sup) : null });
const UNIT = { COST: "시간", REVENUE: "%", SCALE: "건/주" };
const proof = (id, created, confirmed) => ({ id, eventType: "MANUAL", trigger: "t", decision: "d", decisionMethod: "HUMAN", why: "", humanApproval: "", action: "", result: "", kpiBefore: [], kpiAfter: [], dataSource: "BROWSER DEMO", actorName: "대표 (Demo)", createdAt: kst(created), status: confirmed ? "RESULT_CONFIRMED" : "RECORDED", resultConfirmedAt: confirmed ? kst(confirmed) : null });
const done = (id, day) => ({ id, growthActionId: `a-${id}`, fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "직원 (Demo)", createdAt: kst(day) });
const run = (s, today) => { const pk = P.buildEvidencePack(s, today, false); return Object.fromEntries(P.pilotMilestones(s, pk, today).map((x) => [x.key, x])); };

// ── Pilot 미지정 — 판정하지 않음(내용은 셈)
{
  const m = run(base({ org: { name: "t", pilotStartedOn: null } }), "2026-12-09");
  check("Pilot 미지정 — 4단계 모두 '시작일 지정 후 판정' · 끝나는 날 없음", Object.values(m).every((x) => x.state === "unpiloted" && x.endOn === null) && /Baseline 0\/3/.test(m.W0.detail) && /AX OWNER 미지정/.test(m.W0.detail), JSON.stringify(m.W0));
}

// ── 잘 된 12주 (Week 13 = 12주 완료)
{
  const s = base({
    baselines: [bl("COST", "2026-09-08", 48, "시간", "2026-09-20"), bl("COST", "2026-09-20", 40, "시간"), bl("REVENUE", "2026-09-09", 10, "%"), bl("SCALE", "2026-09-12", 1, "건/주")],
    proofEvents: [proof("p1", "2026-09-25", "2026-09-30"), proof("p2", "2026-10-20")],
    actionEvents: [done("d1", "2026-10-14"), done("d2", "2026-10-15"), done("d3", "2026-11-20")], // Week 5(10-12~10-18)에 SCALE 실측
  });
  const m = run(s, "2026-12-09");
  check("Week 0 — 3개 모두 Week 0 안(09-12)에 잠금 → 충족 (다시 잠가도 처음 잠근 날)", m.W0.state === "met" && m.W0.metOn === "2026-09-12" && m.W0.endOn === "2026-09-13", JSON.stringify(m.W0));
  check("Week 1~4 — 09-30 확정 → 충족 · 확정 1 · 기록 2", m.W1_4.state === "met" && m.W1_4.metOn === "2026-09-30" && /결과 확정 Proof 1건 · Proof 기록 2건/.test(m.W1_4.detail));
  check("Week 5~8 — Week 5부터 SCALE 실측 → 충족", m.W5_8.state === "met" && m.W5_8.metOn === "2026-10-18" && /Week 5부터 SCALE 실측/.test(m.W5_8.detail), JSON.stringify(m.W5_8));
  check("모두 충족 — 다음 할 일 없음 (PASS 54)", Object.values(m).every((x) => x.next === null));
  check("Week 9~12 — 확정 Proof 1 · 변화를 보인 KPI 1(SCALE) → 충족", m.W9_12.state === "met" && /결과 확정 Proof 1건 · Baseline 대비 변화를 보인 KPI 1개/.test(m.W9_12.detail), JSON.stringify(m.W9_12));
}

// ── 늦게·못 함
{
  const s = base({ org: { name: "t", pilotStartedOn: PILOT, axOwnerName: "" }, baselines: [bl("COST", "2026-09-08", 48, "시간"), bl("REVENUE", "2026-09-20", 10, "%")], proofEvents: [proof("p1", "2026-10-05", "2026-10-25")] });
  const m = run(s, "2026-10-28"); // Week 7
  check("Week 0 — 2/3만 잠금 · 지남 → 미충족 · AX OWNER 미지정", m.W0.state === "missed" && /Baseline 2\/3 잠금 · AX OWNER 미지정/.test(m.W0.detail));
  check("Week 1~4 — 10-25(Week 4 끝 10-11 뒤)에 확정 → 늦게 충족", m.W1_4.state === "late" && m.W1_4.metOn === "2026-10-25");
  check("Week 5~8 — 진행 중 · 잠근 KPI(COST·REVENUE)의 실측값 없음", m.W5_8.state === "open" && /실측값 없음/.test(m.W5_8.detail), JSON.stringify(m.W5_8));
  check("Week 9~12 — 예정", m.W9_12.state === "upcoming");
  check("다음 할 일 (PASS 54) — Week 0 미충족 'Baseline 잠그기 (2/3)' · 늦게 충족·예정은 없음 · Week 5~8 진행 중 '실측값 쌓기'", m.W0.next?.label === "Baseline 잠그기 (2/3)" && m.W0.next.href === "/ax/reports#baseline" && m.W1_4.next === null && m.W9_12.next === null && m.W5_8.next?.href === "/ax/growth", JSON.stringify(Object.values(m).map((x) => x.next)));
  const m2 = run(base({ proofEvents: [proof("p1", "2026-09-10")] }), "2026-11-20"); // Week 10, 확정 없음, 기준값 없음
  check("확정 없이 Week 4 지남 → 미충족 · Week 5~8 '잠근 Baseline 없음' 미충족 · Week 9~12 진행 중", m2.W1_4.state === "missed" && m2.W5_8.state === "missed" && /잠근 Baseline 없음/.test(m2.W5_8.detail) && m2.W9_12.state === "open" && !/지금 기록으로는/.test(m2.W9_12.detail));
  // Week 10에 기준을 이미 채움 → 12주가 끝날 때까지는 '진행 중'(충족이라 하지 않음) · 글로 알림
  const w10 = run(base({ baselines: [bl("SCALE", "2026-09-08", 1, "건/주")], proofEvents: [proof("p1", "2026-09-10", "2026-09-12")], actionEvents: [done("d1", "2026-11-12")] }), "2026-11-20");
  check("다음 할 일 — Week 10 기준 채움 → '12주 Evidence Pack 보기'", w10.W9_12.next?.href === "/ax/reports/pack");
  check("Week 10 · 기준 채움 → 아직 '진행 중' + '지금 기록으로는 기준 충족'", w10.W9_12.state === "open" && /^지금 기록으로는 기준 충족 · 결과 확정 Proof 1건 · Baseline 대비 변화를 보인 KPI 1개/.test(w10.W9_12.detail), JSON.stringify(w10.W9_12));
  check("다음 할 일 — 측정중 Proof 있으면 '측정중 Proof 확정 (1건)' · 잠근 Baseline 없으면 'Baseline 잠그기 (0/3)'", m2.W1_4.next?.label === "측정중 Proof 확정 (1건)" && m2.W1_4.next.href === "/ax/reports#proofs" && m2.W5_8.next?.label === "Baseline 잠그기 (0/3)" && m2.W9_12.next?.label === "측정중 Proof 확정 (1건)", JSON.stringify([m2.W1_4.next, m2.W5_8.next, m2.W9_12.next]));
  const m3 = run(base({ proofEvents: [proof("p1", "2026-09-10")] }), "2026-12-20"); // 12주 지남
  check("12주 지나도 Proof 확정·변화 없으면 Week 9~12 미충족", m3.W9_12.state === "missed");
  const early = run(base({ proofEvents: [proof("p1", "2026-09-08", "2026-09-09")] }), "2026-09-10"); // Week 0에 확정
  check("Week 0 중 확정 → Week 1~4 미리 충족 · Week 0은 진행 중", early.W1_4.state === "met" && early.W0.state === "open");
  const before = run(base({}), "2026-09-01");
  check("Pilot 시작 전 — 모두 예정", Object.values(before).every((x) => x.state === "upcoming"), JSON.stringify(Object.values(before).map((x) => x.state)));
  // Pilot 시작 전 기록한 Proof는 세지 않음
  const pre = run(base({ proofEvents: [proof("p0", "2026-08-30", "2026-09-02")] }), "2026-09-20");
  check("Pilot 시작 전에 기록한 Proof는 판정에 넣지 않음", pre.W1_4.state === "open" && /Proof 기록 0건/.test(pre.W1_4.detail));
}

// ── 알림 — Pilot 중 Baseline이 3개 안 되면 대표에게 (잠금은 대표 권한)
{
  const snap = base({ baselines: [bl("COST", "2026-09-08", 48, "시간")] });
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  const start = new Date(Date.parse(`${today}T00:00:00Z`) - 10 * 86_400_000).toISOString().slice(0, 10); // 10일 전 시작 → Week 1
  const m = buildModel({ ...snap, org: { ...snap.org, pilotStartedOn: start } });
  const n = N.buildNotifications(m, "OWNER", { allowPractice: false }).find((x) => x.id === "pilot-baseline");
  check("알림 — 'Baseline 1/3 잠금' · Week 0 지남이면 빨강 · 실증 화면 기준값으로", n && /Baseline 1\/3/.test(n.title) && n.tone === "danger" && n.href === "/ax/reports#baseline", JSON.stringify(n));
  check("직원에게는 없음 (잠금은 대표 권한)", !N.buildNotifications(m, "STAFF", { allowPractice: false }).some((x) => x.id === "pilot-baseline"));
  const m0 = buildModel({ ...snap, org: { ...snap.org, pilotStartedOn: today } });
  check("Week 0 중이면 주의(노랑)", N.buildNotifications(m0, "OWNER", { allowPractice: false }).find((x) => x.id === "pilot-baseline")?.tone === "warning");
  const full = buildModel({ ...snap, baselines: ["COST", "REVENUE", "SCALE"].map((k) => bl(k, today, 1, UNIT[k])), org: { ...snap.org, pilotStartedOn: start } });
  check("3개 모두 잠그면 알림 없음 · Pilot 미지정이면 없음", !N.buildNotifications(full, "OWNER", { allowPractice: false }).some((x) => x.id === "pilot-baseline") && !N.buildNotifications(buildModel(base({ org: { name: "t", pilotStartedOn: null } })), "OWNER", { allowPractice: false }).some((x) => x.id === "pilot-baseline"));
}

summary("unit49 (12주 계획 판정)");
