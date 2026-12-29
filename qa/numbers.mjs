// 숫자 대조 검수 (PASS 43, D-154 ~ D-156) — 같은 숫자는 화면이 달라도 같고, 라벨이 말하는 기간·조건대로 센 값인지
//   자료를 바꿔 가며 본다: 시연 자료 그대로 · 채널 끄기 · 막 팔리기 시작한 상품 · 판매 없는 상품 · 입력이 이틀 밀림 · 미래 날짜 판매 · 이번 달 입력 전
//   node qa/numbers.mjs
import { chromium, check, summary, newCtx, watch, go, openAnalysis } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const iso = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(d);
const TODAY = iso(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const kr = (s) => s.replaceAll("-", ".");
const ago = (s) => Math.round((Date.parse(`${TODAY}T00:00:00Z`) - Date.parse(`${s}T00:00:00Z`)) / 86_400_000);

/** 본문에서 '라벨' 줄 바로 다음 줄 */
const after = (p, label) => p.evaluate((l) => { const t = document.querySelector("main").innerText.split("\n").map((x) => x.trim()).filter(Boolean); const i = t.indexOf(l); return i >= 0 ? t[i + 1] ?? "" : ""; }, label);
const mainText = (p) => p.evaluate(() => document.querySelector("main").innerText);
const readDb = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), DB);
/** 저장된 Demo 자료를 고친 뒤 다시 연다 */
async function withDb(ctx, change, arg) {
  const p = await ctx.newPage();
  await go(p, "/ax", 500);
  await p.evaluate(([k, src, a]) => { const db = JSON.parse(localStorage.getItem(k)); new Function("db", "a", src)(db, a); localStorage.setItem(k, JSON.stringify(db)); }, [DB, change, arg]);
  return p;
}
const BAD = /null|undefined|NaN|Infinity/;

