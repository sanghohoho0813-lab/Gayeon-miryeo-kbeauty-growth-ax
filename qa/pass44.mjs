// PASS 44 검수 — 숫자 근거 (D-159): 대시보드 핵심 숫자의 정의·기간·구성·원본 행
//   근거의 값 = 대시보드 카드의 글 · 내려받은 CSV를 더하면 그 값 · 바로 열기(?basis=) · 권한 · 휴대폰 · 접근성
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass44.mjs
import { readFileSync } from "fs";
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const browser = await chromium.launch();
const after = (p, label) => p.evaluate((l) => { const t = document.querySelector("main").innerText.split("\n").map((x) => x.trim()).filter(Boolean); const i = t.indexOf(l); return i >= 0 ? t[i + 1] ?? "" : ""; }, label);
/** 따옴표 필드를 읽는 작은 CSV 읽기 → 행 객체 배열 */
function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); cell = ""; rows.push(row); row = []; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c !== ""));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
const item = (p, key) => p.locator(`[data-testid="basis-${key}"]`);
async function download(p, key) {
  const [d] = await Promise.all([p.waitForEvent("download"), item(p, key).locator('[data-testid="basis-csv"]').click()]);
  return { name: d.suggestedFilename(), rows: parseCsv(readFileSync(await d.path(), "utf8")) };
}
const sum = (rows, col) => rows.reduce((a, r) => a + (Number(r[col]) || 0), 0);

