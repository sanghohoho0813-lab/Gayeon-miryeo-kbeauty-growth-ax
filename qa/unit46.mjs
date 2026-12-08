// 단위 검사 — PASS 46 (D-161): 착수 마감 D-0 '오늘 마감' · 월 단위 채널 유예 기준 · 월별 실적 숫자 근거
//   node qa/unit46.mjs   (저장소 루트에서, 브라우저 불필요)
import { check, summary } from "./lib.mjs";
import { loadLib } from "./load-ts.mjs";

const SC = await loadLib("scenario.ts");
const CC = await loadLib("channel-cycle.ts");
const { buildModel } = await loadLib("model.ts");
const N = await loadLib("notifications.ts");
const B = await loadLib("metric-basis.ts");
const M = await loadLib("monthly.ts");
const D = await loadLib("date.ts");
const TODAY = D.todayISO();
const day = (n) => D.addDaysISO(TODAY, -n);
let seq = 0;

// ── 표기
check("표기 — 어제 이전 '마감 지남' · 오늘 '오늘 마감' · D-n · 없음 '-'", SC.deadlineLabel(-3) === "마감 지남" && SC.deadlineLabel(-1) === "마감 지남" && SC.deadlineLabel(0) === "오늘 마감" && SC.deadlineLabel(5) === "D-5" && SC.deadlineLabel(null) === "-");

// ── 착수 마감이 오늘인 상품 — 하루 10개 8주, 생산 30일, 가용 재고 440 = 10 × (30 + 14) → 마감 D-0
{
  const product = { id: "p", sku: "P", name: "오늘상품", category: "크림", price: 10000, cost: 3000, status: "안정", isDemo: false, isPublished: true, mainChannelIds: [], concerns: [], purchaseLinks: [], leadTimeDays: 30, moq: null };
  const sales = []; for (let i = 0; i < 56; i++) sales.push({ id: `s${seq++}`, productId: "p", channelId: "c", saleDate: day(i), units: 10, revenue: 100000, source: "csv" });
  const snap = { org: { name: "t", pilotStartedOn: null }, products: [product], inventory: [{ productId: "p", currentStock: 440, safetyStock: 0, incomingStock: 0 }], production: [], channels: [{ id: "c", name: "채널", type: "자사몰", active: true, avgDiscountRate: 0 }], sales, b2b: [], exports: [], customers: [], customerEvents: [], actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], importBatches: [], loadedAt: "" };
  const m = buildModel(snap);
  const mm = m.metrics.get("p");
  check("D-0 상품 — 착수 마감일 = 오늘 · 추천 생산량 있음", mm.daysToDeadline === 0 && mm.orderDeadline === TODAY && mm.recommendedOrder > 0, `${mm.daysToDeadline} ${mm.orderDeadline} ${mm.recommendedOrder}`);
  const lead = m.candidates.find((c) => c.ruleKey === "lead:p");
  check("Action — 제목 '(오늘 마감)' · '오늘 생산을 시작해야' · 우선", lead && /\(오늘 마감\)/.test(lead.title) && /오늘 생산을 시작해야/.test(lead.judgement) && !/지났습니다/.test(lead.judgement) && lead.priority === "우선", lead?.title);
  const notes = N.buildNotifications(m, "OWNER", { allowPractice: false });
  const n = notes.find((x) => x.id === "lead");
  check("알림 — '오늘 마감 1개' · 빨강 · 7일 이내 목록으로(마감 지남 칩 아님)", n && /오늘 마감 1개/.test(n.title) && !/마감 지남/.test(n.title) && n.tone === "danger" && n.href.endsWith("due=soon") && /오늘상품 오늘 마감/.test(n.detail), JSON.stringify(n));
  // 하루 전으로 (가용 430) → 마감 지남
  const m2 = buildModel({ ...snap, inventory: [{ productId: "p", currentStock: 430, safetyStock: 0, incomingStock: 0 }] });
  const n2 = N.buildNotifications(m2, "OWNER", { allowPractice: false }).find((x) => x.id === "lead");
  check("가용 재고 10개 적으면 D−1 → '마감 지남' · 마감 지남 칩으로", m2.metrics.get("p").daysToDeadline === -1 && /마감 지남/.test(n2.title) && n2.href.endsWith("due=passed") && /\(마감 지남\)/.test(m2.candidates.find((c) => c.ruleKey === "lead:p").title));
  const base = SC.planView(product, mm, m.planning, TODAY);
  const sentences = SC.compareSentences(base, base, SC.baseScenario(product), product);
  check("조건 바꿔 보기 — 마감 '오늘 마감' · '오늘 생산을 시작해야'", base.daysToDeadline === 0 && sentences.some((x) => /오늘 생산을 시작해야/.test(x)) && sentences.some((x) => /오늘 마감/.test(x)), sentences.join(" | "));
}

