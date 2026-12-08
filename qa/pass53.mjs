// PASS 53 검수 (D-169) — 보고 모드 숫자 슬라이드에서 '숫자 근거' → 보고를 닫고 대시보드 근거 서랍이 그 숫자를 펼친 채 열림
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass53.mjs
import { chromium, check, summary, newCtx, watch, go } from "./lib.mjs";

const browser = await chromium.launch();
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); const errs = watch(p);
  // 대표: 1 표지 · 2 요약 · 3 핵심 숫자 · 4 이번 달 실적 …
  await go(p, "/ax/present?s=1", 900);
  check(`${w} 표지 — '숫자 근거' 없음`, (await p.locator('[data-testid="present-basis"]').count()) === 0);
  for (const [s, key, title] of [[3, "revenue28", "매출 (최근 4주)"], [4, "monthRevenue", "이번 달 매출"]]) {
    await go(p, `/ax/present?s=${s}`, 900);
    const btn = p.locator('[data-testid="present-basis"]');
    check(`${w} ${s}번 슬라이드 — '숫자 근거' 버튼 (누름 대상 44px)`, (await btn.count()) === 1 && (await btn.boundingBox()).height >= 44);
    // 이 화면의 값 (대시보드 근거와 같아야 함)
    await btn.click();
    await p.waitForURL((u) => u.pathname === "/ax", { timeout: 8000 }).catch(() => undefined);
    await p.locator('[data-testid="basis-drawer"]').waitFor({ timeout: 8000 }).catch(() => undefined);
    const opened = await p.locator(`[data-testid="basis-${key}"] [data-testid="basis-panel"]`).count();
    const h3 = (await p.locator(`[data-testid="basis-${key}"] h3`).innerText().catch(() => "")).trim();
    check(`${w} → 대시보드 · 근거 서랍에서 '${title}' 펼침`, new URL(p.url()).pathname === "/ax" && opened === 1 && h3.includes(title), `${p.url()} · ${h3}`);
    await p.keyboard.press("Escape"); await p.waitForTimeout(400);
    check(`${w} 서랍 닫으면 주소에서 basis 빠짐`, !new URL(p.url()).searchParams.has("basis"), p.url());
  }
  // 닫기 버튼은 그대로 대시보드로
  await go(p, "/ax/present?s=2", 900);
  await p.locator('[data-testid="present-close"]').last().click();
  await p.waitForURL((u) => u.pathname === "/ax", { timeout: 8000 }).catch(() => undefined);
  check(`${w} '닫기' — 대시보드(/ax)로, 주소 그대로`, new URL(p.url()).pathname === "/ax" && new URL(p.url()).search === "", p.url());
  check(`${w} 오류 없음`, errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}
// 직원 — 재무 슬라이드가 없어 '숫자 근거' 버튼도 없음
{
  const ctx = await newCtx(browser, 1440, 900);
  await ctx.addInitScript(() => { try { localStorage.setItem("miryeo-demo-role", "STAFF"); } catch { /* noop */ } });
  const p = await ctx.newPage();
  let found = 0;
  for (let s = 1; s <= 6; s++) { await go(p, `/ax/present?s=${s}`, 500); found += await p.locator('[data-testid="present-basis"]').count(); }
  check("직원 — 보고 모드 어느 슬라이드에도 '숫자 근거' 없음 (재무 슬라이드 없음)", found === 0, String(found));
  await ctx.close();
}
await browser.close();
summary("qa/pass53");
