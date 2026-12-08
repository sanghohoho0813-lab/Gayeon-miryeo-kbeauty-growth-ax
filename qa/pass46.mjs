// PASS 46 검수 (D-161) — 월별 실적 숫자 근거(고른 달) · 착수 마감 표기
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass46.mjs
import { readFileSync } from "fs";
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const browser = await chromium.launch();
function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false; const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) { const ch = src[i]; if (q) { if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; } else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); cell = ""; rows.push(row); row = []; } else cell += ch; }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const [h, ...b] = rows.filter((r) => r.some((c) => c !== "")); return b.map((r) => Object.fromEntries(h.map((x, i) => [x, r[i] ?? ""])));
}
const sum = (rows, col) => rows.reduce((a, r) => a + (Number(r[col]) || 0), 0);
const kpiValue = (p, label) => p.evaluate((l) => { const t = document.querySelector('[data-testid="monthly-kpis"]').innerText.split("\n").map((x) => x.trim()).filter(Boolean); const i = t.findIndex((x) => x === l || x.endsWith(l)); return i >= 0 ? t[i + 1] : null; }, label);

for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax/monthly", 800);
  const ym = await p.evaluate(() => { const s = document.querySelector('[data-testid="month-stepper"] select'); return s ? s.value : null; });
  // 지난달로 이동 (‹ 버튼)
  await p.locator('[data-testid="month-stepper"] button').first().click(); await p.waitForTimeout(600);
  const month = new URL(p.url()).searchParams.get("m");
  const label = `${month.slice(0, 4)}.${month.slice(5, 7)}`;
  const cardRev = await kpiValue(p, `${label} 매출`), cardGp = await kpiValue(p, "매출총이익");
  check(`${w} 월별 실적 — 지난달(${label})로 이동 · '숫자 근거' 버튼`, !!month && month !== ym && (await p.locator('[data-testid="basis-open"]').count()) === 1, `${month} / ${ym}`);
  await p.locator('[data-testid="basis-open"]').click(); await p.locator('[data-testid="basis-drawer"]').waitFor();
  const keys = await p.locator('[data-testid^="basis-"][data-value]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  check(`${w} 근거 3개 (매출·매출총이익·받을 돈)`, keys.join() === "basis-monthRevenue,basis-grossProfit,basis-receivables", keys.join());
  const v = async (k) => (await p.locator(`[data-testid="basis-${k}"] [data-testid="basis-value"]`).innerText()).trim();
  check(`${w} 근거 값 = 카드 (${label} 매출 · 매출총이익)`, (await v("monthRevenue")) === cardRev && (await v("grossProfit")) === cardGp, `${await v("monthRevenue")}/${cardRev} · ${await v("grossProfit")}/${cardGp}`);
  check(`${w} 근거 이름에 그 달`, (await p.locator('[data-testid="basis-monthRevenue"] h3').innerText()).includes(`${label} 매출`));
  await p.locator('[data-testid="basis-monthRevenue"] h3 button').click(); await p.waitForTimeout(300);
  const period = await p.locator('[data-testid="basis-monthRevenue"] [data-testid="basis-period"]').innerText();
  check(`${w} 기간 = 그 달 1일 ~ 말일 · 비교는 그 전달 전체`, period.startsWith(`${label}.01 ~ ${label}.`) && /그 전달\(/.test(await p.locator('[data-testid="basis-monthRevenue"]').innerText()), period);
  if (w === 1440) {
    for (const [k, col] of [["monthRevenue", "매출"], ["grossProfit", "매출총이익"]]) {
      if (k === "grossProfit") await p.locator('[data-testid="basis-grossProfit"] h3 button').click();
      const [d] = await Promise.all([p.waitForEvent("download"), p.locator(`[data-testid="basis-${k}"] [data-testid="basis-csv"]`).click()]);
      const rows = parseCsv(readFileSync(await d.path(), "utf8"));
      const value = Number(await p.locator(`[data-testid="basis-${k}"]`).getAttribute("data-value"));
      check(`${k} — CSV 합 = 값 · 행은 그 달만 · 파일 이름에 그 달`, sum(rows, col) === value && rows.every((r) => r["판매일"].slice(0, 7) === month) && d.suggestedFilename().includes(`_${month}_`), `${sum(rows, col)} / ${value} · ${d.suggestedFilename()}`);
    }
    const a = await axe(p, '[data-overlay="drawer"]');
    check("서랍 axe", a.length === 0, a.join(" | "));
  } else {
    check("390 가로 넘침 0", (await overflowX(p)) <= 0, `${await overflowX(p)}px`);
  }
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  // 이번 달로 돌아가면 대시보드 근거와 같은 이름
  await p.locator('[data-testid="month-stepper"] button').last().click(); await p.waitForTimeout(600);
  await p.locator('[data-testid="basis-open"]').click(); await p.locator('[data-testid="basis-drawer"]').waitFor();
  check(`${w} 이번 달 — '이번 달 매출'`, (await p.locator('[data-testid="basis-monthRevenue"] h3').innerText()).includes("이번 달 매출"));
  check(`${w} 오류 없음`, errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// 생산 착수 일정 — '마감 지남' 칩은 어제 이전만, 화면 어디에도 D-0을 '마감 지남'으로 쓰지 않음
//   넓은 화면은 표(tbody > tr), 좁은 화면은 목록(ul > li)
const ROWS = '[data-testid="production-schedule"] > li, [data-testid="production-schedule"] tbody > tr';
for (const w of [1440, 390]) {
  const ctx = await newCtx(browser, w, w === 390 ? 844 : 900); const p = await ctx.newPage();
  await go(p, "/ax/products?tab=production", 900);
  const rows = await p.locator(ROWS).evaluateAll((lis) => lis.map((li) => li.innerText.replace(/\s+/g, " ")));
  check(`${w} 착수 일정 — 'D-0' 표기 없음 (오늘이면 '오늘 마감')`, rows.length > 0 && !rows.some((r) => /\bD-0\b/.test(r)), rows.slice(0, 3).join(" | ").slice(0, 200));
  const passed = Number((await p.locator('[data-due="passed"]').innerText()).replace(/\D/g, "")) || 0;
  const todayRows = rows.filter((r) => /오늘 마감/.test(r)).length;
  await p.locator('[data-due="passed"]').click(); await p.waitForTimeout(200);
  const listed = passed ? await p.locator(ROWS).allInnerTexts() : [];
  check(`${w} '마감 지남' 칩 — 목록에 '오늘 마감'이 없음 · 칩 수 = 행 수`, listed.length === passed && !listed.some((r) => /오늘 마감/.test(r)), `칩 ${passed} · 행 ${listed.length} · 오늘 ${todayRows}`);
  await ctx.close();
}

await browser.close();
summary("qa/pass46");
