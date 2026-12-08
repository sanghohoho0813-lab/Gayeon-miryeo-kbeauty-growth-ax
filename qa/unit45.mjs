// 단위 검사 — 12주 실증 Evidence Pack (PASS 45, D-160). 손으로 만든 기록으로 주별 숫자·비교·목록을 맞춘다.
//   node qa/unit45.mjs   (저장소 루트에서, 브라우저 불필요)
import { check, summary } from "./lib.mjs";
import { loadLib } from "./load-ts.mjs";

const P = await loadLib("evidence-pack.ts");
const E = await loadLib("evidence.ts");
const D = await loadLib("date.ts");
const TODAY = "2026-12-09"; // 수요일
const START = "2026-11-02"; // 월요일 — Week 4 = 11.30~12.06, Week 5 = 12.07~(오늘)
const at = (day, hour = 3) => `${day}T${String(hour).padStart(2, "0")}:00:00.000Z`; // UTC 03시 = 한국 12시
let seq = 0;

const snap = (over = {}) => ({
  org: { name: "검수", pilotStartedOn: START, axOwnerName: "운영팀장" }, products: [], inventory: [], production: [], channels: [], sales: [], b2b: [], exports: [], customers: [],
  customerEvents: [], actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], loadedAt: "", ...over,
});
const action = (id, createdDay, over = {}) => ({ id, ruleKey: `prod:${id}`, category: "생산", priority: "높음", title: id, judgement: "", evidence: [], impact: [], recommendation: "", decisionMethod: "RULE", href: "/ax", proofType: "PRODUCTION_ADJUSTMENT", snapshot: [], status: "NEW", createdAt: at(createdDay, 0), updatedAt: at(createdDay, 0), ...over });
const ev = (actionId, to, day, hour, actor) => ({ id: `ev${seq++}`, growthActionId: actionId, fromStatus: null, toStatus: to, actorName: actor, createdAt: at(day, hour) });
const proof = (id, day, over = {}) => ({ id, growthActionId: null, eventType: "PRODUCTION_ADJUSTMENT", trigger: "t", decision: "d", decisionMethod: "RULE", why: "", humanApproval: "", action: "a", result: "r", kpiBefore: [{ label: "재고", value: "100개" }], kpiAfter: [{ label: "재고", value: "900개" }], dataSource: "SUPABASE LIVE", actorName: "대표", createdAt: at(day), status: "RECORDED", ...over });
const ce = (sid, type, day, over = {}) => ({ id: `c${seq++}`, sessionId: sid, eventType: type, createdAt: at(day), origin: "live", payload: {}, ...over });