// ── 월 단위 채널 유예 — 마지막으로 입력한 달이 끝난 날부터 45일
{
  const ch = [{ id: "m", name: "도매", type: "B2B", active: true, avgDiscountRate: 0, inputCycle: "monthly" }, { id: "w", name: "주간", type: "B2B", active: true, avgDiscountRate: 0, inputCycle: "weekly" }];
  const sale = (c, d) => ({ id: `x${seq++}`, productId: "p", channelId: c, saleDate: d, units: 1, revenue: 1, source: "csv" });
  const sales = [sale("m", "2026-10-15"), sale("w", "2026-11-10")];
  const at = (org) => CC.resolveChannelAsOf(ch, sales, org, org);
  const a = at("2026-11-30").get("m");
  check("10월 15일 주문 하나 · 11월 30일 — 입력 확인 아님 · 10월 말일까지 (예전: 46일 → 입력 확인)", !a.stale && a.asOf === "2026-10-31" && a.lagDays === 30, JSON.stringify(a));
  const b = at("2026-12-15").get("m");
  check("12월 15일(10월 말일 + 45일) — 아직 정상", !b.stale && b.asOf === "2026-10-31");
  const c = at("2026-12-16").get("m");
  check("12월 16일(46일) — 입력 확인 · 조직 기준일로", c.stale && c.asOf === "2026-12-16");
  const d = CC.resolveChannelAsOf(ch, [sale("m", "2026-11-20")], "2026-11-28", "2026-11-28").get("m");
  check("이번 달 일부를 올림 — 마지막 판매일까지", !d.stale && d.asOf === "2026-11-20");
  const w = at("2026-11-24").get("w"), w2 = at("2026-11-23").get("w");
  check("주 1회 채널은 그대로 — 마지막 판매일부터 13일", w.stale && !w2.stale && w2.asOf === "2026-11-10");
  check("안내 글 — '그달이 끝나고 45일'", /그달이 끝나고 45일/.test(CC.INPUT_CYCLES.monthly.help));
}

// ── 월별 실적 숫자 근거 — 고른 달
{
  const product = { id: "p", sku: "P", name: "상품", category: "크림", price: 10000, cost: 4000, status: "안정", isDemo: false, isPublished: true, mainChannelIds: [], concerns: [], purchaseLinks: [], leadTimeDays: null, moq: null };
  const sales = []; for (let i = 0; i < 70; i++) sales.push({ id: `s${seq++}`, productId: "p", channelId: i % 3 ? "a" : "b", saleDate: day(i), units: 1 + (i % 4), revenue: (1 + (i % 4)) * 10000, source: "csv" });
  const snap = { org: { name: "t", pilotStartedOn: null }, products: [product], inventory: [], production: [], channels: [{ id: "a", name: "A", type: "자사몰", active: true, avgDiscountRate: 0 }, { id: "b", name: "B", type: "자사몰", active: true, avgDiscountRate: 0 }], sales, b2b: [], exports: [], customers: [], customerEvents: [], actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], importBatches: [], loadedAt: "" };
  const m = buildModel(snap);
  const rows = M.monthlySummary(sales, [product], snap.channels, TODAY, 12);
  const prevMonth = rows[rows.length - 2];
  const rev = B.buildMetricBasis(m, "monthRevenue", prevMonth.month), gp = B.buildMetricBasis(m, "grossProfit", prevMonth.month);
  const ym = `${prevMonth.month.slice(0, 4)}.${prevMonth.month.slice(5, 7)}`;
  check("지난달 — 근거 값 = 월별 실적의 그달 매출·매출총이익", rev.value === prevMonth.revenue && gp.value === prevMonth.grossProfit && rev.value > 0);
  check("지난달 — 원본 행 합 = 값 · 행은 그달만", B.basisRowTotal(rev) === rev.value && B.basisRowTotal(gp) === gp.value && rev.rows.every((r) => r["판매일"].slice(0, 7) === prevMonth.month));
  check("지난달 — 이름·기간(그달 1일~말일)·그 전달 전체와 비교", rev.title === `${ym} 매출` && gp.title === `매출총이익 (${ym})` && rev.period.startsWith(`${ym}.01 ~ ${ym}.`) && rev.notes.some((x) => /그 전달\(/.test(x)));
  const cur = B.buildMetricBasis(m, "monthRevenue", TODAY.slice(0, 7)), none = B.buildMetricBasis(m, "monthRevenue");
  check("이번 달을 고르면 대시보드 근거와 같음 · 미래 달은 이번 달로", cur.value === none.value && cur.title === "이번 달 매출" && B.buildMetricBasis(m, "monthRevenue", "2999-01").title === "이번 달 매출");
}

// ── 기록 시각의 날짜 = 한국 날짜 (D-162) — 한국 0시~9시에 저장한 기록이 '어제'가 되지 않음
{
  check("kstDay — 날짜는 그대로 · 시각은 한국 날짜", D.kstDay("2026-12-09") === "2026-12-09" && D.kstDay("2026-12-08T15:30:00.000Z") === "2026-12-09" && D.kstDay("2026-12-08T14:59:59.999Z") === "2026-12-08" && D.kstDay("2026-12-09T08:00:00+09:00") === "2026-12-09");
  check("daysBetween — 한국 0시 30분에 저장(UTC 전날 15:30) = 오늘 0일", D.daysBetween("2026-12-08T15:30:00.000Z", "2026-12-09") === 0 && D.daysBetween("2026-12-08T14:00:00.000Z", "2026-12-09") === 1);
  check("formatDateKR — 기록 시각을 한국 날짜로", D.formatDateKR("2026-12-08T15:30:00.000Z") === "2026.12.09" && D.formatDateKR("2026-12-08") === "2026.12.08" && D.formatDateKR(null) === "-");
  check("addDaysISO — 기록 시각도 한국 날짜에서 더함", D.addDaysISO("2026-12-31T16:00:00.000Z", 1) === "2027-01-02" && D.addDaysISO("2026-12-31", 1) === "2027-01-01");
  check("읽을 수 없는 시각은 앞 10글자 그대로", D.kstDay("2026-12-08Tnope") === "2026-12-08");
}

summary("unit46 (착수 마감 오늘 · 월 단위 채널 유예 · 월별 숫자 근거)");
