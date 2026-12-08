// PASS 48 검수 (D-164) — Evidence Pack 처리 참여 역할 · 대표 외 완료 비율 (EVIDENCE_PLAN §4 '대표 개인의존도 감소')
//   1) 기록을 넣어 계산·표기 대조  2) 실제로 Action을 처리하면 처리 당시 역할이 기록에 남는지(대표 승인 → 직원 완료)
//   AXE_PATH=…/axe-core/axe.min.js node qa/pass48.mjs
import { readFileSync } from "fs";
import { chromium, check, summary, newCtx, watch, go, overflowX, axe } from "./lib.mjs";

const DB = "miryeo-demo-db-v2";
const browser = await chromium.launch();
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = (s) => addDays(s, -((new Date(`${s}T00:00:00Z`).getUTCDay() + 6) % 7));
const START = addDays(monday(TODAY), -63); // 9주 전 월요일 → 지금 Week 9 → 처음 4주(Week 1~4) vs 최근 4주(Week 6~9)
const W = (k, d = 1) => `${addDays(START, 7 * k + d)}T03:00:00.000Z`; // 한국 12시
function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false; const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) { const ch = src[i]; if (q) { if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; } else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); cell = ""; rows.push(row); row = []; } else cell += ch; }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const [h, ...b] = rows.filter((r) => r.some((c) => c !== "")); return b.map((r) => Object.fromEntries(h.map((x, i) => [x, r[i] ?? ""])));
}
// [주, 이름, 기록된 역할(없으면 undefined = 예전 기록)]
const DONE = [
  [1, "대표 (Demo)"], [2, "대표 (Demo)"], [3, "대표 (Demo)"], [4, "직원 (Demo)", "STAFF"],
  [6, "직원 (Demo)", "STAFF"], [7, "관리자 (Demo)", "ADMIN"], [8, "대표 (Demo)", "OWNER"], [9, "직원 (Demo)", "STAFF", 0],
  [8, "퇴사자", undefined],
];
const seed = (p) => p.evaluate(([k, start, rows]) => {
  const db = JSON.parse(localStorage.getItem(k));
  db.org.pilotStartedOn = start; db.org.axOwnerName = "검수 담당";
  rows.forEach(([at, name, role], i) => db.actionEvents.push({ id: `qa48-${i}`, growthActionId: `qa48-act-${i}`, fromStatus: "IN_PROGRESS", toStatus: "DONE", note: null, actorName: name, ...(role ? { actorRole: role } : {}), createdAt: at }));
  localStorage.setItem(k, JSON.stringify(db));
}, [DB, START, DONE.map(([w, name, role, d]) => [W(w, d ?? 1), name, role])]);