// ── 기록: Action 3건 (W1 생성·W2 착수·W3 완료 / W3 생성·W3 착수 / W4 생성·보류), Proof 3건, 고객 행동, 판매
const actions = [action("a1", "2026-11-10"), action("a2", "2026-11-17"), action("a3", "2026-11-30"), action("old", "2026-10-20")];
const actionEvents = [
  ev("a1", "IN_PROGRESS", "2026-11-11", 3, "대표 (Demo)"),   // a1 생성 11.10 00Z → 착수 11.11 03Z = 27시간 (Week 1)
  ev("a1", "DONE", "2026-11-18", 5, "직원 (Demo)"),          // Week 2
  ev("a2", "IN_PROGRESS", "2026-11-17", 6, "관리자 (Demo)"), // a2 생성 11.17 00Z → 6시간 (Week 2)
  ev("a3", "DISMISSED", "2026-12-01", 2, "대표 (Demo)"),     // Week 4
  ev("old", "DONE", "2026-10-25", 2, "대표 (Demo)"),         // Pilot 전 — 묶음에서 제외
];
const proofEvents = [
  proof("p1", "2026-11-18", { growthActionId: "a1", status: "RESULT_CONFIRMED", resultConfirmedAt: at("2026-11-20"), actorName: "직원 (Demo)" }),
  proof("p2", "2026-12-08", { status: "RECORDED", dataSource: "MANUAL" }),
  proof("p0", "2026-10-26", { status: "RESULT_CONFIRMED", resultConfirmedAt: at("2026-10-27") }), // Pilot 전
];
const customerEvents = [
  ce("s1", "finder_complete", "2026-11-03", { payload: { concerns: ["수분", "진정"] } }), ce("s1", "passport_save", "2026-11-03"), ce("s1", "view_product", "2026-11-12"), // 다른 날 다시 옴
  ce("s2", "finder_complete", "2026-11-04", { payload: { concerns: ["수분"] } }),
  ce("s3", "finder_complete", "2026-12-08", { payload: { concerns: ["탄력"] } }), ce("s3", "passport_save", "2026-12-08"), ce("s3", "view_product", "2026-12-09"),
  ce("s4", "finder_complete", "2026-10-20", {}), // Pilot 전
  ce("seed1", "finder_complete", "2026-12-07", { origin: "seed" }),
];
const sales = [{ id: "x1", productId: "p", channelId: "c", saleDate: "2026-11-02", units: 1, revenue: 1, source: "csv" }, { id: "x2", productId: "p", channelId: "c", saleDate: "2026-12-09", units: 1, revenue: 1, source: "csv" }, { id: "x3", productId: "p", channelId: "c", saleDate: "2026-10-30", units: 1, revenue: 1, source: "csv" }];
const baselines = [{ id: "b1", kpiKey: "COST", value: 48, unit: "시간", method: "수기", source: "SELF_REPORT", lockedBy: "대표", lockedAt: at("2026-11-02") }];
const s = snap({ actions, actionEvents, proofEvents, customerEvents, sales, baselines, techAssets: [{ id: "t", kind: "특허", status: "출원완료", referenceNo: "10-2026-0198281", updatedAt: "" }, { id: "t2", kind: "기술인증", status: "미확인", updatedAt: "" }] });
const p = P.buildEvidencePack(s, TODAY, true);

check("주차 — Week 0~5 (지금 Week 5)", p.currentWeek === 5 && p.weeks.length === 6 && p.weeks.map((w) => w.week).join() === "0,1,2,3,4,5");
check("Week k = 시작일 + 7k일부터 7일", p.weeks[1].from === "2026-11-09" && p.weeks[1].to === "2026-11-15" && p.weeks[4].from === "2026-11-30" && p.weeks[4].to === "2026-12-06");
check("진행 중인 주는 오늘까지 · 3일", p.weeks[5].from === "2026-12-07" && p.weeks[5].to === TODAY && p.weeks[5].partial && p.weeks[5].days === 3 && !p.weeks[4].partial);
check("Week 12 끝 = 시작 + 90일", p.endOn === "2027-01-31");
const w = (k) => p.weeks[k];
check("Action 생성 — W1 1 · W2 1 · W4 1 (Pilot 전 제외)", [0, 1, 2, 3, 4, 5].map((k) => w(k).actionsCreated).join() === "0,1,1,0,1,0");
check("착수 — W1 1 · W2 1 / 완료 — W2 1 / 보류 — W4 1", w(1).actionsStarted === 1 && w(2).actionsStarted === 1 && w(2).actionsDone === 1 && w(4).actionsDismissed === 1 && w(3).actionsDone === 0);
check("COST W1 = 27시간 · W2 = 6시간 (measureKpi와 같음)", w(1).kpi.COST.value === 27 && w(2).kpi.COST.value === 6 && w(0).kpi.COST.value === null && w(1).kpi.COST.value === E.measureKpi(s, "COST", { from: w(1).from, to: w(1).to }).value);
check("SCALE W2 = 완료 1건/주", w(2).kpi.SCALE.value === 1 && w(2).kpi.SCALE.sample === 1);
check("Proof 기록 — W2 1 · W5 1 / 확정 — W2 1 (확정일 기준)", w(2).proofsRecorded === 1 && w(5).proofsRecorded === 1 && w(2).proofsConfirmed === 1 && w(5).proofsConfirmed === 0);
check("판매 행 — W0 1 · W5 1 (Pilot 전 행 제외)", w(0).salesRows === 1 && w(5).salesRows === 1 && p.operating.salesRows === 2);
check("Finder 세션 — W0 2 · W5 2(시드 1 포함) · REVENUE W0 = 50%", w(0).finderSessions === 2 && w(5).finderSessions === 2 && w(0).kpi.REVENUE.value === 50);

