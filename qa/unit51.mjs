// 단위 검사 — PASS 51 (D-167): 사업화 실적 자료 숫자 근거 — 원본 행을 더하면 화면 값
//   node qa/unit51.mjs
import { check, summary } from "./lib.mjs";
import { loadLib } from "./load-ts.mjs";

const BB = await loadLib("business-basis.ts");
const BR = await loadLib("business-report.ts");
const TODAY = "2026-12-09";
const products = [
  { id: "p1", sku: "A-1", name: "원가 있는 크림", category: "크림", price: 20000, cost: 6000, status: "안정", isDemo: false, isPublished: true, mainChannelIds: [], concerns: [], purchaseLinks: [] },
  { id: "p2", sku: "B-1", name: "원가 없는 토너", category: "토너", price: 15000, cost: null, status: "안정", isDemo: false, isPublished: true, mainChannelIds: [], concerns: [], purchaseLinks: [] },
  { id: "p3", sku: "D-1", name: "시연 상품", category: "크림", price: 10000, cost: 3000, status: "안정", isDemo: true, isPublished: true, mainChannelIds: [], concerns: [], purchaseLinks: [] },
];
const channels = [{ id: "c1", name: "자사몰", type: "자사몰", active: true, avgDiscountRate: 0 }, { id: "c2", name: "도매", type: "B2B", active: true, avgDiscountRate: 0 }];
const sales = [];
let n = 0;
const add = (date, pid, units, cid = "c1", source = "csv") => sales.push({ id: `s${String(n++).padStart(4, "0")}`, productId: pid, channelId: cid, saleDate: date, units, revenue: units * (pid === "p1" ? 20000 : pid === "p2" ? 15000 : 10000), source });
for (let m = 0; m < 15; m++) {
  const d = new Date(Date.UTC(2025, 9 + m, 10)).toISOString().slice(0, 10); // 2025-10 ~ 2026-12
  if (d > TODAY) continue;
  add(d, "p1", 2 + (m % 3)); add(d.slice(0, 8) + "20", "p2", 3, "c2"); add(d, "p3", 5); add(d.slice(0, 8) + "05", "p1", 1, "c1", "seed");
}
add("2026-12-25", "p1", 9); // 기준일 뒤 (데이터 품질 오류) — 세지 않음
const snap = { org: { name: "t", pilotStartedOn: null }, products, inventory: [], production: [], channels, sales, b2b: [], exports: [], customers: [], customerEvents: [], actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], importBatches: [], loadedAt: "" };
const sumCol = (rows, k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);

for (const live of [true, false]) {
  for (const period of ["last12", "thisYear", "lastYear"]) {
    const r = BR.buildBusinessReport(snap, TODAY, live, period);
    const [total, recent, margin] = BB.buildBusinessBasis(snap, TODAY, live, period);
    const tag = `${live ? "Live" : "Demo"} ${period}`;
    check(`${tag} — 기간 매출: 근거 값 = 자료 값 = 원본 행 합 · 행은 기간 안 · 기준일 뒤 없음`, total.value === r.sales.total && sumCol(total.rows, "매출") === r.sales.total && total.rows.every((x) => x["판매일"] >= r.from && x["판매일"] <= r.to && x["판매일"] <= TODAY), `${total.value} ${r.sales.total} ${sumCol(total.rows, "매출")}`);
    check(`${tag} — 최근 완료 3개월: 값 = 원본 행 합 · 진행 중인 달(12월) 없음`, recent.value === r.sales.recent3 && sumCol(recent.rows, "매출") === r.sales.recent3 && !recent.rows.some((x) => x["판매일"].startsWith("2026-12")), `${recent.value} ${sumCol(recent.rows, "매출")}`);
    const g = sumCol(margin.rows, "매출총이익"), rv = sumCol(margin.rows, "매출");
    check(`${tag} — 이익률: 원본 행 매출총이익 합 ÷ 매출 합 = 자료 값 · 원가 입력 상품만`, r.sales.grossMargin == null ? margin.rows.length === 0 : Math.abs(g / rv - r.sales.grossMargin) < 1e-12 && margin.rows.every((x) => x["상품"] !== "원가 없는 토너"), `${g}/${rv} vs ${r.sales.grossMargin}`);
    check(`${tag} — 구성 합 = 값 (채널 종류 · 3개월 · 원가 입력/미입력)`, Math.abs(total.parts.reduce((a, p) => a + (p.share ?? 0), 0) - (r.sales.total ? 1 : 0)) < 1e-9 && Math.abs(margin.parts.reduce((a, p) => a + (p.share ?? 0), 0) - (r.sales.total ? 1 : 0)) < 1e-9);
  }
}
{
  const [tLive] = BB.buildBusinessBasis(snap, TODAY, true, "last12");
  const [tDemo] = BB.buildBusinessBasis(snap, TODAY, false, "last12");
  check("Live — 시연 상품·시연 판매 행 없음 · '뺐습니다' 안내", !tLive.rows.some((x) => x["상품"] === "시연 상품" || x["입력"] === "시연 자료") && tLive.definition.some((d) => /뺐습니다/.test(d)));
  check("Demo — 그대로 · '실제 실적이 아닙니다'", tDemo.rows.some((x) => x["상품"] === "시연 상품") && tDemo.definition.some((d) => /실제 실적이 아닙니다/.test(d)));
  check("이름·기간 — 화면 라벨 그대로 · 기준일 뒤 안내", tLive.title === "기간 매출 (최근 12개월)" && /2026\.12\.09$/.test(tLive.period) && tLive.notes.some((x) => /기준일 뒤/.test(x)));
  const [, rc] = BB.buildBusinessBasis(snap, TODAY, true, "last12");
  check("최근 3개월 — '직전 3개월(…) → %' 비교 글 · 3개월 구성", rc.notes.some((x) => /^직전 3개월\(2026\.06·2026\.07·2026\.08\)/.test(x)) && rc.parts.map((p) => p.label).join() === "2026.09,2026.10,2026.11", rc.notes[0]);
  const [, ry] = BB.buildBusinessBasis(snap, TODAY, true, "thisYear");
  check("올해(11개월 완료) — 비교함 · 작년은 12개월 완료라 진행 중인 달 없음", ry.notes.some((x) => /^직전 3개월/.test(x)) && BB.buildBusinessBasis(snap, TODAY, true, "lastYear")[0].notes.every((x) => !/진행 중인 달/.test(x)));
}
{
  // 판매가 4개월뿐 — 직전 3개월 비교 안 함 · 원가 입력 상품 없음 → 이익률 '—'
  const few = { ...snap, products: [products[1]], sales: sales.filter((x) => x.productId === "p2" && x.saleDate >= "2026-08-01") };
  const [t, rc, mg] = BB.buildBusinessBasis(few, TODAY, true, "last12");
  check("판매가 몇 달뿐인 자료 — 합은 맞음", t.value === sumCol(t.rows, "매출") && t.value > 0);
  check("원가 입력 상품 없음 — 이익률 '—' · 행 0", mg.valueText === "—" && mg.rows.length === 0);
  check("근거 글 — null·NaN·undefined 없음", ![t, rc, mg].some((b) => /NaN|undefined|null/.test(JSON.stringify([b.title, b.valueText, b.period, b.definition, b.notes, b.parts]))));
}

summary("unit51 (사업화 실적 자료 숫자 근거)");