// ───────── 1440 대표 — 값·펼치기·CSV·복사
{
  const ctx = await newCtx(browser, 1440, 900, { clipboard: true }); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 900);
  const cards = { revenue28: await after(p, "매출"), b2bExport: await after(p, "B2B·수출"), monthRevenue: await after(p, "이번 달 매출"), grossProfit: await after(p, "매출총이익"), receivables: await after(p, "받을 돈 (미수금)"), stockRisk: await after(p, "재고 위험 SKU") };
  const header = (await p.locator('[data-testid="header-period"]').innerText()).replace("최근 4주 · ", "").trim();
  check("핵심 숫자 머리줄에 '숫자 근거' 버튼", (await p.locator('section[aria-label="핵심 숫자"] [data-testid="basis-open"]').count()) === 1);
  await p.locator('[data-testid="basis-open"]').click();
  await p.locator('[data-testid="basis-drawer"]').waitFor();
  check("서랍 — 숫자 6개 · DEMO 표시", (await p.locator('[data-testid^="basis-"][data-value]').count()) === 6 && /DEMO 데이터/.test(await p.locator('[data-testid="basis-drawer"]').innerText()));
  for (const [key, text] of Object.entries(cards)) {
    const shown = (await item(p, key).locator('[data-testid="basis-value"]').innerText()).trim();
    check(`${key} — 근거의 값 = 대시보드 카드의 글`, shown === text && text.length > 0, `${shown} / ${text}`);
  }
  check("처음에는 모두 접혀 있음", (await p.locator('[data-testid="basis-panel"]').count()) === 0);
  // 최근 4주 매출
  const btn = (key) => item(p, key).locator("h3 button");
  await btn("revenue28").click();
  check("펼침 — aria-expanded · 정의·기간·구성", (await btn("revenue28").getAttribute("aria-expanded")) === "true" && /최근 4주\(28일\)/.test(await item(p, "revenue28").innerText()) && (await item(p, "revenue28").locator('[data-testid="basis-parts"] li').count()) >= 3);
  check("기간 = 상단 '분석 기준'의 4주", (await item(p, "revenue28").locator('[data-testid="basis-period"]').innerText()).trim() === header, `${await item(p, "revenue28").locator('[data-testid="basis-period"]').innerText()} / ${header}`);
  for (const [key, col, file] of [["revenue28", "매출", "revenue_4w"], ["b2bExport", "매출", "b2b_export_4w"], ["monthRevenue", "매출", "revenue_month"], ["grossProfit", "매출총이익", "gross_profit_month"], ["receivables", "남은 금액", "receivables"]]) {
    if (key !== "revenue28") await btn(key).click();
    const value = Number(await item(p, key).getAttribute("data-value"));
    const d = await download(p, key);
    check(`${key} — 내려받은 CSV의 '${col}' 합 = 화면 값`, sum(d.rows, col) === value && d.rows.length > 0, `${sum(d.rows, col)} / ${value} (${d.rows.length}행)`);
    check(`${key} — 파일 이름에 날짜·DEMO`, new RegExp(`^miryeo_basis_${file}_\\d{4}-\\d{2}-\\d{2}_DEMO\\.csv$`).test(d.name), d.name);
    const label = await item(p, key).locator('[data-testid="basis-csv"]').innerText();
    check(`${key} — 버튼의 건수 = CSV 행 수`, label.replace(/,/g, "").includes(String(d.rows.length)), `${label} / ${d.rows.length}`);
  }
  check("한 번에 하나만 펼침", (await p.locator('[data-testid="basis-panel"]').count()) === 1);
  await btn("stockRisk").click();
  const risk = await download(p, "stockRisk");
  check("stockRisk — CSV 행 수 = 재고 위험 SKU · 상태는 품절위험·부족주의만", risk.rows.length === Number(await item(p, "stockRisk").getAttribute("data-value")) && risk.rows.every((r) => r["상태"] === "품절위험" || r["상태"] === "부족주의"), JSON.stringify(risk.rows.map((r) => r["상태"])));
  await item(p, "stockRisk").locator('[data-testid="basis-copy"]').click(); await p.waitForTimeout(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  check("글 복사 — DEMO 표시·이름·값·기간·원본 건수", clip.startsWith("[DEMO 데이터 — 실제 실적 아님] 재고 위험 SKU: ") && /기간: /.test(clip) && /원본: 상품 \d+개/.test(clip), clip.slice(0, 120));
  const v = await axe(p, '[data-overlay="drawer"]');
  check("서랍 axe (1440)", v.length === 0, v.join(" | "));
  await btn("stockRisk").click();
  check("다시 누르면 접힘", (await p.locator('[data-testid="basis-panel"]').count()) === 0 && (await btn("stockRisk").getAttribute("aria-expanded")) === "false");
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  check("Esc → 서랍 닫힘", (await p.locator('[data-testid="basis-drawer"]').count()) === 0);
  check("오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── 주소로 바로 열기
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage();
  await go(p, "/ax?basis=receivables", 1000);
  check("?basis=receivables → 서랍이 열리고 받을 돈이 펼쳐짐", (await p.locator('[data-testid="basis-drawer"]').count()) === 1 && (await item(p, "receivables").locator('[data-testid="basis-panel"]').count()) === 1 && (await p.locator('[data-testid="basis-panel"]').count()) === 1);
  check("받을 돈 — 정의에 완납·취소 제외 · 연체 기준", /완납·취소/.test(await item(p, "receivables").innerText()) && /기한이 오늘이면 연체로 세지 않습니다|입금 기한이 지난 건이 없습니다/.test(await item(p, "receivables").innerText()));
  await p.keyboard.press("Escape"); await p.waitForTimeout(500);
  check("닫으면 주소에서 basis가 빠짐 (새로고침해도 다시 열리지 않음)", !p.url().includes("basis=") && (await p.locator('[data-testid="basis-drawer"]').count()) === 0, p.url());
  await go(p, "/ax?basis=nope", 800);
  check("모르는 키는 무시", (await p.locator('[data-testid="basis-drawer"]').count()) === 0);
  await ctx.close();
}

// ───────── 직원 — 재무 숫자의 근거는 보이지 않음
{
  const ctx = await newCtx(browser, 1440, 900);
  await ctx.addInitScript(() => { try { localStorage.setItem("miryeo-demo-role", "STAFF"); } catch { /* noop */ } });
  const p = await ctx.newPage();
  await go(p, "/ax?basis=revenue28", 1000);
  const keys = await p.locator('[data-testid^="basis-"][data-value]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  check("직원 — 재고 위험만 · 매출 근거는 주소로도 열리지 않음", keys.join() === "basis-stockRisk" && (await p.locator('[data-testid="basis-panel"]').count()) === 0, keys.join());
  check("직원 — 대표·관리자만 본다는 안내", /대표·관리자만/.test(await p.locator('[data-testid="basis-drawer"]').innerText()));
  await ctx.close();
}

// ───────── 휴대폰 390 · 밝은 테마
{
  const ctx = await newCtx(browser, 390, 844, { theme: "pure-white" }); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 900);
  const b = await p.locator('[data-testid="basis-open"]').boundingBox();
  check("390 버튼 높이 ≥ 40px · 화면 안", b && b.height >= 40 && b.x >= 0 && b.x + b.width <= 390, JSON.stringify(b));
  check("390 대시보드 가로 넘침 0", (await overflowX(p)) <= 0, `${await overflowX(p)}px`);
  await p.locator('[data-testid="basis-open"]').click();
  await item(p, "monthRevenue").locator("h3 button").click(); await p.waitForTimeout(300);
  const hs = await item(p, "monthRevenue").locator('[data-testid="basis-panel"] button, [data-testid="basis-panel"] a').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  check("390 펼친 근거 — 가로 넘침 0 · 누름 대상 ≥ 40px", (await overflowX(p)) <= 0 && hs.length === 3 && hs.every((h) => h >= 40), `${await overflowX(p)}px · ${hs.join("·")}`);
  check("390 숫자 줄 높이 ≥ 44px", (await p.locator('[data-testid="basis-drawer"] h3 button').evaluateAll((els) => Math.min(...els.map((e) => e.getBoundingClientRect().height)))) >= 44);
  const v = await axe(p, '[data-overlay="drawer"]');
  check("서랍 axe (390 · pure-white)", v.length === 0, v.join(" | "));
  check("390 오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── 현장확인 안내에 질문 한 줄
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage();
  await go(p, "/ax/business", 900);
  const tab = p.getByRole("tab", { name: /현장확인/ });
  if (await tab.count()) { await tab.first().click(); await p.waitForTimeout(500); }
  check("현장확인 예상 질문 — '화면의 숫자는 어떻게 계산한 것입니까?'", /화면의 숫자는 어떻게 계산한 것입니까\?/.test(await p.locator("main").innerText()));
  await ctx.close();
}

await browser.close();
summary("qa/pass44");
