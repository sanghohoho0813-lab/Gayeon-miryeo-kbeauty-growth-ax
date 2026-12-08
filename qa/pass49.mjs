// PASS 49 검수 (D-165) — 12주 계획 판정: 실증 화면 단계마다 · Evidence Pack 표 · Baseline 알림 · 대표 개인의존도 실측
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass49.mjs
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = (s) => addDays(s, -((new Date(`${s}T00:00:00Z`).getUTCDay() + 6) % 7));
const START = addDays(monday(TODAY), -35); // 지금 Week 5
const W = (k, d = 0) => addDays(START, 7 * k + d);
const at = (day, hh = "03") => `${day}T${hh}:00:00.000Z`; // 한국 12시

// Week 0에 Baseline 2개(COST·REVENUE)만 · Week 2에 Proof 확정 · Week 5에 COST 실측(승인) · 직원 완료 1 · 대표 완료 1
const seed = (p) => p.evaluate(([k, start, d]) => {
  const db = JSON.parse(localStorage.getItem(k));
  db.org.pilotStartedOn = start; db.org.axOwnerName = "검수 담당";
  const [a1, a2] = db.actions;
  a1.createdAt = d.a1c; a1.status = "IN_PROGRESS";
  db.actionEvents.push({ id: "qa49-1", growthActionId: a1.id, fromStatus: "REVIEWED", toStatus: "IN_PROGRESS", actorName: "대표 (Demo)", actorRole: "OWNER", createdAt: d.a1s });
  db.actionEvents.push({ id: "qa49-2", growthActionId: a2.id, fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "직원 (Demo)", actorRole: "STAFF", createdAt: d.done1 });
  db.actionEvents.push({ id: "qa49-3", growthActionId: "qa49-x", fromStatus: "IN_PROGRESS", toStatus: "DONE", actorName: "대표 (Demo)", actorRole: "OWNER", createdAt: d.done2 });
  db.proofEvents.push({ id: "qa49-p", growthActionId: a2.id, eventType: "MANUAL", trigger: "t", decision: "d", decisionMethod: "HUMAN", why: "", humanApproval: "", action: "", result: "", kpiBefore: [], kpiAfter: [], dataSource: "BROWSER DEMO", actorName: "직원 (Demo)", createdAt: d.p, status: "RESULT_CONFIRMED", resultConfirmedAt: d.pc });
  db.baselines.push({ id: "qa49-b1", kpiKey: "COST", value: 48, unit: "시간", method: "검수", source: "SELF_REPORT", lockedBy: "대표 (Demo)", lockedAt: d.bl });
  db.baselines.push({ id: "qa49-b2", kpiKey: "REVENUE", value: 10, unit: "%", method: "검수", source: "SELF_REPORT", lockedBy: "대표 (Demo)", lockedAt: d.bl });
  localStorage.setItem(k, JSON.stringify(db));
}, [DB, START, { a1c: at(W(5), "00"), a1s: at(W(5), "01"), done1: at(W(2, 2)), done2: at(W(3, 1)), p: at(W(2, 1)), pc: at(W(2, 3)), bl: at(W(0, 1)) }]);
const EXPECT = { W0: "missed", W1_4: "met", W5_8: "met", W9_12: "upcoming" };

