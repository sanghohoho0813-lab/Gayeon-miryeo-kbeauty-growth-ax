// PASS 60 검수 — 국가별 수요 → 생산 판정 (D-178): 시연 자료 판정 · 추가·고치기·출고·지우기 · 다시 열어도 남음 · 직원 보기만 · 두 화면 폭 · axe
//   node qa/pass60.mjs   (앱: npm run build && npx next start -p 3100 · AXE_PATH 필요)
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const errsAll = [];
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const md = (iso) => `${iso.slice(5, 7)}.${iso.slice(8, 10)}`;
const counts = (p) => p.locator('[data-testid="demand-counts"] li').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute("data-verdict"), parseInt(e.innerText, 10)])));
const verdicts = (p) => p.locator("[data-demand-product]").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-demand-product")}:${e.getAttribute("data-verdict")}`).join(" "));

// ───────── A. 시연 자료 — 네 가지 판정 (두 화면 폭)
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax/products?tab=demand", 900);
  check(`${w} 국가별 수요 탭 열림`, (await p.locator('[data-testid="demand-board"]').count()) === 1);
  const c = await counts(p);
  check(`${w} 판정 건수 — 생산 추천 1 · 납기 불가 1 · 보류 2 · 재고로 충족 2`, c.PRODUCE === 1 && c.LATE === 1 && c.HOLD === 2 && c.STOCK === 2, JSON.stringify(c));
  check(`${w} 상품 순서·판정 — 에센스 A 생산 추천 · 앰플 B 납기 불가 · 클렌저 D 보류 · 크림 C 충족`, (await verdicts(p)) === "p-ess-01:PRODUCE p-amp-50:LATE p-cln-01:HOLD p-crm-01:STOCK", await verdicts(p));
  const head = (await p.locator('[data-demand-product="p-ess-01"] [data-testid="demand-headline"]').innerText()).replace(/\s+/g, " ");
  // 납기 +50일 · 생산기간 35일 → 착수 마감 +15일. 부족 1,500 (최소 1,000 · 50단위) → 1,500
  check(`${w} 에센스 A — '추천 생산 1,500개 · ${md(addDays(TODAY, 15))}까지 착수'`, head === `추천 생산 1,500개 · ${md(addDays(TODAY, 15))}까지 착수`, head);
  await p.locator('[data-demand-product="p-amp-50"] summary').click(); await p.waitForTimeout(200);
  const late = await p.locator('[data-demand-row="demo-dm-4"]').innerText();
  check(`${w} 앰플 B — 납기까지 30일 · 생산기간 45일 → 지금 만들어도 늦음`, /납기까지 30일 · 생산기간 45일/.test(late) && /지금 만들어도 늦음/.test(late), late.replace(/\s+/g, " "));
  const ctr = await p.locator('[data-testid="demand-countries"]').innerText();
  check(`${w} 나라별 — 국가 A 확정 2,300개 · 문의 600개`, /국가 A \(Demo\)\s*확정 2,300개 · 문의 600개/.test(ctr), ctr.replace(/\s+/g, " ").slice(0, 120));
  check(`${w} 넘침 0`, (await overflowX(p)) <= 0);
  if (w === 1440) {
    const v = await axe(p, '[data-testid="demand-board"]');
    check("1440 국가별 수요 axe 0건", v.length === 0, v.join(" | "));
  } else {
    const tabs = await p.getByRole("tablist").first().evaluate((el) => { const r = el.getBoundingClientRect(); return [...el.querySelectorAll('[role="tab"]')].every((t) => { const b = t.getBoundingClientRect(); return b.left >= r.left - 0.5 && b.right <= r.right + 0.5; }); });
    check("390 탭 4개가 넘기지 않고 보임", tabs);
  }
  await ctx.close();
}

