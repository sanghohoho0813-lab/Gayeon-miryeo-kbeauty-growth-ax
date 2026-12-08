// PASS 45 검수 — 12주 실증 Evidence Pack (D-160)
//   Pilot 시작일을 월요일로 두면 Pack의 주 = 주간 리포트의 주 → 같은 주의 숫자가 두 화면에서 같은지 대조한다.
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass45.mjs
import { readFileSync } from "fs";
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = (s) => addDays(s, -((new Date(`${s}T00:00:00Z`).getUTCDay() + 6) % 7));
const START = addDays(monday(TODAY), -35); // 5주 전 월요일 → 지금 Week 5
const W = (k) => addDays(START, 7 * k);
const at = (day, hh = "03") => `${day}T${hh}:00:00.000Z`;
const statAfter = (p, root, label) => p.evaluate(([r, l]) => { const t = document.querySelector(r).innerText.split("\n").map((x) => x.trim()).filter(Boolean); const i = t.indexOf(l); return i >= 0 ? t[i + 1] : null; }, [root, label]);
function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false; const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) { const ch = src[i]; if (q) { if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; } else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); cell = ""; rows.push(row); row = []; } else cell += ch; }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const [h, ...b] = rows.filter((r) => r.some((c) => c !== "")); return b.map((r) => Object.fromEntries(h.map((x, i) => [x, r[i] ?? ""])));
}