// ───────── 1. 시연 자료 그대로 — Pilot 미지정: 판정하지 않음 · 알림 없음
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax/reports", 800);
  const states = await p.locator('[data-testid^="milestone-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-state")));
  check("Pilot 미지정 — 4단계 '시작일 지정 후 판정'", states.length === 4 && states.every((x) => x === "unpiloted") && /시작일 지정 후 판정/.test(await p.locator('[data-testid="milestone-W0"]').innerText()), states.join());
  await p.locator('[data-testid="notice-open"]').click(); await p.waitForTimeout(300);
  check("Pilot 미지정 — Baseline 알림 없음", !/실증 Baseline/.test(await p.locator('[data-testid="notice-list"]').innerText().catch(() => "")));
  check("오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── 2. Pilot Week 5 기록 → 단계별 판정
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 700);
  await seed(p);
  await go(p, "/ax/reports", 900);
  check(`${w} 실증 화면 Week 5`, /Week 5/.test(await p.locator('[data-testid="pilot-week"]').innerText()));
  const got = Object.fromEntries(await p.locator('[data-testid^="milestone-"]').evaluateAll((els) => els.map((e) => [e.getAttribute("data-testid").slice(10), e.getAttribute("data-state")])));
  check(`${w} 판정 — Week 0 미충족 · Week 1~4 충족 · Week 5~8 충족 · Week 9~12 예정`, JSON.stringify(got) === JSON.stringify(EXPECT), JSON.stringify(got));
  const w0 = await p.locator('[data-testid="milestone-W0"]').innerText(), w58 = await p.locator('[data-testid="milestone-W5_8"]').innerText();
  const nexts = await p.locator('[data-testid^="next-step-"]').evaluateAll((els) => els.map((e) => [e.getAttribute("data-testid"), e.textContent.trim(), e.getAttribute("href")]));
  check(`${w} 다음 할 일 (PASS 54) — 미충족 Week 0에만 'Baseline 잠그기 (2/3)' → 기준값`, nexts.length === 1 && nexts[0][0] === "next-step-W0" && nexts[0][1] === "Baseline 잠그기 (2/3)" && nexts[0][2] === "/ax/reports#baseline", JSON.stringify(nexts));
  check(`${w} 판정 글 — 기준·기록`, /3개 KPI에 Baseline 값 기록/.test(w0) && /미충족/.test(w0) && /Baseline 2\/3 잠금/.test(w0) && /Week 5부터 [A-Z·]*COST[A-Z·]* 실측/.test(w58), `${w0} | ${w58}`.replace(/\s+/g, " "));
  if (w === 1440) {
    const card = p.locator('[data-testid="evidence-status"]');
    if ((await card.locator("button[aria-expanded='false']").count()) > 0) { await card.locator("button[aria-expanded='false']").first().click(); await p.waitForTimeout(300); }
    const ent = await card.innerText();
    check("기업가치 '대표 개인의존도 감소' — 측정중 → 'Pilot 기간 완료 2건 중 관리자·직원 50%'", /Pilot 기간 완료 2건 중 관리자·직원 50%/.test(ent), (ent.match(/대표 개인의존도 감소[^\n]*\n?[^\n]*/) ?? [""])[0]);
    await p.locator('[data-testid="notice-open"]').click(); await p.waitForTimeout(300);
    const notes = await p.locator('[data-testid="notice-list"]').innerText();
    check("알림 — '실증 Baseline 2/3 잠금 — Week 0 지남'", /실증 Baseline 2\/3 잠금 — Week 0 지남/.test(notes), notes.slice(0, 200));
    await p.keyboard.press("Escape");
    const a = await axe(p, '[data-testid="pilot-timeline"]');
    check("axe (12주 실증 진행)", a.length === 0, a.join(" | "));
    // Evidence Pack 표 = 실증 화면 판정
    await go(p, "/ax/reports/pack", 900);
    const rows = await p.locator('[data-testid="pack-milestones"] tbody tr').evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-state")));
    check("Evidence Pack '12주 계획 판정' 표 = 실증 화면", rows.join() === Object.values(EXPECT).join(), rows.join());
    const t = await p.locator('[data-testid="pack-milestones"]').innerText();
    check("Pack 판정 표 — 단계 끝 날짜 · '늦게/미충족' 글", /단계 끝/.test(t) && /미충족/.test(t) && /충족/.test(t));
    const a2 = await axe(p, '[data-testid="pack-milestones"]');
    check("axe (판정 표)", a2.length === 0, a2.join(" | "));
  } else {
    check("390 가로 넘침 0 (실증 화면)", (await overflowX(p)) <= 0, `${await overflowX(p)}px`);
  }
  check(`${w} 오류 없음`, errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── 3. 직원 — 판정은 보이고 Baseline 알림은 없음 (잠금은 대표 권한)
{
  const ctx = await newCtx(browser, 1440, 900);
  await ctx.addInitScript(() => { try { localStorage.setItem("miryeo-demo-role", "STAFF"); } catch { /* noop */ } });
  const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 700);
  await seed(p);
  await go(p, "/ax/reports", 900);
  check("직원 — 판정 4개 보임", (await p.locator('[data-testid^="milestone-"]').count()) === 4);
  await p.locator('[data-testid="notice-open"]').click(); await p.waitForTimeout(300);
  check("직원 — Baseline 알림 없음", !/실증 Baseline/.test(await p.locator('[data-testid="notice-list"]').innerText().catch(() => "")));
  check("오류 없음 (직원)", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

await browser.close();
summary("qa/pass49");
