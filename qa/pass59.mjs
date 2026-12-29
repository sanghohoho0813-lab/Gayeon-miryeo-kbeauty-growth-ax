// PASS 59 검수 — 간편 화면 3 (D-177): 나머지 화면 — AI 인사이트 근거 접기 · 영어 상태 글 없음 · DEMO 안내 짧게 ·
//   공개 전 점검 '참고' 접기 · 운영 점검 정상 항목 기준 줄 없음 · 내보내기 설명 한 줄 · 백업·상품 등록 설명 접기 ·
//   채널별 상세 한 줄 · 정산 끝 안내는 ⓘ · 화면 글 양 (PASS 58 때 390 측정값보다 적게)
//   node qa/pass59.mjs   (앱: npm run build && npx next start -p 3100 · AXE_PATH 필요)
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const browser = await chromium.launch();
const errsAll = [];
const len = (p) => p.evaluate(() => document.querySelector("main").innerText.length);
// PASS 58 배포 뒤 390에서 잰 본문 글자 수 (공백 포함)
const BEFORE = { "/ax/channels": 1353, "/ax/channels?tab=settlements": 1098, "/ax/reports": 1180, "/ax/system": 1213, "/ax/data?tab=export": 1039, "/ax/start": 777, "/ax/data?tab=products": 681 };

// ───────── A. 390 — 화면 글 양 · 넘침
{
  const ctx = await newCtx(browser, 390, 844); const p = await ctx.newPage(); errsAll.push(watch(p));
  for (const [r, b] of Object.entries(BEFORE)) {
    await go(p, r, 800);
    const n = await len(p);
    check(`A 390 ${r} 글 줄어듦 (${b}자 → ${n}자)`, n < b, `${b} → ${n}`);
    check(`A 390 ${r} 넘침 0`, (await overflowX(p)) <= 0);
  }
  await ctx.close();
}

// ───────── B. 화면별 확인 (1440 · 390)
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); errsAll.push(watch(p));
  // 채널 — AI 인사이트 근거는 접힘
  await go(p, "/ax/channels", 900);
  const ins = p.locator('[data-testid="insight-card"]').first();
  check(`${w} 채널 — AI 인사이트 결론은 보이고 근거 목록은 접힘`, (await ins.locator("p").first().isVisible()) && !(await ins.locator("li").first().isVisible()));
  await ins.locator("summary").click(); await p.waitForTimeout(200);
  check(`${w} 채널 — '근거 n개'를 누르면 근거가 보임`, await ins.locator("li").first().isVisible());
  if (w === 390) {
    const card = p.locator("[data-channel-card]").first();
    const sum = await card.locator("summary").innerText();
    check("390 채널별 상세 — 접힌 줄에 이름·매출·증감, 할인율·주요 SKU는 펼쳐야 보임", /원/.test(sum) && !(await card.getByText("평균 할인율").isVisible()));
    await card.locator("summary").click(); await p.waitForTimeout(200);
    check("390 채널별 상세 — 펼치면 수량·할인율·입력·주요 SKU", await card.getByText("평균 할인율").isVisible() && await card.getByText("주요 SKU").isVisible());
    const v = await axe(p, '[data-testid="channel-cards"]');
    check("390 채널별 상세 axe 0건", v.length === 0, v.join(" | "));
  }
  // 정산 — 끝 안내 문장은 카드 ⓘ로
  await go(p, "/ax/channels?tab=settlements", 900);
  check(`${w} 정산 — '연체된 받을 돈은 …' 문장이 본문에 없음 (ⓘ 안내로)`, !(await p.locator("main").innerText()).includes("연체된 받을 돈은 AI Growth Center에"));
  // 실증 — 영어 상태 글 없음
  await go(p, "/ax/reports", 900);
  const rep = await p.locator("main").innerText();
  check(`${w} 실증 — REQUIRED·UNKNOWN·UNASSIGNED 없음`, !/REQUIRED|UNKNOWN|UNASSIGNED/.test(rep));
  // 공개 전 점검 — 문제만 펼침, 참고는 접힘
  await go(p, "/ax/system", 1200);
  const vis = await p.locator("[data-check]").evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.getAttribute("data-status")));
  check(`${w} 공개 전 점검 — 처음 보이는 항목은 문제·확인 필요만 (참고·정상은 접힘)`, vis.length > 0 && vis.every((s) => s !== "info" && s !== "ok"), vis.join(","));
  const fold = p.locator('[data-testid^="info-"] button').first();
  await fold.click(); await p.waitForTimeout(200);
  check(`${w} 공개 전 점검 — '참고 n건'을 누르면 참고 항목이 보임`, (await p.locator('[data-check][data-status="info"]').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).length)) > 0);
  // 시작 가이드 — 정상 항목은 기준 줄 없음
  await go(p, "/ax/start", 900);
  const rows = await p.locator("[data-routine]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-done"), e.innerText.includes("기준:")]));
  check(`${w} 운영 점검 — 정상 항목은 기준 줄 없음 · 확인 필요 항목은 기준 줄 있음`, rows.length > 0 && rows.every(([d, has]) => (d === "1" ? !has : has)), JSON.stringify(rows));
  // 내보내기 — 설명 한 줄
  await go(p, "/ax/data?tab=export", 900);
  const lines = await p.evaluate(() => [...document.querySelectorAll("main li .line-clamp-1")].map((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
  check(`${w} 내보내기 — 항목 설명이 한 줄`, lines.length >= 8 && lines.every((x) => x <= 1.1), lines.map((x) => x.toFixed(1)).join(","));
  const tc = await p.locator('[data-testid="transfer-card"]').innerText();
  check(`${w} 백업 — 포함·제외 목록은 접힘`, !tc.includes("포함: 채널·상품") && tc.includes("백업에 들어가는 것"));
  await ctx.close();
}

// ───────── C. DEMO 안내는 짧게
{
  const ctx = await newCtx(browser, 390, 844); const p = await ctx.newPage(); errsAll.push(watch(p));
  for (const [r, t] of [["/ax/start", "DEMO — 직접 입력한 것만 완료로 셉니다"], ["/ax/system", "DEMO — 데이터베이스 점검은 Live 연결 후"], ["/ax/data", "DEMO — 입력값은 이 브라우저에만 저장"]]) {
    await go(p, r, 800);
    check(`C ${r} DEMO 안내 한 줄`, (await p.locator("main").innerText()).includes(t), t);
  }
  await ctx.close();
}

check("오류 없음", errsAll.flat().length === 0, errsAll.flat().slice(0, 3).join(" | "));
await browser.close();
summary("PASS 59 간편 화면 3");
