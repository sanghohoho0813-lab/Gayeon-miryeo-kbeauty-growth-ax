// PASS 56 검수 (D-172) — 주간 리포트 '이번 주' 화면에만 오늘 기준 12주 판정 한 줄 (지난 주에는 없음)
//   node qa/pass56.mjs
import { chromium, check, summary, newCtx, watch, go } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = (s) => addDays(s, -((new Date(`${s}T00:00:00Z`).getUTCDay() + 6) % 7));
const START = addDays(monday(TODAY), -35); // Week 5
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax/reports/weekly", 900);
  check("Pilot 미지정 — 판정 줄 없음", (await p.locator('[data-testid="weekly-milestones"]').count()) === 0);
  await p.evaluate(([k, start]) => { const db = JSON.parse(localStorage.getItem(k)); db.org.pilotStartedOn = start; localStorage.setItem(k, JSON.stringify(db)); }, [DB, START]);
  await go(p, "/ax/reports/weekly", 900);
  const t = (await p.locator('[data-testid="weekly-milestones"]').innerText()).replace(/\s+/g, " ");
  check("이번 주 — '12주 계획 판정 (오늘 기준) — Week 0 미충족 · Week 1~4 미충족 · Week 5~8 진행 중 · Week 9~12 예정'", /12주 계획 판정 \(오늘 기준\) — Week 0 미충족 · Week 1~4 미충족 · Week 5~8 진행 중 · Week 9~12 예정/.test(t), t);
  // 실증 화면과 같은 판정
  await go(p, "/ax/reports", 900);
  const states = await p.locator('[data-testid^="milestone-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-state")));
  check("실증 화면 판정과 같음", states.join() === "missed,missed,open,upcoming", states.join());
  await go(p, `/ax/reports/weekly?w=${addDays(START, 14)}`, 900);
  check("지난 주(Week 2) 리포트 — 판정 줄 없음 (지금 판정을 섞지 않음)", (await p.locator('[data-testid="weekly-milestones"]').count()) === 0);
  check("오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}
await browser.close();
summary("qa/pass56");
