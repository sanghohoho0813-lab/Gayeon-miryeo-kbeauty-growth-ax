// PASS 52 검수 (D-168) — 현장확인 예상 질문 '대표 혼자 처리?'·'12주 어디까지?' = Evidence Pack 계산 · 처리 참여 CSV = §5 표
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass52.mjs
import { readFileSync } from "fs";
import { chromium, check, summary, newCtx, watch, go, overflowX } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = (s) => addDays(s, -((new Date(`${s}T00:00:00Z`).getUTCDay() + 6) % 7));
const START = addDays(monday(TODAY), -63); // Week 9
const W = (k, d = 1) => `${addDays(START, 7 * k + d)}T03:00:00.000Z`;
function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false; const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) { const ch = src[i]; if (q) { if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; } else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); cell = ""; rows.push(row); row = []; } else cell += ch; }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const [h, ...b] = rows.filter((r) => r.some((c) => c !== "")); return b.map((r) => Object.fromEntries(h.map((x, i) => [x, r[i] ?? ""])));
}
const DONE = [[1, "대표 (Demo)", "OWNER"], [2, "대표 (Demo)", "OWNER"], [3, "대표 (Demo)", "OWNER"], [4, "직원 (Demo)", "STAFF"], [6, "직원 (Demo)", "STAFF"], [7, "관리자 (Demo)", "ADMIN"], [8, "대표 (Demo)", "OWNER"], [9, "직원 (Demo)", "STAFF"], [8, "퇴사자"]];
const seed = (p) => p.evaluate(([k, start, rows]) => {
  const db = JSON.parse(localStorage.getItem(k));
  db.org.pilotStartedOn = start; db.org.axOwnerName = "검수 담당";
  rows.forEach(([at, name, role], i) => db.actionEvents.push({ id: `qa52-${i}`, growthActionId: `qa52-a-${i}`, fromStatus: "IN_PROGRESS", toStatus: "DONE", note: null, actorName: name, ...(role ? { actorRole: role } : {}), createdAt: at }));
  localStorage.setItem(k, JSON.stringify(db));
}, [DB, START, DONE.map(([w, name, role]) => [W(w, w === 9 ? 0 : 1), name, role])]);
const qaText = async (p, q) => p.evaluate((qq) => { const li = [...document.querySelectorAll('[data-testid="inspection-qa"] li')].find((x) => x.innerText.includes(qq)); return li ? li.innerText.replace(/\s+/g, " ") : null; }, q);

// ───────── 1. 시연 자료 그대로 (Pilot 미지정 · 완료 없음)
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax/business?tab=inspection", 900);
  const a1 = await qaText(p, "대표 혼자 처리하는 것 아닙니까?"), a2 = await qaText(p, "12주 실증은 어디까지 진행됐습니까?");
  check("Pilot 미지정 — '대표 혼자?' 아직 없음 안내 · '12주?' 시작일 미지정", /역할을 아는 완료 Action이 없습니다/.test(a1 ?? "") && /시작일\(Week 0\)을 아직 지정하지 않았습니다/.test(a2 ?? ""), `${a1} | ${a2}`);
  check("오류 없음", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── 2. Week 9 기록 — 질문의 답 = Evidence Pack
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 700);
  await seed(p);
  await go(p, "/ax/business?tab=inspection", 900);
  const a1 = await qaText(p, "대표 혼자 처리하는 것 아닙니까?"), a2 = await qaText(p, "12주 실증은 어디까지 진행됐습니까?");
  check(`${w} '대표 혼자?' — 'Pilot 기간 완료한 Action 8건 중 관리자·직원 4건(50%)' · 처음/최근 4주`, /Pilot 기간 완료한 Action 8건 중 관리자·직원이 처리한 것이 4건\(50%\)입니다/.test(a1 ?? "") && /Week 1~4 25% → Week 6~9 75%/.test(a1 ?? ""), a1);
  check(`${w} '12주?' — 'Week 9 — Week 0 … · Week 9~12 진행 중'`, /지금 Week 9 — Week 0 \S+( \S+)? · Week 1~4 \S+( \S+)? · Week 5~8 \S+( \S+)? · Week 9~12 진행 중/.test(a2 ?? ""), a2);
  if (w === 390) check("390 가로 넘침 0 (현장확인 대비)", (await overflowX(p)) <= 0, `${await overflowX(p)}px`);
  // Evidence Pack — 처리 참여 CSV = §5 표
  await go(p, "/ax/reports/pack", 900);
  const deleg = (await p.locator('[data-testid="pack-delegation"]').innerText()).replace(/\s+/g, " ");
  check(`${w} 질문의 답 = Evidence Pack '대표 외 처리'`, /완료 8건 중 관리자·직원 4건 \(50%\)/.test(deleg), deleg);
  if (w === 1440) {
    const [d] = await Promise.all([p.waitForEvent("download"), p.locator('[data-testid="pack-csv-people"]').click()]);
    const rows = parseCsv(readFileSync(await d.path(), "utf8"));
    const table = await p.locator('[data-testid="pack-people"] tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.innerText.trim())));
    const same = rows.length === table.length && rows.every((r, i) => r["이름"] === table[i][0] && r["역할"] === table[i][1].replace(" *", "") && String(r["완료"]) === table[i][3]);
    check("처리 참여 CSV — 행·이름·역할·완료 = §5 표 · 완료 합 9 · 파일 이름", same && rows.reduce((a, r) => a + Number(r["완료"]), 0) === 9 && /^miryeo_evidence_pack_people_\d{4}-\d{2}-\d{2}_DEMO\.csv$/.test(d.suggestedFilename()), `${d.suggestedFilename()} · ${JSON.stringify(rows.slice(0, 2))}`);
    check("CSV 역할 출처 — 처리 당시 기록 · 퇴사자는 확인 불가", rows.find((r) => r["이름"] === "직원 (Demo)")?.["역할 출처(가장 최근 기록)"] === "처리 당시 기록" && rows.find((r) => r["이름"] === "퇴사자")?.["역할"] === "확인 불가");
  } else {
    check("390 Pack 가로 넘침 0 (버튼 4개)", (await overflowX(p)) <= 0, `${await overflowX(p)}px`);
  }
  check(`${w} 오류 없음`, errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

await browser.close();
summary("qa/pass52");