// ───────── A. 시연 자료 그대로 — 화면끼리 같은 숫자
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 800);
  const db = await readDb(p);
  const revenue = await after(p, "매출");
  const risk = await after(p, "재고 위험 SKU");
  // 판매 기록으로 직접 계산: 최근 4주(오늘−27일 ~ 오늘) 매출 — 시연 자료는 모든 채널이 매일 입력
  const lastSale = db.sales.reduce((a, s) => (s.saleDate <= TODAY && s.saleDate > a ? s.saleDate : a), "");
  const rev28 = db.sales.filter((s) => { const d = ago(s.saleDate) - ago(lastSale); return d >= 0 && d < 28; }).reduce((a, s) => a + s.revenue, 0);
  const shown = Number(revenue.replace(/[^0-9.]/g, "")) * (revenue.includes("억") ? 1e8 : revenue.includes("만") ? 1e4 : 1);
  check("A 대시보드 '매출' = 판매 기록으로 직접 계산한 최근 4주 합 (표시 자릿수 안에서)", Math.abs(shown - rev28) <= (revenue.includes("억") ? 5e6 : 5e3), `${revenue} vs ${rev28}`);
  // 분석 탭 '재고 부족' 개수 = 재고 위험 SKU
  await openAnalysis(p);
  await p.getByRole("tab", { name: /재고 위험/ }).click().catch(() => {}); await p.waitForTimeout(400);
  const zone = await p.evaluate(() => { const b = [...document.querySelectorAll("main .badge, main span")].find((e) => /^재고 부족 \d+$/.test(e.textContent.trim())); return b ? b.textContent.trim() : ""; });
  check("A 대시보드 '재고 위험 SKU N개' = 분석 '재고 부족 N'", zone === `재고 부족 ${parseInt(risk, 10)}`, `${risk} / ${zone}`);
  await go(p, "/ax/channels", 700);
  const total = await p.locator('[data-testid="channel-total"]').innerText();
  check("A 채널 화면 합계 = 대시보드 매출", total.startsWith(`합계 ${revenue}`) && !/별도/.test(total), `${total} / ${revenue}`);
  await go(p, "/ax/products?tab=inventory&status=%EC%9C%84%ED%97%98", 800);
  const rows = await p.locator("main table tbody tr").count();
  check("A 재고 화면 '위험' 목록 행 수 = 재고 위험 SKU", rows === parseInt(risk, 10), `${rows} / ${risk}`);
  // 상품 창 '채널별 판매 (최근 8주)' 합 = 그 상품의 최근 8주 판매 (전체 기간 합이 아님)
  const prod = db.products[0];
  await go(p, `/ax/products?tab=list&p=${encodeURIComponent(prod.id)}`, 900);
  const drawer = Number(await p.locator('[data-testid="drawer-by-channel"]').getAttribute("data-total"));
  const mine = db.sales.filter((s) => s.productId === prod.id && s.saleDate <= lastSale);
  const units8w = mine.filter((s) => ago(s.saleDate) - ago(lastSale) < 56).reduce((a, s) => a + s.units, 0);
  const unitsAll = mine.reduce((a, s) => a + s.units, 0);
  check("A 상품 창 '채널별 판매 (최근 8주)' 합 = 최근 8주 판매 (전체 기간 합과 다름)", drawer === units8w && unitsAll > units8w, `창 ${drawer} · 8주 ${units8w} · 전체 ${unitsAll}`);
  // 판매 상태 배지는 지금 성장률로 — 배지와 성장률이 어긋나지 않음
  await go(p, "/ax/products", 700);
  const mismatch = await p.evaluate(() => [...document.querySelectorAll("main table tbody tr")].map((tr) => tr.innerText.replace(/\s+/g, " ")).filter((t) => { const g = t.match(/([+-]?\d+(?:\.\d+)?)%\s*(성장|안정|부진|신규|판매 없음)/); if (!g) return false; const v = Number(g[1]); const want = v > 10 ? "성장" : v < -10 ? "부진" : "안정"; return g[2] !== want; }));
  check("A 상품 목록 — 배지(성장·안정·부진)가 옆의 성장률과 맞음", mismatch.length === 0, mismatch.join(" | ").slice(0, 200));
  check("A 오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── B. 채널을 꺼도 이미 판 매출은 합계에 남는다
{
  const ctx = await newCtx(browser, 1440, 900);
  const p0 = await ctx.newPage(); await go(p0, "/ax", 700);
  const before = await after(p0, "매출"); await p0.close();
  const p = await withDb(ctx, `const c = db.channels.find((x) => x.active && db.sales.some((s) => s.channelId === x.id && s.source === "seed")); c.active = false; window.__off = c.name;`);
  await go(p, "/ax", 800);
  check("B 채널 하나를 꺼도 대시보드 '매출'은 그대로", (await after(p, "매출")) === before, `${before} → ${await after(p, "매출")}`);
  await go(p, "/ax/channels", 700);
  const total = await p.locator('[data-testid="channel-total"]').innerText();
  check("B 채널 화면 — 합계가 줄고 '사용 안 하는 채널 … 별도'를 밝힘", /사용 안 하는 채널 .+ 별도/.test(total) && !total.startsWith(`합계 ${before}`), total);
  await ctx.close();
}

// ───────── C. 막 팔리기 시작한 상품 · 판매 없는 상품
{
  const ctx = await newCtx(browser, 1440, 900);
  const p = await withDb(ctx, `
    const ch = db.channels.find((x) => x.active).id, base = db.products[0];
    const mk = (id, sku, name) => ({ ...base, id, sku, name, isDemo: false, status: "신규", leadTimeDays: null, moq: null });
    db.products.push(mk("qa-new", "QA-NEW", "QA 새상품"), mk("qa-idle", "QA-IDLE", "QA 안팔림"));
    db.inventory.push({ productId: "qa-new", currentStock: 150, safetyStock: 0, incomingStock: 0 }, { productId: "qa-idle", currentStock: 500, safetyStock: 10, incomingStock: 0 });
    for (let i = 0; i < 7; i++) db.sales.push({ id: "qa-s" + i, productId: "qa-new", channelId: ch, saleDate: a[i], units: 10, revenue: 10 * base.price, source: "manual" });
  `, Array.from({ length: 7 }, (_, i) => addDays(TODAY, -i)));
  const errs = watch(p);
  await go(p, "/ax/products", 800);
  const row = (sku) => p.evaluate((s) => [...document.querySelectorAll("main table tbody tr")].find((tr) => tr.innerText.includes(s))?.innerText.replace(/\s+/g, " ") ?? "", sku);
  const n = await row("QA-NEW"), idle = await row("QA-IDLE");
  check("C 판매 7일째 상품 — 성장률 대신 '신규' (%를 만들지 않음)", /70 신규/.test(n) && !/%/.test(n.split("70 신규")[1] ?? ""), n);
  check("C 판매 없는 상품 — '-' · '판매 없음'", /0 - 판매 없음/.test(idle), idle);
  await go(p, "/ax/products?tab=inventory", 800);
  const inv = await row("QA-NEW"), invIdle = await row("QA-IDLE");
  check("C 재고 — 7일치 자료는 7일로 나눈 속도(10개/일) · 약 15일 · 부족주의", /10\.0개\/일/.test(inv) && /약 15일/.test(inv) && /부족주의/.test(inv), inv);
  check("C 재고 — 판매 없는 상품은 '판매 없음' (과잉 아님)", /판매 없음/.test(invIdle) && !/과잉/.test(invIdle), invIdle);
  for (const r of ["/ax", "/ax/products?tab=inventory", "/ax/products?tab=production", "/ax/growth", `/ax/products?tab=list&p=qa-idle`, `/ax/products?tab=list&p=qa-new`]) {
    await go(p, r, 700);
    const t = (await mainText(p)) + (await p.locator('[role="dialog"]').allInnerTexts()).join(" ");
    const bad = t.split("\n").filter((l) => BAD.test(l) || /약 -분/.test(l)).slice(0, 2);
    check(`C ${r} 글에 null·NaN·'약 -분' 없음`, bad.length === 0, bad.join(" | ").slice(0, 160));
  }
  check("C 오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── D. 판매 입력이 이틀 밀림 — 날짜 표시는 숫자와 같은 날(판매 기준일)까지
{
  const asOf = addDays(TODAY, -2);
  const ctx = await newCtx(browser, 1440, 900);
  const p = await withDb(ctx, `db.sales = db.sales.filter((s) => s.saleDate <= a);`, asOf);
  await go(p, "/ax", 900);
  const header = await p.locator('[data-testid="header-period"]').innerText();
  check("D 상단 '분석 기준' = 판매 기준일까지의 4주 (오늘이 아님)", header.trim() === `최근 4주 · ${kr(addDays(asOf, -27))} ~ ${kr(asOf)}`, header);
  const period = await p.locator('[data-testid="finance-period"]').innerText();
  const row = await p.locator('[data-testid="finance-row"]').innerText();
  if (asOf.slice(0, 7) === TODAY.slice(0, 7)) {
    const day = Number(asOf.slice(8));
    check("D '이번 달 (N일까지)'의 N = 판매 기준일 = '지난달 1~N일 대비'의 N", period.includes(`(${day}일까지)`) && row.includes(`지난달 1~${day}일 대비`), `${period} / ${row.replace(/\n/g, " ").slice(0, 120)}`);
  } else {
    check("D 이번 달 판매가 아직 없으면 '판매 입력 전' (지난달과 비교하지 않음)", period.includes("판매 입력 전") && !/-100%/.test(row), `${period} / ${row.replace(/\n/g, " ").slice(0, 120)}`);
  }
  await ctx.close();
}

// ───────── E. 날짜를 잘못 넣은 미래 판매 한 줄 — 숫자를 바꾸지 않는다
{
  const ctx = await newCtx(browser, 1440, 900);
  const p0 = await ctx.newPage(); await go(p0, "/ax", 700);
  const month0 = await after(p0, "이번 달 매출"), rev0 = await after(p0, "매출"); await p0.close();
  const future = addDays(TODAY, 5 > 31 - Number(TODAY.slice(8)) ? 1 : 5); // 가능하면 같은 달 안의 미래 날짜
  const p = await withDb(ctx, `db.sales.push({ id: "qa-future", productId: db.products[0].id, channelId: db.channels.find((x) => x.active).id, saleDate: a, units: 999, revenue: 999999999, source: "manual" });`, future);
  await go(p, "/ax", 900);
  check("E 미래 날짜 판매가 있어도 '이번 달 매출'·'매출'은 그대로", (await after(p, "이번 달 매출")) === month0 && (await after(p, "매출")) === rev0, `${month0} → ${await after(p, "이번 달 매출")} · ${rev0} → ${await after(p, "매출")}`);
  const head = await p.evaluate(() => document.querySelector("main").innerText.slice(0, 400));
  check("E '최근 판매일'이 미래 날짜가 아님", head.includes(`최근 판매일 ${kr(TODAY)}`) && !head.includes(kr(future)), head.replace(/\n/g, " ").slice(0, 160));
  await go(p, "/ax/monthly", 800);
  check("E 월별 실적 이번 달 매출도 그대로", (await mainText(p)).includes(month0));
  await ctx.close();
}

// ───────── F. 이번 달 판매를 아직 넣지 않음 — '−100%'로 보이지 않는다
{
  const ctx = await newCtx(browser, 1440, 900);
  const p = await withDb(ctx, `db.sales = db.sales.filter((s) => s.saleDate.slice(0, 7) < a);`, TODAY.slice(0, 7));
  const errs = watch(p);
  await go(p, "/ax", 900);
  const period = await p.locator('[data-testid="finance-period"]').innerText();
  const row = (await p.locator('[data-testid="finance-row"]').innerText()).replace(/\n/g, " ");
  check("F 대시보드 — '이번 달 (판매 입력 전)' · -100% 없음", period.includes("판매 입력 전") && !/-100%/.test(row) && /아직 입력되지 않았습니다/.test(row) && !/비교 기준/.test(row), `${period} / ${row.slice(0, 140)}`);
  await go(p, "/ax/monthly", 800);
  const kpis = (await p.locator('[data-testid="monthly-kpis"]').innerText()).replace(/\n/g, " ");
  check("F 월별 실적 — 지난달과 비교하지 않음", !/-100%/.test(kpis) && /아직 입력되지 않았습니다/.test(kpis), kpis.slice(0, 160));
  check("F 오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

await browser.close();
summary("qa/numbers");
