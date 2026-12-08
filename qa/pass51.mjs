// PASS 51 검수 (D-167) — 사업화 실적 자료 '숫자 근거': 근거 값 = 자료 칸 · 원본 행 CSV 합 = 값 · 기간을 바꿔도 같음
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass51.mjs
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
const money = (p, label) => p.evaluate((l) => { const el = [...document.querySelectorAll('[data-testid="business-report"] [data-money]')].find((e) => e.firstElementChild?.textContent.startsWith(l)); return el ? Number(el.getAttribute("data-money")) : null; }, label);
const statText = (p, label) => p.evaluate((l) => { const el = [...document.querySelectorAll('[data-testid="business-report"] .rounded-xl')].find((e) => e.firstElementChild?.textContent.startsWith(l)); return el ? el.innerText : null; }, label);

for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax/business", 900);
  for (const [period, label] of [["last12", "최근 12개월"], ["thisYear", "올해"]]) {
    if (period !== "last12") { await p.getByRole("radio", { name: label }).click(); await p.waitForTimeout(500); }
    const total = await money(p, "기간 매출"), recent = await money(p, "최근 완료 3개월");
    const marginCard = await statText(p, "매출총이익률");
    await p.locator('[data-testid="business-report"] [data-testid="basis-open"]').click(); await p.locator('[data-testid="basis-drawer"]').waitFor();
    const keys = await p.locator('[data-testid^="basis-"][data-value]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    check(`${w} ${label} — 근거 3개 (기간 매출·최근 3개월·이익률)`, keys.join() === "basis-bizTotal,basis-bizRecent3,basis-bizMargin", keys.join());
    const v = async (k) => Number(await p.locator(`[data-testid="basis-${k}"]`).getAttribute("data-value"));
    check(`${w} ${label} — 근거 값 = 자료 칸 (매출 ${total} · 최근 3개월 ${recent})`, (await v("bizTotal")) === total && (await v("bizRecent3")) === recent && total > 0, `${await v("bizTotal")}/${total} · ${await v("bizRecent3")}/${recent}`);
    const mText = (await p.locator('[data-testid="basis-bizMargin"] [data-testid="basis-value"]').innerText()).trim();
    check(`${w} ${label} — 이익률 글 = 자료 칸`, !!marginCard && marginCard.includes(mText), `${mText} / ${marginCard?.replace(/\s+/g, " ")}`);
    if (w === 1440) {
      for (const [k, col] of [["bizTotal", "매출"], ["bizRecent3", "매출"]]) {
        await p.locator(`[data-testid="basis-${k}"] h3 button`).click(); await p.waitForTimeout(200);
        const [d] = await Promise.all([p.waitForEvent("download"), p.locator(`[data-testid="basis-${k}"] [data-testid="basis-csv"]`).click()]);
        const rows = parseCsv(readFileSync(await d.path(), "utf8"));
        check(`${label} ${k} — CSV 합 = 값 · 파일 이름에 기간`, sum(rows, col) === (await v(k)) && d.suggestedFilename().includes(`_${period}_`) && /_DEMO\.csv$/.test(d.suggestedFilename()), `${sum(rows, col)} / ${await v(k)} · ${d.suggestedFilename()}`);
      }
      await p.locator('[data-testid="basis-bizMargin"] h3 button').click(); await p.waitForTimeout(200);
      const [d] = await Promise.all([p.waitForEvent("download"), p.locator('[data-testid="basis-bizMargin"] [data-testid="basis-csv"]').click()]);
      const rows = parseCsv(readFileSync(await d.path(), "utf8"));
      const rate = Math.round((sum(rows, "매출총이익") / sum(rows, "매출")) * 1000) / 10;
      check(`${label} 이익률 — CSV 매출총이익 합 ÷ 매출 합 = 화면 %`, `${rate}%` === mText, `${rate}% / ${mText}`);
      if (period === "last12") { const a = await axe(p, '[data-overlay="drawer"]'); check("서랍 axe", a.length === 0, a.join(" | ")); }
    } else if (period === "last12") {
      check("390 가로 넘침 0 (서랍)", (await overflowX(p)) <= 0, `${await overflowX(p)}px`);
    }
    await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  }
  // 인쇄에는 버튼이 나오지 않음
  check(`${w} 인쇄 숨김 — 숫자 근거 버튼 칸 data-print=hide`, await p.locator('[data-testid="business-report"] [data-testid="basis-open"]').evaluate((b) => !!b.closest('[data-print="hide"]')));
  check(`${w} 오류 없음`, errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

await browser.close();
summary("qa/pass51");