// KPI 비교 — Week 2~5 (최근 4주, Week 0 제외)
check("비교 구간 — Week 2~5", p.compareLabel === "Week 2~5" && p.compareRange.from === "2026-11-16" && p.compareRange.to === TODAY);
const cost = p.kpis.find((k) => k.key === "COST");
check("COST 비교 구간 측정 = 6시간 · Baseline 48 → −42시간 개선", cost.current === 6 && cost.change && cost.change.abs === -42 && cost.change.improved, JSON.stringify(cost.change));
check("Baseline 없는 KPI는 변화 없음", p.kpis.filter((k) => k.key !== "COST").every((k) => k.change === null && k.baseline === null));

// Proof 목록
check("Proof — 기간 안 2건(시간순) · Pilot 전 제외", p.proofs.map((x) => x.id).join() === "p1,p2" && p.proofCounts.confirmed === 1 && p.proofCounts.recorded === 1);
check("Proof — 전·후 글", p.proofs[0].before === "재고 100개" && p.proofs[0].after === "재고 900개" && p.proofs[0].type === "생산 조정");
check("완료 2건이 아니라 1건(a1) · Proof까지 이어짐 1", p.operating.actionsDone === 1 && p.operating.doneWithProof === 1 && p.operating.statusChanges === 4);

// 고객
check("고객 — 행동 8 · 실제 발생 7 · 세션 4", p.customers.events === 8 && p.customers.liveEvents === 7 && p.customers.sessions === 4, JSON.stringify(p.customers));
check("고객 — 2일 이상 방문 2 (s1·s3) · Passport 저장 후 다시 온 방문 2", p.customers.repeatSessions === 2 && p.customers.returnedAfterPassport === 2);
check("고객 — 많이 고른 고민: 수분 2", p.customers.topConcerns[0].concern === "수분" && p.customers.topConcerns[0].count === 2);

// 사람
const by = Object.fromEntries(p.people.map((x) => [x.name, x]));
check("처리 참여 — 이름 그대로 · 착수·완료·Proof 기록", by["대표 (Demo)"].started === 1 && by["직원 (Demo)"].done === 1 && by["직원 (Demo)"].proofs === 1 && by["관리자 (Demo)"].started === 1 && by["대표"].proofs === 1 && !("x" in by));
check("기술자산 — 기록된 상태만 (미확인 제외)", p.techAssets.length === 1 && p.techAssets[0].referenceNo === "10-2026-0198281");
check("출처 — Proof SUPABASE LIVE 1 · MANUAL 1 / Action RULE 3", p.provenance.proofBySource["SUPABASE LIVE"] === 1 && p.provenance.proofBySource.MANUAL === 1 && p.provenance.actionsByMethod.RULE === 3);
check("채울 것 — REVENUE·SCALE Baseline 미잠금", p.gaps.filter((g) => /Baseline 미잠금/.test(g)).length === 2 && !p.gaps.some((g) => /AX OWNER/.test(g)));

