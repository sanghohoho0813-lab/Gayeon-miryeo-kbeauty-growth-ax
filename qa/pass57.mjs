// PASS 57 검수 — 간편 화면 (D-173 ~ D-175): 상단 막대 3개 · 내 메뉴 · 홈 글 양 · 분석 접기 · 할 일 행 · 처리 창 결론 먼저
//   node qa/pass57.mjs   (앱: npm run build && npx next start -p 3100 · AXE_PATH 필요)
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const errsAll = [];
const mainLen = (p) => p.evaluate(() => document.querySelector("main").innerText.length);

// ───────── A. 상단 막대 · 내 메뉴 (1440)
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax", 900);
  const bar = await p.locator("header").first().evaluate((h) => [...h.querySelectorAll("a, button")].filter((e) => e.offsetParent !== null).map((e) => (e.getAttribute("aria-label") || e.innerText).trim()));
  check("A 상단 막대에 보이는 버튼 = 검색·알림·내 메뉴 3개", bar.length === 3, bar.join(" | "));
  check("A 상단 막대에 화면 색·새로고침·고객 화면·설정·시계 없음", !(await p.locator('header [aria-label="화면 색 고르기"], header [aria-label="데이터 새로고침"], header [aria-label="설정"]').count()) && !bar.some((t) => /고객 화면/.test(t)));
  check("A 분석 기준은 홈 핵심 숫자 머리줄에", (await p.locator('section[aria-label="핵심 숫자"] [data-testid="header-period"]').count()) === 1 && (await p.locator('header [data-testid="header-period"]').count()) === 0);
  await p.locator('[data-testid="profile-menu"]').click(); await p.waitForTimeout(250);
  const menu = (await p.locator('[data-testid="profile-menu"] + div').innerText()).replace(/\s+/g, " ");
  check("A 내 메뉴 — 역할 3 · 고객 화면 · 설정 · 새로고침 · 화면 보기", ["대표", "관리자", "직원", "고객 화면 보기", "설정", "데이터 새로고침", "화면 보기"].every((t) => menu.includes(t)), menu.slice(0, 160));
  const v = await axe(p, '[data-testid="profile-menu"] + div');
  check("A 내 메뉴 axe 0건", v.length === 0, v.join(" | "));
  // 역할 바꾸기 → 메뉴(직원은 월별 실적 없음)
  await p.locator('[data-testid="profile-menu"] + div button', { hasText: "직원" }).click(); await p.waitForTimeout(500);
  check("A 내 메뉴에서 직원으로 → 왼쪽 메뉴에 월별 실적 없음", (await p.locator('aside nav a[href="/ax/monthly"]').count()) === 0);
  await p.locator('[data-testid="profile-menu"]').click(); await p.waitForTimeout(250);
  await p.locator('[data-testid="profile-menu"] + div button', { hasText: "대표" }).click(); await p.waitForTimeout(500);
  check("A 대표로 되돌림 → 월별 실적 다시 보임", (await p.locator('aside nav a[href="/ax/monthly"]').count()) === 1);
  await p.locator('[data-testid="profile-menu"]').click(); await p.waitForTimeout(250);
  await p.locator('[data-testid="profile-menu"] + div a', { hasText: "설정" }).click(); await p.waitForURL(/\/ax\/settings/); await p.waitForTimeout(400);
  check("A 내 메뉴 '설정' → 설정 화면 (화면 색은 설정에)", (await p.locator("main h1").innerText()).includes("설정"));
  await ctx.close();
}