// ───────── 1. 넣은 기록 → 대표 외 비율·처음/최근 4주·사람별 역할·주별 열·CSV
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newCtx(browser, w, h); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 700);
  await seed(p);
  await go(p, "/ax/reports/pack", 900);
  check(`${w} Pilot Week 9`, /Week 9/.test(await p.locator('[data-testid="pack-period"]').innerText()), await p.locator('[data-testid="pack-period"]').innerText());
  const deleg = (await p.locator('[data-testid="pack-delegation"]').innerText()).replace(/\s+/g, " ");
  check(`${w} 대표 외 처리 — 완료 8건 중 4건 50% · 대표 4 · 관리자 1 · 직원 3 · 확인 불가 1`, /완료 8건 중 관리자·직원 4건 \(50%\) · 대표 4 · 관리자 1 · 직원 3 · 역할 확인 불가 1/.test(deleg), deleg);
  check(`${w} 처음 4주 25% → 최근 4주 75%`, /Week 1~4 25% \(완료 4건\) → Week 6~9 75% \(완료 4건\)/.test(deleg), deleg);
  if (w === 1440) {
    const people = await p.locator('[data-testid="pack-people"] tbody tr').evaluateAll((trs) => trs.map((tr) => { const td = tr.querySelectorAll("td"); return [td[0].innerText.trim(), td[1].innerText.trim(), td[1].getAttribute("data-role-source")]; }));
    const role = (name) => people.find((r) => r[0] === name);
    check("사람별 역할 — 대표·관리자·직원 · 목록에 없는 이름은 '확인 불가'", role("대표 (Demo)")?.[1] === "대표" && role("관리자 (Demo)")?.[1] === "관리자" && role("직원 (Demo)")?.[1] === "직원" && role("퇴사자")?.[1] === "확인 불가", JSON.stringify(people));
    check("역할 출처 — 가장 최근 기록 (대표: Week 8 기록 · 직원: 기록)", role("대표 (Demo)")[2] === "recorded" && role("직원 (Demo)")[2] === "recorded" && role("퇴사자")[2] === "unknown");
    const note = (await p.locator('[data-testid="pack-role-note"]').innerText()).replace(/\s+/g, " ");
    check("역할 안내 — 처리 당시 기록 5 · Demo 역할 이름 3 · 확인 불가 1 · 이름으로 짐작 안 함", /이름으로 짐작하지 않습니다/.test(note) && /처리 당시 기록 5건/.test(note) && /Demo 역할 이름 3건/.test(note) && /확인 불가 1건/.test(note) && !/구성원 목록 기준/.test(note), note);
    // 주별 표 — '대표 외 완료' 열
    const head = await p.locator('[data-testid="pack-weeks"] thead th').allInnerTexts();
    const col = head.indexOf("대표 외 완료");
    const rows = await p.locator('[data-testid="pack-weeks"] tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.innerText.trim())));
    check("주별 — '대표 외 완료' 열: Week 1 0 · Week 4 1 · Week 8 0 (모름 1) · Week 9 1 · 완료 없는 주 '—'", col > 0 && rows[1][col] === "0" && rows[4][col] === "1" && rows[8][col] === "0 (모름 1)" && rows[9][col] === "1" && rows[5][col] === "—", JSON.stringify(rows.map((r) => r[col])));
    const [d] = await Promise.all([p.waitForEvent("download"), p.locator('[data-testid="pack-csv-weeks"]').click()]);
    const csv = parseCsv(readFileSync(await d.path(), "utf8"));
    const sum = (k) => csv.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    check("주별 CSV — 완료(대표) 4 · 완료(대표 외) 4 · 완료(역할 모름) 1 (화면과 같음)", sum("완료(대표)") === 4 && sum("완료(대표 외)") === 4 && sum("완료(역할 모름)") === 1, `${sum("완료(대표)")} ${sum("완료(대표 외)")} ${sum("완료(역할 모름)")}`);
    const story = await p.locator('[data-testid="pack-story"]').innerText();
    check("설명 순서 — 실사용에 '(대표 외 50%)'", /대표 외 50%/.test(story));
    check("데이터 한계 — 역할을 확인할 수 없는 처리 기록 1건", /역할을 확인할 수 없는 처리 기록 1건/.test(await p.locator("main").innerText()));
    const a = await axe(p, '[data-testid="evidence-pack"]');
    check("axe (Evidence Pack)", a.length === 0, a.join(" | "));
  } else {
    check("390 가로 넘침 0", (await overflowX(p)) <= 0, `${await overflowX(p)}px`);
  }
  check(`${w} 오류 없음`, errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

// ───────── 2. 실제 처리 — 대표가 승인, 직원이 완료 → 기록에 처리 당시 역할
{
  const ctx = await newCtx(browser, 1440, 900); const p = await ctx.newPage(); const errs = watch(p);
  await go(p, "/ax", 700);
  const id = await p.evaluate((k) => { const db = JSON.parse(localStorage.getItem(k)); return db.actions.find((a) => a.status === "NEW")?.id ?? null; }, DB);
  check("처리할 NEW Action 있음", !!id);
  await go(p, `/ax/growth?a=${id}`, 900);
  await p.getByRole("button", { name: /근거 확인 — 검토 완료/ }).click(); await p.waitForTimeout(500);
  await p.locator("#assignee").fill("검수 직원");
  await p.getByRole("button", { name: /승인하고 실행 시작/ }).click(); await p.waitForTimeout(700);
  // 직원으로 바꿔 완료
  await p.evaluate(() => localStorage.setItem("miryeo-demo-role", "STAFF"));
  await go(p, `/ax/growth?a=${id}`, 900);
  await p.locator("#result").fill("검수 결과 — 직원 완료");
  await p.getByRole("button", { name: /결과 기록하고 완료/ }).click(); await p.waitForTimeout(800);
  const rec = await p.evaluate(([k, aid]) => { const db = JSON.parse(localStorage.getItem(k)); return { ev: db.actionEvents.filter((e) => e.growthActionId === aid).map((e) => [e.toStatus, e.actorName, e.actorRole ?? null]), proof: db.proofEvents.filter((x) => x.growthActionId === aid).map((x) => [x.actorName, x.actorRole ?? null]) }; }, [DB, id]);
  const ev = (to) => rec.ev.find((e) => e[0] === to);
  check("검토·승인은 대표(OWNER) · 완료는 직원(STAFF)으로 기록", ev("REVIEWED")?.[2] === "OWNER" && ev("IN_PROGRESS")?.[2] === "OWNER" && ev("DONE")?.[1] === "직원 (Demo)" && ev("DONE")?.[2] === "STAFF", JSON.stringify(rec.ev));
  check("완료로 생긴 Proof — 기록 당시 역할 STAFF", rec.proof.length === 1 && rec.proof[0][1] === "STAFF", JSON.stringify(rec.proof));
  // 대표로 돌아와 Pack — Pilot 미지정이면 최근 13주: 완료 1건, 직원
  await p.evaluate(() => localStorage.setItem("miryeo-demo-role", "OWNER"));
  await go(p, "/ax/reports/pack", 900);
  const deleg = (await p.locator('[data-testid="pack-delegation"]').innerText()).replace(/\s+/g, " ");
  check("Pack — 방금 완료한 것이 대표 외 처리로 셈", /관리자·직원 \d+건/.test(deleg) && /직원 [1-9]/.test(deleg), deleg);
  const people = await p.locator('[data-testid="pack-people"] tbody tr').allInnerTexts();
  check("사람별 — 직원 (Demo) 역할 '직원'(처리 당시 기록)", people.some((r) => /^직원 \(Demo\)\s+직원\s/.test(r)), people.join(" | "));
  check("오류 없음 (처리 흐름)", errs.length === 0, errs.join(" | ").slice(0, 200));
  await ctx.close();
}

await browser.close();
summary("qa/pass48");
