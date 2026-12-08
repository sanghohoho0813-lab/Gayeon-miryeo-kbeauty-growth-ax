// PASS 50 검수 (D-166) — 주간 리포트 '완료' 아래 대표 외 · 보고 모드 '실행·실증'에 12주 판정·대표 외 완료
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass50.mjs
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = (s) => addDays(s, -((new Date(`${s}T00:00:00Z`).getUTCDay() + 6) % 7));
const START = addDays(monday(TODAY), -35); // 지금 Week 5
const W = (k, d = 0) => addDays(START, 7 * k + d);
const at = (day, hh = "03") => `${day}T${hh}:00:00.000Z`;
const seed = (p) => p.evaluate(([k, start, d]) => {
  const db = JSON.parse(localStorage.getItem(k));
  db.org.pilotStartedOn = start; db.org.axOwnerName = "검수 담당";
  const [a1, a2] = db.actions;
  a1.createdAt = d.a1c;
  db.actionEvents.push({ id: "qa50-1", growthActionId: a1.id, fromStatus: "REVIEWED", toStatus: "IN_PROGRESS", actorName: "대표 (Demo)", actorRole: "OWNER", createdAt: d.a1s });
  db.actionEvents.push({ id: "qa50-2", growthActionId: a2.id, fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "직원 (Demo)", actorRole: "STAFF", createdAt: d.done1 });
  db.actionEvents.push({ id: "qa50-3", growthActionId: "qa50-x", fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "대표 (Demo)", actorRole: "OWNER", createdAt: d.done2 });
  db.actionEvents.push({ id: "qa50-4", growthActionId: "qa50-y", fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "퇴사자", createdAt: d.done3 });
  db.proofEvents.push({ id: "qa50-p", growthActionId: a2.id, eventType: "MANUAL", trigger: "t", decision: "d", decisionMethod: "HUMAN", why: "", humanApproval: "", action: "", result: "", kpiBefore: [], kpiAfter: [], dataSource: "BROWSER DEMO", actorName: "직원 (Demo)", createdAt: d.p, status: "RESULT_CONFIRMED", resultConfirmedAt: d.pc });
  db.baselines.push({ id: "qa50-b1", kpiKey: "COST", value: 48, unit: "시간", method: "검수", source: "SELF_REPORT", lockedBy: "대표 (Demo)", lockedAt: d.bl });
  localStorage.setItem(k, JSON.stringify(db));
}, [DB, START, { a1c: at(W(5), "00"), a1s: at(W(5), "01"), done1: at(W(2, 2)), done2: at(W(3, 1)), done3: at(W(3, 2)), p: at(W(2, 1)), pc: at(W(2, 3)), bl: at(W(0, 1)) }]);

for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 700);
  await seed(p);
  // 주간 리포트 — Week 2: 직원 완료 1 · Week 3: 대표 1 + 모름 1
  await go(p, `/ax/reports/weekly?w=${W(2)}`, 800);
  const d2 = await p.locator('[data-testid="weekly-done"]').innerText();
  check(`${w} 주간 리포트 Week 2 — 완료 1 · 대표 외 1`, /완료\s+1\s+대표 외 1/.test(d2), d2.replace(/\s+/g, " "));
  await go(p, `/ax/reports/weekly?w=${W(3)}`, 800);
  const d3 = await p.locator('[data-testid="weekly-done"]').innerText();
  check(`${w} 주간 리포트 Week 3 — 완료 2 · 대표 외 0 · 역할 모름 1`, /완료\s+2\s+대표 외 0 · 역할 모름 1/.test(d3), d3.replace(/\s+/g, " "));
  await go(p, `/ax/reports/weekly?w=${W(4)}`, 800);
  check(`${w} 완료 없는 주 — 아래 글 없음`, (await p.locator('[data-testid="weekly-done-sub"]').count()) === 0);
  // 보고 모드 '실행·실증' (대표는 8번째)
  await go(p, "/ax/present?s=8", 900);
  const slide = p.locator('[data-slide="execution"]').first();
  check(`${w} 보고 모드 — 실행·실증 슬라이드`, (await slide.count()) === 1);
  const stage = (await p.locator('[data-testid="present-stage"]').first().innerText()).trim();
  check(`${w} 12주 실증 — 'Week 5~8 판정 충족 · 미충족 1'(Week 0 Baseline 1/3)`, stage === "Week 5~8 판정 충족 · 미충족 1", stage);
  const dl = (await p.locator('[data-testid="present-delegation"]').first().innerText()).trim();
  check(`${w} 최근 완료 — '완료 2건 중 대표 외 50%' (역할 모름 제외)`, dl === "완료 2건 중 대표 외 50%", dl);
  if (w === 390) check("390 가로 넘침 0 (보고 모드)", (await overflowX(p)) <= 0, `${await overflowX(p)}px`);
  else { const a = await axe(p, '[data-slide="execution"]'); check("axe (실행·실증 슬라이드)", a.length === 0, a.join(" | ")); }
  check(`${w} 오류 없음`, errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// Pilot 미지정 — 보고 모드는 예전처럼 책임자 표시
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage();
  await go(p, "/ax/present?s=8", 900);
  const t = (await p.locator('[data-testid="present-stage"]').first().innerText()).trim();
  check("Pilot 미지정 — 판정 대신 책임자/AX OWNER", /책임자|AX OWNER 미지정/.test(t) && !/판정/.test(t), t);
  await ctx.close();
}

await browser.close();
summary("qa/pass50");