// ───────── B. 홈 — 글 양 · 분석 접기 · 할 일 행
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax", 900);
  const len = await mainLen(p);
  check("B 홈 본문 글자 수 1,100자 이하 (PASS 56: 1,681자)", len <= 1100, String(len));
  check("B 분석은 처음에 접힘 (탭 없음)", (await p.locator('[data-testid="analysis-toggle"]').getAttribute("aria-expanded")) === "false" && (await p.getByRole("tablist", { name: "분석 보기" }).count()) === 0);
  await p.locator('[data-testid="analysis-toggle"]').click(); await p.waitForTimeout(300);
  check("B '펼치기' → 분석 탭 보임", (await p.getByRole("tablist", { name: "분석 보기" }).count()) === 1);
  await go(p, "/ax", 800);
  check("B 펼친 상태를 이 브라우저에 기억", (await p.locator('[data-testid="analysis-toggle"]').getAttribute("aria-expanded")) === "true");
  await p.locator('[data-testid="analysis-toggle"]').click(); await go(p, "/ax", 800);
  check("B 접기도 기억", (await p.locator('[data-testid="analysis-toggle"]').getAttribute("aria-expanded")) === "false");
  const rows = await p.locator("[data-action-row]").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ")));
  check("B 할 일 행 — '오늘 먼저'·'담당 미지정'·'처리하기' 글 없음", rows.length > 0 && rows.every((t) => !/오늘 먼저|담당 미지정|처리하기/.test(t)), rows[0]);
  const db = await p.evaluate((k) => JSON.parse(localStorage.getItem(k)), DB);
  const first = db.actions.find((a) => rows[0].includes(a.title));
  check("B 할 일 행 — 제목과 회색 줄(카테고리 · 판단)", !!first && rows[0].includes(first.category), rows[0]);
  // 숫자는 그대로 — 핵심 숫자 7칸
  const labels = ["매출", "등록 SKU", "재고 위험 SKU", "B2B·수출", "이번 달 매출", "매출총이익", "받을 돈 (미수금)"];
  const text = await p.locator('section[aria-label="핵심 숫자"]').innerText();
  check("B 핵심 숫자 7칸 그대로", labels.every((l) => text.includes(l)), text.slice(0, 120));
  check("B 보조 글 줄임 — '성장 n · 부진 n'·'과잉 n개 별도'·'원가 입력 제품 기준' 없음", !/성장 \d+ · 부진 \d+|과잉 \d+개 별도|원가 입력 제품 기준/.test(text));
  await ctx.close();
}

// ───────── C. 처리 창 — 결론 먼저 · 나머지는 접힘
{
  const ctx = await newCtx(browser, 1440, 1000); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax", 800);
  const a = await p.evaluate((k) => JSON.parse(localStorage.getItem(k)).actions.find((x) => x.ruleKey?.startsWith("lead:") && x.status === "NEW"), DB);
  await go(p, `/ax/growth?a=${a.id}`, 1000);
  const d = p.locator('[data-overlay="drawer"]');
  check("C 권장 행동이 맨 위 큰 글", (await d.locator('[data-testid="action-recommendation"]').innerText()).trim() === a.recommendation);
  const ev = await d.locator('[data-testid="action-evidence"]').innerText();
  check("C 근거 숫자가 바로 보임", a.evidence.every((e) => ev.includes(e)), ev.slice(0, 120));
  check("C '자세히'·KPI 기록·처리 이력은 접힘", (await d.locator('details[open]').count()) === 0 && (await d.locator('[data-testid="action-history"]').count()) === 1);
  const top = await d.locator('[data-testid="action-recommendation"]').evaluate((e) => e.getBoundingClientRect().top);
  check("C 권장 행동이 첫 화면 안 (위에서 400px 안)", top < 400, String(Math.round(top)));
  await d.locator('[data-testid="action-history"] summary').click(); await p.waitForTimeout(200);
  check("C 처리 이력 펼침", (await d.locator('[data-testid="action-history"][open]').count()) === 1);
  const v = await axe(p, '[data-overlay="drawer"]');
  check("C 처리 창 axe 0건", v.length === 0, v.join(" | "));
  await ctx.close();
}

// ───────── D. 390 — 머리줄 한 줄 · 넘침 없음 · 홈 길이
{
  const ctx = await newCtx(browser, 390, 844); const p = await ctx.newPage(); errsAll.push(watch(p));
  await go(p, "/ax", 900);
  const head = await p.locator('section[aria-label="핵심 숫자"] [data-testid="header-period"]').evaluate((e) => ({ h: Math.round(e.getBoundingClientRect().height), text: e.innerText }));
  check("D 390 핵심 숫자 기간 글 한 줄 · 연도 생략 (PASS 56: 머리줄 세 줄)", head.h <= 26 && /^최근 4주 · \d{2}\.\d{2} ~ \d{2}\.\d{2}$/.test(head.text), JSON.stringify(head));
  check("D 390 '숫자 근거'는 아이콘(이름은 화면 읽기용)", (await p.locator('[data-testid="basis-open"]').getAttribute("aria-label")) === "숫자 근거");
  check("D 390 넘침 0", (await overflowX(p)) <= 0);
  const h = await p.evaluate(() => document.documentElement.scrollHeight);
  check("D 390 홈 길이 2,800px 이하 (PASS 56: 3,945px)", h <= 2800, String(h));
  const bar = await p.locator("header").first().evaluate((hd) => [...hd.querySelectorAll("a, button")].filter((e) => e.offsetParent !== null).length);
  check("D 390 상단 막대 버튼 = 메뉴·로고·검색·알림·내 메뉴 5개 이하", bar <= 5, String(bar));
  await ctx.close();
}

check("오류 없음", errsAll.flat().length === 0, errsAll.flat().slice(0, 3).join(" | "));
await browser.close();
summary("PASS 57 간편 화면");
