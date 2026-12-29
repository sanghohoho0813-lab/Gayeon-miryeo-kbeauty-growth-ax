// PASS 58 검수 — 간편 화면 2 (D-176): 실증 화면 12주 타임라인 계획 설명 줄 없음 · DEMO 칩 짧게 · 월별 실적 보조 글
//   node qa/pass58.mjs   (앱: npm run build && npx next start -p 3100 · AXE_PATH 필요)
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const browser = await chromium.launch();
const errsAll = [];
const PLAN_DESC = ["실데이터 1~2종 입력 · KPI 측정방식 확정 · AX OWNER 지정", "주 2회 이상 사용 · 첫 Proof Event 3건", "Baseline 대비 변화를 실측으로 비교", "정부·투자자 설명 순서"];

for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax/reports", 900);
  const tl = await p.locator('[data-testid="pilot-timeline"]').innerText();
  check(`${w} 실증 — 12주 타임라인에 계획 설명 줄 없음 (판정 기준만)`, PLAN_DESC.every((d) => !tl.includes(d)), tl.replace(/\s+/g, " ").slice(0, 160));
  check(`${w} 실증 — 단계 이름·판정 기준·판정 4개 그대로`, ["기준값 잠금", "도입 · 첫 증거", "사업 성과 비교", "기업가치 증빙"].every((n) => tl.includes(n)) && (await p.locator('[data-testid^="milestone-"]').count()) === 4 && /3개 KPI에 Baseline 값 기록/.test(tl));
  const head = await p.locator("main").evaluate((m) => m.innerText.slice(0, 300));
  check(`${w} 실증 — DEMO 표시는 'DEMO · 실증 자료 아님'`, head.includes("DEMO · 실증 자료 아님") && !head.includes("실증 자료로 사용 불가"), head.replace(/\s+/g, " ").slice(0, 160));
  check(`${w} 실증 — 넘침 0`, (await overflowX(p)) <= 0);
  if (w === 1440) {
    const v = await axe(p, '[data-testid="pilot-timeline"]');
    check("1440 실증 타임라인 axe 0건", v.length === 0, v.join(" | "));
  }
  await go(p, "/ax/monthly", 900);
  const k = await p.locator('[data-testid="monthly-kpis"]').innerText();
  check(`${w} 월별 — 이익률 공식 글 없음 · 원가가 모두 입력되면 '100% 기준' 없음`, !/수량×원가/.test(k) && !/원가 입력 매출 100% 기준/.test(k), k.replace(/\s+/g, " ").slice(0, 200));
  check(`${w} 월별 — 숫자 4칸 그대로`, ["매출", "매출총이익", "매출총이익률", "받을 돈 (현재)"].every((l) => k.includes(l)));
  await ctx.close();
}

// 원가가 일부 상품에만 있으면 기준을 밝힌다
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax", 500);
  await p.evaluate(() => { const k = "miryeo-demo-db-v2"; const db = JSON.parse(localStorage.getItem(k)); db.products[0].cost = null; localStorage.setItem(k, JSON.stringify(db)); });
  await go(p, "/ax/monthly", 900);
  const k = await p.locator('[data-testid="monthly-kpis"]').innerText();
  check("월별 — 원가 없는 상품이 있으면 '원가 입력 매출 n% 기준'·'원가 입력 제품 매출 기준'", /원가 입력 매출 \d+% 기준/.test(k) && /원가 입력 제품 매출 기준/.test(k), k.replace(/\s+/g, " ").slice(0, 200));
  await ctx.close();
}

check("오류 없음", errsAll.flat().length === 0, errsAll.flat().slice(0, 3).join(" | "));
await browser.close();
summary("PASS 58 간편 화면 2");