// ───────── 1. 시연 자료 그대로 (Pilot 미지정)
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax/reports", 800);
  check("실증 화면에 '12주 Evidence Pack' 링크", (await p.locator('[data-testid="pack-link"]').count()) === 1);
  // 실증 화면 Money KPI 카드의 '현재 (최근 28일)' 값
  const revenue = await p.evaluate(() => { const dt = [...document.querySelectorAll('[data-testid="kpi-REVENUE"] dt')].find((e) => e.textContent.startsWith("현재")); return (dt?.nextElementSibling?.querySelector("span")?.textContent ?? "").trim(); });
  await p.locator('[data-testid="pack-link"]').click(); await p.waitForURL("**/ax/reports/pack"); await p.waitForTimeout(800);
  check("Pack — 제목·DEMO 경고·'Pilot 시작일 미지정'", (await p.title()).startsWith("12주 Evidence Pack") && (await p.locator('[data-testid="pack-demo-warning"]').count()) === 1 && /Pilot 시작일 미지정/.test(await p.locator('[data-testid="pack-period"]').innerText()));
  check("Pack — 최근 13주 13행 · 마지막 '최근 7일'", (await p.locator('[data-testid="pack-weeks"] tbody tr').count()) === 13 && /최근 7일/.test(await p.locator('[data-testid="pack-weeks"] tbody tr').last().innerText()));
  const packRev = await p.locator('[data-kpi="REVENUE"] td').nth(2).innerText();
  check("Pack REVENUE(최근 28일) = 실증 화면 REVENUE", revenue !== "" && packRev.trim() === revenue, `${packRev} / ${revenue}`);
  check("오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── 2. Pilot 시작일(5주 전 월요일) + 지난 주들의 Action·Proof·Baseline 기록 → 주간 리포트와 대조
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 800);
  const seeded = await p.evaluate(([k, start, w, ats]) => {
    const db = JSON.parse(localStorage.getItem(k));
    db.org.pilotStartedOn = start; db.org.axOwnerName = "검수 담당";
    const [a1, a2, a3] = db.actions;
    const mk = (a, created) => { a.createdAt = created; a.updatedAt = created; };
    mk(a1, ats.a1c); mk(a2, ats.a2c); mk(a3, ats.a3c);
    a1.status = "DONE"; a2.status = "IN_PROGRESS"; a3.status = "DISMISSED";
    const ev = (a, to, t, who) => db.actionEvents.push({ id: "qa-ev-" + db.actionEvents.length, growthActionId: a.id, fromStatus: null, toStatus: to, actorName: who, createdAt: t });
    ev(a1, "IN_PROGRESS", ats.a1s, "대표 (Demo)"); ev(a1, "DONE", ats.a1d, "직원 (Demo)"); ev(a2, "IN_PROGRESS", ats.a2s, "관리자 (Demo)"); ev(a3, "DISMISSED", ats.a3x, "대표 (Demo)");
    db.proofEvents.push({ id: "qa-proof-1", growthActionId: a1.id, eventType: "PRODUCTION_ADJUSTMENT", trigger: "검수 계기", decision: "검수 판단", decisionMethod: "RULE", why: "", humanApproval: "대표", action: "검수 실행", result: "검수 결과", kpiBefore: [{ label: "재고", value: "100개" }], kpiAfter: [{ label: "재고", value: "900개" }], dataSource: "BROWSER DEMO", actorName: "직원 (Demo)", createdAt: ats.a1d, status: "RESULT_CONFIRMED", resultConfirmedAt: ats.pc });
    db.baselines.push({ id: "qa-b1", kpiKey: "COST", value: 48, unit: "시간", method: "검수", source: "SELF_REPORT", lockedBy: "대표 (Demo)", lockedAt: ats.bl });
    localStorage.setItem(k, JSON.stringify(db));
    return db.actions.length;
  }, [DB, START, null, { a1c: at(W(1), "00"), a1s: at(addDays(W(1), 1)), a1d: at(W(2), "05"), a2c: at(W(2), "00"), a2s: at(W(2), "06"), a3c: at(W(4), "00"), a3x: at(addDays(W(4), 1), "02"), pc: at(addDays(W(2), 2)), bl: at(START) }]);
  check("기록 넣기", seeded >= 3);
  await go(p, "/ax/reports/pack", 900);
  check("Pilot — 기간·지금 Week 5", /Week 5/.test(await p.locator('[data-testid="pack-period"]').innerText()) && (await p.locator('[data-testid="pack-demo-warning"]').count()) === 1, await p.locator('[data-testid="pack-period"]').innerText());
  const rows = await p.locator('[data-testid="pack-weeks"] tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.innerText.trim())));
  check("주 6행 (Week 0~5) · 마지막은 진행 중", rows.length === 6 && rows[0][0].startsWith("Week 0") && /진행 중/.test(rows[5][0]), JSON.stringify(rows.map((r) => r[0])));
  // 열: 0 주차 1 기간 2 COST 3 REVENUE 4 SCALE 5 생성 6 착수 7 완료 8 Proof 기록 9 확정 10 판매 행 11 고객 행동 12 Finder 세션
  check("W1 COST 27시간 · 생성 1 · 착수 1", rows[1][2] === "27" && rows[1][5] === "1" && rows[1][6] === "1", JSON.stringify(rows[1]));
  check("W2 COST 6시간 · SCALE 1 · 완료 1 · Proof 기록 1 · 확정 1", rows[2][2] === "6" && rows[2][4] === "1" && rows[2][7] === "1" && rows[2][9] === "1" && rows[2][10] === "1", JSON.stringify(rows[2]));
  // 주간 리포트와 대조 (지난 주 5개)
  const packCols = { "새 Action (RULE 감지)": 5, "승인 · 실행 착수": 6, "완료": 7, "Proof 기록": 9, "Proof 결과 확정": 10, "Finder 완료 세션": 13 }; // 8 = 대표 외 완료 (PASS 48)
  for (let k = 0; k <= 4; k++) {
    await go(p, `/ax/reports/weekly?w=${W(k)}`, 700);
    const bad = [];
    for (const [label, col] of Object.entries(packCols)) { const v = await statAfter(p, '[data-testid="weekly-report"]', label); if (String(v) !== rows[k][col]) bad.push(`${label} 주간 ${v} · Pack ${rows[k][col]}`); }
    const wk = await p.evaluate(() => [...document.querySelectorAll('[data-testid="weekly-report"] table tbody tr')].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.innerText.trim())));
    const cur = (key) => (wk.find((r) => r[0].startsWith(key)) ?? [])[2];
    const norm = (v) => (v == null || v === "측정값 없음" ? "—" : v.replace(/시간|%| 건\/주/g, "").trim());
    for (const [key, col] of [["COST", 2], ["REVENUE", 3], ["SCALE", 4]]) if (norm(cur(key)) !== rows[k][col].replace("%", "")) bad.push(`${key} 주간 ${cur(key)} · Pack ${rows[k][col]}`);
    check(`Week ${k} — 주간 리포트(${W(k)} 주)와 숫자가 같음`, bad.length === 0, bad.join(" | "));
  }
  await go(p, "/ax/reports/pack", 900);
  const cost = await p.locator('[data-kpi="COST"]').innerText();
  check("KPI 비교 Week 2~5 · COST Baseline 48시간 → 6시간 · −42시간 개선", /Week 2~5/.test(await p.locator("main").innerText()) && /48시간/.test(cost) && /6시간/.test(cost) && /-42시간/.test(cost) && /개선/.test(cost), cost.replace(/\s+/g, " "));
  check("Baseline 없는 KPI는 REQUIRED · 변화 '-'", /REQUIRED/.test(await p.locator('[data-kpi="SCALE"]').innerText()));
  const proofs = p.locator('[data-testid="pack-proofs"] li');
  check("Proof 목록 — 넣은 Proof 1건 · 결과 확정 · 전후 KPI", (await proofs.count()) >= 1 && /결과 확정/.test(await proofs.first().innerText()) && /재고 100개 → 재고 900개/.test(await proofs.first().innerText()));
  const people = await p.locator('[data-testid="pack-people"] tbody tr').allInnerTexts();
  check("처리 참여 — 사람별(이름 그대로 · 역할 열)", people.some((r) => /대표 \(Demo\)\s+대표\s+1\s+0/.test(r)) && people.some((r) => /직원 \(Demo\)\s+직원\s+0\s+1\s+1/.test(r)) && people.some((r) => /관리자 \(Demo\)\s+관리자\s+1/.test(r)), people.join(" | "));
  const ent = await p.locator('[data-testid="pack-enterprise"]').innerText();
  check("기업가치 — 완료 1건 중 Proof까지 1건 · 반복 방문 줄", /완료 1건 중 Proof까지 이어진 것 1건/.test(ent) && /2일 이상 다른 날에 행동이 있는 방문 \d+ \/ \d+세션/.test(ent), ent.slice(0, 200));
  // CSV
  const [d1] = await Promise.all([p.waitForEvent("download"), p.locator('[data-testid="pack-csv-weeks"]').click()]);
  const wcsv = parseCsv(readFileSync(await d1.path(), "utf8"));
  check("주별 CSV — 행 수·W1 COST·파일 이름", wcsv.length === 6 && wcsv[1]["COST 대응 리드타임(시간)"] === "27" && /^miryeo_evidence_pack_weeks_\d{4}-\d{2}-\d{2}_DEMO\.csv$/.test(d1.suggestedFilename()), d1.suggestedFilename());
  const [d2] = await Promise.all([p.waitForEvent("download"), p.locator('[data-testid="pack-csv-proofs"]').click()]);
  const pcsv = parseCsv(readFileSync(await d2.path(), "utf8"));
  check("Proof CSV — 화면 목록과 같은 수 · 상태", pcsv.length === (await proofs.count()) && pcsv.some((r) => r["상태"] === "결과 확정" && r["판단"] === "검수 판단"));
  // 인쇄
  await p.emulateMedia({ media: "print" });
  check("인쇄 — 버튼 줄 숨김 · 본문 보임", !(await p.locator('[data-testid="pack-csv-weeks"]').isVisible()) && (await p.locator('[data-testid="evidence-pack"]').isVisible()));
  await p.emulateMedia({ media: "screen" });
  const v = await axe(p, '[data-testid="evidence-pack"]');
  check("axe (1440)", v.length === 0, v.join(" | "));
  check("오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── 3. 휴대폰 390 · 밝은 테마 · 직원
{
  const ctx = await newCtx(browser, 390, 844, { theme: "pure-white" });
  await ctx.addInitScript(() => { try { localStorage.setItem("miryeo-demo-role", "STAFF"); } catch { /* noop */ } });
  const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax/reports/pack", 900);
  check("390 직원 — 열림 · 가로 넘침 0 (표는 안에서 밀림)", (await p.locator('[data-testid="evidence-pack"]').count()) === 1 && (await overflowX(p)) <= 0, `${await overflowX(p)}px`);
  const hs = await p.locator('[data-testid="pack-toolbar"] a, [data-testid="pack-toolbar"] button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  check("390 버튼 높이 ≥ 40px", hs.length >= 4 && hs.every((h) => h >= 40), hs.join("·"));
  const v = await axe(p, '[data-testid="evidence-pack"]');
  check("axe (390 · pure-white)", v.length === 0, v.join(" | "));
  check("직원에게 Pilot 지정 링크 없음", (await p.locator('a[href="/ax/settings#pilot"]').count()) === 0);
  check("390 오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

await browser.close();
summary("qa/pass45");