// ── Live: 고객 행동을 최근 60일만 불러온 경우 — 그 앞 주는 null
{
  const s2 = { ...s, loadedSince: { sales: "2025-11-04", customerEvents: at("2026-11-20") } };
  const q = P.buildEvidencePack(s2, TODAY, true);
  check("불러오지 않은 주의 고객 숫자는 null (0 아님) · 불러온 뒤 주는 숫자", q.weeks[0].customerEvents === null && q.weeks[1].finderSessions === null && q.weeks[2].customerEvents === null && q.weeks[3].customerEvents === 0 && q.weeks[5].customerEvents !== null);
  check("고객 합계는 불러온 날부터 · 그 사실을 밝힘", q.customers.loadedFrom === "2026-11-20" && q.customers.events === 4 && q.gaps.some((g) => /2026-11-20부터만/.test(g)), JSON.stringify(q.customers));
}

// ── Pilot 미지정 — 최근 13주 참고, 비교는 최근 28일
{
  const q = P.buildEvidencePack({ ...s, org: { name: "검수", pilotStartedOn: null } }, TODAY, false);
  check("Pilot 미지정 — 13칸 · 마지막 '최근 7일' = 오늘 끝", q.weeks.length === 13 && q.weeks[12].label === "최근 7일" && q.weeks[12].to === TODAY && q.weeks[0].label === "12주 전" && q.weeks.every((x) => x.week === null && x.days === 7));
  check("Pilot 미지정 — 비교 '최근 28일' · 채울 것에 Pilot·AX OWNER 안내", q.compareLabel === "최근 28일" && q.compareRange.from === "2026-11-12" && q.gaps.some((g) => /Pilot 시작일/.test(g)) && q.gaps.some((g) => /AX OWNER/.test(g)));
}
// ── Pilot 시작 전 · Week 0 중
{
  const pre = P.buildEvidencePack({ ...s, org: { ...s.org, pilotStartedOn: "2026-12-20" } }, TODAY, true);
  check("Pilot 시작 전 — 주 없음 · 비교 없음 · '시작 전'", pre.weeks.length === 0 && pre.compareRange === null && pre.currentWeek < 0 && pre.gaps.some((g) => /시작 전/.test(g)) && pre.proofs.length === 0);
  const w0 = P.buildEvidencePack({ ...s, org: { ...s.org, pilotStartedOn: "2026-12-07" } }, TODAY, true);
  check("Week 0 중 — 1칸 · 비교는 Week 1부터 (측정값 없음)", w0.weeks.length === 1 && w0.compareRange === null && w0.kpis.every((k) => k.current === null && /Week 1부터/.test(k.sampleLabel)));
  const done = P.buildEvidencePack({ ...s, org: { ...s.org, pilotStartedOn: "2026-08-01" } }, TODAY, true);
  check("12주가 지남 — Week 0~12 · 비교 Week 9~12", done.weeks.length === 13 && done.weeks[12].week === 12 && done.compareLabel === "Week 9~12" && !done.weeks[12].partial);
}

// ── CSV
{
  const rows = P.packWeeksCsv(p);
  check("주별 CSV — 6행 · 열 이름 · 값 = 화면 값", rows.length === 6 && rows[1]["COST 대응 리드타임(시간)"] === 27 && rows[2]["완료"] === 1 && rows[5]["진행중"] === "예");
  const q = P.buildEvidencePack({ ...s, loadedSince: { sales: "2025-11-04", customerEvents: at("2026-11-20") } }, TODAY, true);
  check("주별 CSV — 불러오지 않은 주는 '불러오지 않음'", P.packWeeksCsv(q)[0]["고객 행동"] === "불러오지 않음");
  const pr = P.packProofsCsv(p);
  check("Proof CSV — 2행 · 상태·확정일 한국 날짜", pr.length === 2 && pr[0]["상태"] === "결과 확정" && pr[0]["확정일"] === "2026-11-20" && pr[1]["확정일"] === "");
}
check("화면 글에 깨진 값 없음", !/NaN|undefined|Infinity/.test(JSON.stringify(p)));

summary("unit45 (12주 Evidence Pack: 주차·주별 KPI·비교·Proof·고객·참여·출처)");