// ───────── B. 추가 → 판정 → 고치기 → 출고 표시 → 지우기 (대표, 1440)
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax/products?tab=demand", 900);
  await p.locator('[data-testid="demand-add"]').click(); await p.waitForTimeout(300);
  const save = p.locator('[data-testid="demand-save"]');
  check("B 빈 입력 — 저장 막힘", await save.isDisabled());
  await p.fill("#dm-country", "국가 D (검수)");
  await p.selectOption("#dm-product", "p-crm-01");
  await p.fill("#dm-qty", "5000");
  const due = addDays(TODAY, 60);
  await p.fill("#dm-due", due);
  const v = await axe(p, '[data-overlay="modal"]');
  check("B 입력 창 axe 0건", v.length === 0, v.join(" | "));
  await save.click(); await p.waitForTimeout(500);
  // 크림 C: 앞선 확정 800(납기 20일)이 재고를 쓰고, 납기 60일 때 남는 재고 0 → 부족 5,000 · 생산기간 40일 → 착수 마감 납기 − 40일
  const head = (await p.locator('[data-demand-product="p-crm-01"] [data-testid="demand-headline"]').innerText()).replace(/\s+/g, " ");
  check("B 크림 C 확정 5,000개 추가 → 생산 추천 5,000개 · 납기 − 40일까지 착수", head === `추천 생산 5,000개 · ${md(addDays(due, -40))}까지 착수`, head);
  check("B 판정 건수 — 생산 추천 2", (await counts(p)).PRODUCE === 2);
  const db = await p.evaluate((k) => JSON.parse(localStorage.getItem(k)), DB);
  const mine = db.demandSignals.find((d) => d.country === "국가 D (검수)");
  check("B 저장 — 구분 확정 선주문 · 수량 · 납기 · 열린 상태", !!mine && mine.kind === "PREORDER" && mine.quantity === 5000 && mine.dueOn === due && mine.status === "OPEN", JSON.stringify(mine));
  await go(p, "/ax/products?tab=demand", 800);
  check("B 다시 열어도 남음", (await p.locator(`[data-demand-row="${mine.id}"]`).count()) === 1);
  // 고치기 → 문의로 바꾸면 보류(문의 단계)
  await p.locator('[data-demand-product="p-crm-01"] summary').click(); await p.waitForTimeout(200);
  await p.locator(`[data-demand-row="${mine.id}"] button`).click(); await p.waitForTimeout(300);
  await p.getByRole("radio", { name: "문의·예상" }).click();
  await save.click(); await p.waitForTimeout(500);
  check("B 문의로 고침 → 그 줄은 보류(문의 단계) · 크림 C 상품 판정도 보류", (await p.locator(`[data-demand-row="${mine.id}"]`).getAttribute("data-verdict")) === "HOLD" && (await p.locator('[data-demand-product="p-crm-01"]').getAttribute("data-verdict")) === "HOLD", await verdicts(p));
  // 출고 완료 → 계산에서 빠짐
  await p.locator(`[data-demand-row="${mine.id}"] button`).click(); await p.waitForTimeout(300);
  await p.locator('[data-testid="demand-done"]').click(); await p.waitForTimeout(500);
  const db2 = await p.evaluate((k) => JSON.parse(localStorage.getItem(k)), DB);
  check("B 출고 완료 — 기록은 남고(DONE) 화면 계산에서 빠짐", db2.demandSignals.find((d) => d.id === mine.id)?.status === "DONE" && (await p.locator(`[data-demand-row="${mine.id}"]`).count()) === 0 && (await counts(p)).PRODUCE === 1);
  // 지우기 — 두 번 눌러야
  await p.locator('[data-demand-product="p-cln-01"] summary').click(); await p.waitForTimeout(200);
  await p.locator('[data-demand-row="demo-dm-5"] button').click(); await p.waitForTimeout(300);
  await p.locator('[data-testid="demand-delete"]').click(); await p.waitForTimeout(200);
  check("B 지우기 첫 누름 — 아직 안 지움 · '한 번 더'", (await p.locator('[data-testid="demand-delete"]').innerText()).includes("한 번 더") && (await p.evaluate((k) => JSON.parse(localStorage.getItem(k)).demandSignals.some((d) => d.id === "demo-dm-5"), DB)));
  await p.locator('[data-testid="demand-delete"]').click(); await p.waitForTimeout(500);
  check("B 두 번째 누름 — 지움 · 클렌저 D 줄 없음", !(await p.evaluate((k) => JSON.parse(localStorage.getItem(k)).demandSignals.some((d) => d.id === "demo-dm-5"), DB)) && (await p.locator('[data-demand-product="p-cln-01"]').count()) === 0);
  await ctx.close();
}

// ───────── C. 직원 — 보기만
{
  const ctx = await newCtx(browser, 390, 844);
  await ctx.addInitScript(() => { try { localStorage.setItem("miryeo-demo-role", "STAFF"); } catch { /* noop */ } });
  const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax/products?tab=demand", 900);
  await p.locator('[data-demand-product="p-ess-01"] summary').click(); await p.waitForTimeout(200);
  check("C 직원 — 판정은 보이고 추가·고치기 버튼 없음", (await p.locator('[data-testid="demand-board"]').count()) === 1 && (await p.locator('[data-testid="demand-add"]').count()) === 0 && (await p.locator("[data-demand-row] button").count()) === 0);
  await ctx.close();
}

// ───────── E. 며칠 전에 만든 Demo 자료(국가별 수요 전) — 넣는 시연 수요의 납기가 오늘 기준으로 맞음
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax", 700);
  await p.evaluate((k) => {
    const db = JSON.parse(localStorage.getItem(k));
    const back = (iso) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 5); return d.toISOString().slice(0, 10); };
    db.seededOn = back(db.seededOn); delete db.pass60; delete db.demandSignals;
    db.sales = db.sales.map((s) => (s.source === "seed" ? { ...s, saleDate: back(s.saleDate) } : s));
    localStorage.setItem(k, JSON.stringify(db));
  }, DB);
  await go(p, "/ax/products?tab=demand", 900);
  const dm = await p.evaluate((k) => JSON.parse(localStorage.getItem(k)).demandSignals.find((d) => d.id === "demo-dm-2"), DB);
  check("E 5일 전 Demo 자료 → 시연 수요 납기 = 오늘 + 50일 (두 번 옮겨지지 않음)", dm?.dueOn === addDays(TODAY, 50), dm?.dueOn);
  check("E 판정도 그대로 — 에센스 A 생산 추천", (await p.locator('[data-demand-product="p-ess-01"]').getAttribute("data-verdict")) === "PRODUCE");
  await ctx.close();
}

// ───────── D. 빠른 이동에서 찾기
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax", 700);
  await p.keyboard.press("Control+k"); await p.waitForTimeout(300);
  await p.keyboard.type("선주문"); await p.waitForTimeout(300);
  await p.keyboard.press("Enter"); await p.waitForURL(/tab=demand/, { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(500);
  check("D 빠른 이동 '선주문' → Enter → 국가별 수요", p.url().includes("/ax/products?tab=demand") && (await p.locator('[data-testid="demand-board"]').count()) === 1, p.url());
  await ctx.close();
}

check("오류 없음", errsAll.flat().length === 0, errsAll.flat().slice(0, 3).join(" | "));
await browser.close();
summary("PASS 60 국가별 수요 판정");
