// PASS 55 검수 (D-171) — 12주 판정을 사업화 실적 자료 AX 칸 · Evidence Pack §7 한계에도 (같은 계산)
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass55.mjs
import { chromium, check, summary, newCtx, watch, go, axe } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = (s) => addDays(s, -((new Date(`${s}T00:00:00Z`).getUTCDay() + 6) % 7));
const START = addDays(monday(TODAY), -35); // Week 5
const W = (k, d = 0) => addDays(START, 7 * k + d);
const at = (day, hh = "03") => `${day}T${hh}:00:00.000Z`;
const seed = (p) => p.evaluate(([k, start, d]) => {
  const db = JSON.parse(localStorage.getItem(k));
  db.org.pilotStartedOn = start; db.org.axOwnerName = "검수 담당";
  const [a1, a2] = db.actions;
  a1.createdAt = d.a1c;
  db.actionEvents.push({ id: "qa55-1", growthActionId: a1.id, fromStatus: "REVIEWED", toStatus: "IN_PROGRESS", actorName: "대표 (Demo)", actorRole: "OWNER", createdAt: d.a1s });
  db.actionEvents.push({ id: "qa55-2", growthActionId: a2.id, fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "직원 (Demo)", actorRole: "STAFF", createdAt: d.done1 });
  db.actionEvents.push({ id: "qa55-3", growthActionId: "qa55-x", fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "대표 (Demo)", actorRole: "OWNER", createdAt: d.done2 });
  db.proofEvents.push({ id: "qa55-p", growthActionId: a2.id, eventType: "MANUAL", trigger: "t", decision: "d", decisionMethod: "HUMAN", why: "", humanApproval: "", action: "", result: "", kpiBefore: [], kpiAfter: [], dataSource: "BROWSER DEMO", actorName: "직원 (Demo)", createdAt: d.p, status: "RESULT_CONFIRMED", resultConfirmedAt: d.pc });
  db.baselines.push({ id: "qa55-b1", kpiKey: "COST", value: 48, unit: "시간", method: "검수", source: "SELF_REPORT", lockedBy: "대표 (Demo)", lockedAt: d.bl });
  db.baselines.push({ id: "qa55-b2", kpiKey: "REVENUE", value: 10, unit: "%", method: "검수", source: "SELF_REPORT", lockedBy: "대표 (Demo)", lockedAt: d.bl });
  localStorage.setItem(k, JSON.stringify(db));
}, [DB, START, { a1c: at(W(5), "00"), a1s: at(W(5), "01"), done1: at(W(2, 2)), done2: at(W(3, 1)), p: at(W(2, 1)), pc: at(W(2, 3)), bl: at(W(0, 1)) }]);

// Pilot 미지정 — 사업화 자료에 판정 줄 없음 · Pack 한계에 미충족 줄 없음
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax/business", 900);
  check("Pilot 미지정 — 사업화 자료 판정 줄 없음", (await p.locator('[data-testid="business-milestones"]').count()) === 0);
  await go(p, "/ax/reports/pack", 900);
  check("Pilot 미지정 — Pack §7 미충족 줄 없음", (await p.locator('[data-testid="pack-gap-missed"]').count()) === 0);
  check("오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 700);
  await seed(p);
  await go(p, "/ax/business", 900);
  const line = (await p.locator('[data-testid="business-milestones"]').innerText()).replace(/\s+/g, " ");
  check(`${w} 사업화 자료 — '12주 계획 판정 (지금 Week 5) — Week 0 미충족 · Week 1~4 충족 · Week 5~8 충족 · Week 9~12 예정 · 대표 외 완료 50% (완료 2건)'`, /12주 계획 판정 \(지금 Week 5\) — Week 0 미충족 · Week 1~4 충족 · Week 5~8 충족 · Week 9~12 예정 · 대표 외 완료 50% \(완료 2건\)/.test(line), line);
  // 실증 화면과 같은 판정
  await go(p, "/ax/reports", 900);
  const states = await p.locator('[data-testid^="milestone-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-state")));
  check(`${w} 실증 화면 판정과 같음`, states.join() === "missed,met,met,upcoming", states.join());
  await go(p, "/ax/reports/pack", 900);
  const gaps = await p.locator('[data-testid="pack-gap-missed"]').allInnerTexts();
  check(`${w} Pack §7 — '12주 계획 Week 0 미충족 — Baseline 2/3 잠금' 한 줄`, gaps.length === 1 && /^12주 계획 Week 0 미충족 — Baseline 2\/3 잠금/.test(gaps[0]), JSON.stringify(gaps));
  if (w === 1440) { const a = await axe(p, '[data-testid="pack-provenance"]'); check("axe (Pack §7)", a.length === 0, a.join(" | ")); }
  check(`${w} 오류 없음`, errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}
await browser.close();
summary("qa/pass55");
