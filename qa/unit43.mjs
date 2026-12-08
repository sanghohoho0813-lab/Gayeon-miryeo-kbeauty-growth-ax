// 단위 검사 — 핵심 계산 (PASS 43 숫자 대조, D-154 ~ D-158). 손으로 계산한 기댓값과 맞춘다.
//   node qa/unit43.mjs   (저장소 루트에서, 브라우저 불필요)
import { check, summary } from "./lib.mjs";
import { loadLib } from "./load-ts.mjs";

const A = await loadLib("analytics.ts");
const D = await loadLib("date.ts");
const TODAY = "2026-12-08";
const PLAN = { safetyDays: 14, coverDays: 42, roundTo: 50 };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;
let seq = 0;
/** daysAgo(0 = 오늘)마다 units개씩, from일 전부터 to일 전까지 */
const daily = (productId, channelId, fromAgo, toAgo, units, price = 1000) =>
  Array.from({ length: fromAgo - toAgo + 1 }, (_, i) => ({ id: `s${seq++}`, productId, channelId, saleDate: D.addDaysISO(TODAY, -(fromAgo - i)), units, revenue: units * price, source: "csv" }));
const P = (over = {}) => ({ id: "p1", name: "상품", price: 1000, cost: 300, leadTimeDays: null, moq: null, ...over });
const INV = (over = {}) => ({ productId: "p1", currentStock: 1000, safetyStock: 0, incomingStock: 0, ...over });
const metrics = (sales, inv = INV(), product = P(), plan = PLAN) => A.computeProductMetrics(product, inv, sales, TODAY, TODAY, plan);

// ── 성장률·신규·판매속도 (D-154)
{
  // 8주 꽉 찬 기록: 이전 4주 하루 10개(280), 최근 4주 하루 15개(420) → +50%
  const m = metrics([...daily("p1", "c1", 55, 28, 10), ...daily("p1", "c1", 27, 0, 15)]);
  check("8주 기록 — 최근 420 · 이전 280 · +50%", m.recent4wUnits === 420 && m.prev4wUnits === 280 && near(m.growthRate, 0.5) && !m.newSales && m.historyDays === 56);
  check("판매속도 = 420 ÷ 28 = 15", near(m.dailyVelocity, 15));
  check("예측 일판매 = 15 × (1 + 0.5 × 0.5) = 18.75", near(m.forecastDaily, 18.75));
  check("성장률 글 '+50%' · 상태 '성장'", A.growthText(m) === "+50%" && A.saleStatusOf(m) === "성장");
}
{
  // 이전 4주 판매 0 → 예전에는 +100%
  const m = metrics(daily("p1", "c1", 27, 0, 10));
  check("이전 4주 판매 없음 → 성장률 0 · 신규 (+100%를 만들지 않음)", m.growthRate === 0 && m.newSales && A.growthText(m) === "신규" && A.saleStatusOf(m) === "신규");
  check("추세 보정 없음 — 예측 일판매 = 판매속도", near(m.forecastDaily, m.dailyVelocity));
}
{
  // 판매 기록 35일(5주) 하루 10개 — 예전에는 이전 4주가 1주만 차서 +300%
  const m = metrics(daily("p1", "c1", 34, 0, 10));
  check("기록 5주 — 이전 4주 70 · 최근 280 이지만 성장률을 내지 않음", m.prev4wUnits === 70 && m.recent4wUnits === 280 && m.growthRate === 0 && m.newSales && m.historyDays === 35);
  check("기록 5주 — 판매속도는 28일 기준 10", near(m.dailyVelocity, 10));
}
{
  // 판매 7일째 하루 10개, 재고 150 — 예전에는 70 ÷ 28 = 2.5개/일 · 60일분 · '안정'
  const m = metrics(daily("p1", "c1", 6, 0, 10), INV({ currentStock: 150 }));
  check("판매 7일째 — 속도 10개/일 (70 ÷ 7) · 재고 15일분 · 부족주의", near(m.dailyVelocity, 10) && near(m.daysOfStock, 15) && m.stockStatus === "부족주의", `${m.dailyVelocity} ${m.daysOfStock} ${m.stockStatus}`);
  const one = metrics(daily("p1", "c1", 0, 0, 70), INV({ currentStock: 150 }));
  check("하루치 자료뿐이면 최소 7일로 나눔 (70 ÷ 7 = 10)", near(one.dailyVelocity, 10) && A.velocityDays(1) === 7 && A.velocityDays(20) === 20 && A.velocityDays(28) === 28 && A.velocityDays(0) === 28);
}

// ── 재고 상태 (D-154)
{
  const none = metrics([], INV({ currentStock: 500 }));
  check("재고 있고 판매 없음 → '판매 없음' (과잉 아님)", none.stockStatus === "판매 없음" && A.saleStatusOf(none) === "판매 없음" && A.growthText(none) === "-");
  const text = A.productInsight(none).summary + A.productInsight(none).evidence.join(" ");
  check("문장에 'null'·'약 -분' 없음", !/null|약 -분|undefined|NaN|Infinity/.test(text), text);
  const out = metrics(daily("p1", "c1", 55, 28, 10), INV({ currentStock: 0 }));
  check("재고 0 + 이전 4주에는 팔림 → 품절위험 (안정 아님)", out.stockStatus === "품절위험", out.stockStatus);
  const never = metrics([], INV({ currentStock: 0 }));
  check("한 번도 안 팔린 상품의 재고 0 → 판매 없음", never.stockStatus === "판매 없음");
  const base = [...daily("p1", "c1", 55, 28, 10), ...daily("p1", "c1", 27, 0, 10)]; // 하루 10개
  check("10일분 이하 → 품절위험", metrics(base, INV({ currentStock: 100 })).stockStatus === "품절위험");
  check("21일분 이하 → 부족주의", metrics(base, INV({ currentStock: 210 })).stockStatus === "부족주의");
  check("30일분 · 안전재고 아래 → 부족주의", metrics(base, INV({ currentStock: 300, safetyStock: 500 })).stockStatus === "부족주의");
  check("30일분 · 안전재고 위 → 안정", metrics(base, INV({ currentStock: 300, safetyStock: 100 })).stockStatus === "안정");
  check("130일분 · 안전재고 3배 초과 → 과잉", metrics(base, INV({ currentStock: 1300, safetyStock: 100 })).stockStatus === "과잉");
  check("재고 기록 없음 → 데이터 없음", A.computeProductMetrics(P(), undefined, base, TODAY, TODAY, PLAN).stockStatus === "데이터 없음");
  const zone = (m) => A.matrixZone(m);
  check("분석 구간 — 품절위험·부족주의는 모두 '재고 부족', 판매 없음은 '느린 판매'", zone(metrics(base, INV({ currentStock: 100 }))) === "재고 부족" && zone(metrics(base, INV({ currentStock: 300, safetyStock: 500 }))) === "재고 부족" && zone(none) === "느린 판매");
}

// ── 추천 생산량 (D-154)
{
  check("6주 예측 — 부족 24개 · 50개 단위 → 50 (예전 0)", A.sixWeekOrder(1, 18, PLAN) === 50);
  check("6주 예측 — 부족 74 → 100 · 124 → 150", A.sixWeekOrder(1, -32, PLAN) === 100 && A.sixWeekOrder(1, -82, PLAN) === 150);
  check("6주 예측 — 부족 없음 → 0", A.sixWeekOrder(1, 42, PLAN) === 0 && A.sixWeekOrder(1, 500, PLAN) === 0 && A.sixWeekOrder(0, 0, PLAN) === 0);
  check("6주 예측 — 최소 생산수량 3,000 반영", A.sixWeekOrder(1, 0, PLAN, 3000) === 3000);
  check("6주 예측 — 꼭 맞는 배수는 그대로 (부족 50 → 50)", A.sixWeekOrder(1, -8, PLAN) === 50);
  // 소수 오차: 4주 36개(하루 36/28), 생산 28일, 재고 58 → 필요 = 36/28 × 84 − 58 = 50 → 50 (예전 100)
  const pp = A.planProduction(36 / 28, 58, 28, null, PLAN, TODAY);
  check("생산기간 반영 — 필요가 정확히 50이면 50 (소수 오차로 100이 되지 않음)", pp.recommendedOrder === 50, String(pp.recommendedOrder));
  // 4주 9개, 재고 9, 생산 14일 → 버티는 기간 28일 − 14 − 14 = 0 → D-0 (예전 D−1)
  const p0 = A.planProduction(9 / 28, 9, 14, null, PLAN, TODAY);
  check("착수 마감 — 정확히 0일이면 D-0 (D−1 아님) · 마감일 = 오늘", p0.daysToDeadline === 0 && p0.orderDeadline === TODAY, `${p0.daysToDeadline} ${p0.orderDeadline}`);
  const p1 = A.planProduction(10, 1000, 30, 2000, PLAN, TODAY); // 버팀 100일 − 44 = 56, 필요 = 10 × 86 − 1000 = −140 → 0
  check("가용 재고가 충분하면 추천 0 (최소 생산수량이 있어도)", p1.daysToDeadline === 56 && p1.recommendedOrder === 0 && p1.orderDeadline === D.addDaysISO(TODAY, 56));
  const p2 = A.planProduction(10, 100, 30, 2000, PLAN, TODAY); // 필요 = 860 − 100 = 760 → 800, MOQ 2000 → 2000
  check("필요 760 → 800이지만 최소 생산수량 2,000", p2.recommendedOrder === 2000 && p2.daysToDeadline === 10 - 44);
  check("생산기간 없음·판매 없음 → 계산 안 함", A.planProduction(10, 100, null, null, PLAN, TODAY) === null && A.planProduction(0, 100, 30, null, PLAN, TODAY) === null);
  check("근거 글 — 42일이면 '6주 예측', 30일이면 '30일 예측'", A.planBasisText("6주 예측", 42) === "6주 예측" && A.planBasisText("6주 예측", 30) === "30일 예측" && A.planBasisText("생산기간 반영", 30) === "생산기간 반영");
}

// ── 재고 확보 Action 문장 (D-154)
{
  const p = P();
  const sales = [...daily("p1", "c1", 55, 28, 10), ...daily("p1", "c1", 27, 0, 12)]; // +20%, 하루 12개
  const input = (inv) => ({ products: [p], metrics: new Map([["p1", A.computeProductMetrics(p, inv, sales, TODAY, TODAY, PLAN)]]), channelStats: [], interest: [], b2b: [], customers: [], today: TODAY, plan: PLAN });
  const covered = A.generateCandidates(input(INV({ currentStock: 60, incomingStock: 2000 }))).find((c) => c.ruleKey === "stock:p1");
  check("입고 예정이 채우면 '약 0개 발주' 대신 입고 확인 문장", covered && !/약 0개|0개 발주/.test(covered.recommendation + covered.evidence.join(" ")) && /입고 예정/.test(covered.recommendation), covered?.recommendation);
  const need = A.generateCandidates(input(INV({ currentStock: 60 }))).find((c) => c.ruleKey === "stock:p1");
  check("부족하면 추천 수량이 들어간 문장", need && /추가 생산 약 [\d,]+개/.test(need.recommendation) && !/약 0개/.test(need.recommendation), need?.recommendation);
  const fresh = [...daily("p1", "c1", 6, 0, 10)];
  const nw = A.generateCandidates({ ...input(INV({ currentStock: 50 })), metrics: new Map([["p1", A.computeProductMetrics(p, INV({ currentStock: 50 }), fresh, TODAY, TODAY, PLAN)]]) });
  check("새로 팔리기 시작한 상품도 재고가 바닥나면 알림 (성장률 문장 없이)", nw.some((c) => c.ruleKey === "stock:p1" && /새로 팔리기 시작/.test(c.judgement) && !/%/.test(c.judgement)) && !nw.some((c) => c.ruleKey === "prod:p1"), nw.map((c) => c.ruleKey).join());
}

// ── 채널·KPI (D-154 · D-155)
{
  const ch = (id, over = {}) => ({ id, name: id, type: "자사몰", active: true, avgDiscountRate: 0.1, ...over });
  const sales = [
    ...daily("p1", "on", 55, 28, 10), ...daily("p1", "on", 27, 0, 10),   // 사용 중: 이전 280,000 · 최근 280,000
    ...daily("p1", "off", 55, 28, 5), ...daily("p1", "off", 27, 0, 10),  // 꺼진 채널: 이전 140,000 · 최근 280,000
    ...daily("p1", "new", 20, 0, 10),                                     // 3주 된 채널: 최근 210,000
    { id: "future", productId: "p1", channelId: "on", saleDate: D.addDaysISO(TODAY, 5), units: 100, revenue: 100000, source: "csv" },
  ];
  const stats = A.computeChannelStats([ch("on"), ch("off", { active: false }), ch("new")], sales, TODAY);
  const by = Object.fromEntries(stats.map((s) => [s.channel.id, s]));
  check("채널 — 최근·이전 4주 매출 (미래 날짜 행 제외)", by.on.recentRevenue === 280000 && by.on.prevRevenue === 280000 && by.off.recentRevenue === 280000 && by.new.recentRevenue === 210000);
  check("채널 — 8주 기록이면 비교(0% · +100%), 3주 된 채널은 비교 안 함", by.on.comparable && by.on.growthRate === 0 && by.off.comparable && near(by.off.growthRate, 1) && !by.new.comparable && by.new.growthRate === 0);
  const p = P();
  const mm = new Map([["p1", A.computeProductMetrics(p, INV(), sales, TODAY, TODAY, PLAN)]]);
  const k = A.computeKpis([p], mm, stats, sales, TODAY);
  check("KPI 최근 4주 매출 = 모든 채널 합 770,000 = 상품 최근 4주 매출 (꺼진 채널 포함)", k.revenue28 === 770000 && mm.get("p1").recent4wRevenue === 770000, `${k.revenue28} ${mm.get("p1").recent4wRevenue}`);
  check("KPI 성장률 = (770 − 420) ÷ 420", near(k.revenueGrowth, (770000 - 420000) / 420000));
  check("마지막 판매일은 오늘까지 (미래 날짜 행 무시)", k.lastSaleDate === TODAY, k.lastSaleDate);
  const short = A.computeChannelStats([ch("on")], daily("p1", "on", 34, 0, 10), TODAY);
  check("전체 기록이 5주뿐이면 KPI 성장률 없음 (+300%를 만들지 않음)", A.computeKpis([p], new Map(), short, [], TODAY).revenueGrowth === null && short[0].prevRevenue === 70000);
}

// ── 월별·목표 (D-155)
{
  const M = await loadLib("monthly.ts");
  const T = await loadLib("targets.ts");
  const prods = [P()], chans = [{ id: "c1", name: "채널", type: "자사몰", active: true, avgDiscountRate: 0 }];
  const s = (date, revenue, units = 1) => ({ id: `m${seq++}`, productId: "p1", channelId: "c1", saleDate: date, units, revenue, source: "csv" });
  const rows = M.monthlySummary([s("2026-11-30", 100), s("2026-12-01", 200), s("2026-12-08", 300), s("2026-12-25", 999)], prods, chans, TODAY, 2);
  check("월 합계 — 오늘 이후 날짜 행은 세지 않음 (12월 500, 11월 100)", rows[1].month === "2026-12" && rows[1].revenue === 500 && rows[0].revenue === 100, JSON.stringify(rows.map((r) => r.revenue)));
  check("매출총이익 = 매출 − 수량 × 원가 (원가 300)", rows[1].grossProfit === 500 - 2 * 300 && M.marginRate(rows[1]) === (500 - 600) / 500);
  check("같은 기간 일수 — 판매 기준일이 이번 달이면 그날, 지난달이면 오늘", M.samePeriodDay(TODAY, "2026-12-06") === 6 && M.samePeriodDay(TODAY, "2026-11-30") === 8);
  check("이번 달 판매 입력 전 여부", M.noEntryThisMonth(TODAY, "2026-11-30") === true && M.noEntryThisMonth(TODAY, "2026-12-01") === false && M.noEntryThisMonth(TODAY, TODAY) === false);
  const targets = [{ month: "2026-12", revenueTarget: 31_000_000 }, { month: "2027-01", revenueTarget: 10_000_000 }, { month: "2026-11", revenueTarget: 1_000_000 }];
  // 하루 100만 원씩 7일까지 입력, 오늘은 8일 → 예전: 700 ÷ (8/31) = 2,712만 → 지금: 700 ÷ (7/31) = 3,100만
  const t = T.targetProgress("2026-12", 7_000_000, targets, TODAY, 7);
  check("월말 예상 — 판매 기준일(7일) 기준 3,100만 원 (오늘 8일로 나누지 않음)", t.projected === 31_000_000 && near(t.elapsed, 7 / 31) && t.status === "진도 앞섬", `${t.projected} ${t.status}`);
  check("기준일을 안 주면 오늘 기준 (예전과 같음)", T.targetProgress("2026-12", 7_000_000, targets, TODAY).projected === Math.round(7_000_000 / (8 / 31)));
  check("기준일이 오늘보다 뒤로 가지 않음", near(T.targetProgress("2026-12", 7_000_000, targets, TODAY, 20).elapsed, 8 / 31));
  const last = T.targetProgress("2026-12", 30_000_000, targets, "2026-12-31", 31);
  check("말일에도 진행 중 — '미달'이 아니라 진도 표시", last.status === "진도 뒤처짐" && last.projected === 30_000_000, last.status);
  check("끝난 달 — 달성·미달", T.targetProgress("2026-11", 1_200_000, targets, TODAY).status === "달성" && T.targetProgress("2026-11", 900_000, targets, TODAY).status === "미달");
  check("아직 오지 않은 달 — '시작 전' ('미달' 아님)", T.targetProgress("2027-01", 0, targets, TODAY).status === "시작 전");
  check("목표 없음", T.targetProgress("2026-10", 5, targets, TODAY).status === "목표 없음" && T.targetProgress("2026-10", 5, targets, TODAY).rate === null);
  check("목표 입력값 — 쉼표·원 허용, 0·글자 거부", T.parseTarget("300,000,000원") === 300_000_000 && T.parseTarget("0") === null && T.parseTarget("삼억") === null);
}

// ── 사업화 자료 3개월 비교 (D-155)
{
  const B = await loadLib("business-report.ts");
  const prods = [P({ isDemo: false })], chans = [{ id: "c1", name: "채널", type: "자사몰", active: true, avgDiscountRate: 0 }];
  const snap = (today) => {
    const sales = [];
    for (let i = 0; i < 400; i++) { const d = D.addDaysISO(today, -i); if (d.slice(8) === "15") sales.push({ id: `b${seq++}`, productId: "p1", channelId: "c1", saleDate: d, units: 1, revenue: 3_000_000, source: "csv" }); }
    return { org: { name: "t" }, products: prods, channels: chans, sales, inventory: [], production: [], b2b: [], exports: [], customers: [], customerEvents: [], actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], loadedAt: "" };
  };
  const may = B.buildBusinessReport(snap("2027-05-20"), "2027-05-20", true, "thisYear");
  check("'올해'를 5월에 — 완료된 달이 4개라 직전 3개월 비교를 내지 않음 (예전 +200%)", may.sales.recent3 === 9_000_000 && may.sales.prev3 === null && may.sales.growth3 === null, JSON.stringify([may.sales.recent3, may.sales.prev3, may.sales.growth3]));
  const y = B.buildBusinessReport(snap("2027-05-20"), "2027-05-20", true, "last12");
  check("'최근 12개월' — 3개월 900만 대 900만 = 0%", y.sales.recent3 === 9_000_000 && y.sales.prev3 === 9_000_000 && y.sales.growth3 === 0);
  const live = { ...snap("2027-05-20"), loadedSince: { sales: "2026-04-15", customerEvents: "2027-03-21T00:00:00.000Z" } };
  const ly = B.buildBusinessReport(live, "2027-05-20", true, "lastYear");
  check("'작년'인데 판매를 4월 15일부터만 불러옴 → 빠진 기간을 알림", ly.notLoadedBefore === "2026-04-15" && ly.from === "2026-01-01", `${ly.notLoadedBefore} ${ly.from}`);
  check("기간 전체를 불러왔으면 알림 없음 · Demo(범위 정보 없음)도 없음", B.buildBusinessReport({ ...live, loadedSince: { sales: "2025-01-01", customerEvents: "2025-01-01T00:00:00Z" } }, "2027-05-20", true, "lastYear").notLoadedBefore === null && y.notLoadedBefore === null);
}

// ── Action 사후 성과 (D-154)
{
  const O = await loadLib("action-outcome.ts");
  // 판매 기록이 승인 3일 전에 시작, 하루 10개 — 예전: 이전 30 ÷ 14 = 2.1개/일 → '+367%'
  const sales = daily("p1", "c1", 12, 1, 10);
  const approvedAt = `${D.addDaysISO(TODAY, -9)}T03:00:00.000Z`;
  const a = { id: "a1", ruleKey: "prod:p1", status: "DONE", createdAt: approvedAt, approvedAt, updatedAt: approvedAt, linkedProductId: "p1" };
  const snap = { sales, products: [P()], channels: [], actionEvents: [{ id: "e1", growthActionId: "a1", toStatus: "DONE", createdAt: approvedAt }] };
  const r = O.measureOutcome(a, snap, TODAY, 14);
  const units = r.metrics?.find((x) => x.label === "일평균 판매량");
  check("사후 성과 — 이전 기간도 기록이 있는 날만으로 나눔 (10 → 10, 변화 0%)", r.measurable && units && units.before === 10 && units.after === 10 && units.change === 0, JSON.stringify(units ?? r));
}

// ── 파일 가져오기 값 읽기 (D-157)
{
  const I = await loadLib("import.ts");
  const d = I.normalizeDate, n = I.normalizeNumber, i = I.normalizeDays;
  check("날짜 — 여러 표기", ["2026.11.3", "2026/11/03", "2026-11-03", "2026년 11월 3일", "2026. 11. 3.", "2026-11-03 (화)", "20261103", "46329", "2026-11-03 14:20", "2026-11-03 오후 3:20"].every((v) => d(v) === "2026-11-03"));
  check("날짜 — 시간대가 붙으면 한국 날짜로", d("2026-11-03T15:30:00Z") === "2026-11-04" && d("2026-11-03T08:00:00+09:00") === "2026-11-03");
  check("날짜 — 잘못된 값은 거부 (끝에 숫자·기간·없는 날·연도 범위·미국식)", ["2026-11-031", "2026-11-03~2026-11-09", "2026-02-30", "2027-02-29", "1026-11-03", "9999-12-31", "11/3/2026", "26.11.03", ""].every((v) => d(v) === null));
  check("날짜 — 윤일", d("2028-02-29") === "2028-02-29");
  check("숫자 — 천 단위 쉼표·원·소수", n("1,234") === 1234 && n("₩1,234") === 1234 && n("1,234,567원") === 1234567 && n("1234.50") === 1234.5 && n(" 1 234 ") === 1234 && n("-300") === -300);
  check("숫자 — 잘못된 쉼표·16진수·지수·괄호는 거부", ["1,5", "12,34", "0x10", "1e3", "1.234,56", "(1,234)", "-", ""].every((v) => Number.isNaN(n(v))));
  check("일수 — 정수와 '일'만", i("30") === 30 && i("30일") === 30 && i("30 일") === 30);
  check("일수 — '30.0'·'4주'·'-45'·'2개월'·'1.5'는 거부 (예전 300·4·45·2·15)", ["30.0", "4주", "-45", "2개월", "1.5"].every((v) => Number.isNaN(i(v))));
}

// ── 나눠서 모두 받기 (D-158)
{
  const { selectAll } = await loadLib("data/select-all.ts");
  const table = (total) => Array.from({ length: total }, (_, k) => ({ id: `r${k}` }));
  /** cap: 서버가 한 번에 주는 최대 행 수 · withCount: 전체 개수를 알려 주는지 */
  const server = (rows, cap, withCount) => { const calls = []; return { calls, page: async (from, to) => { calls.push([from, to]); return { data: rows.slice(from, Math.min(to + 1, from + cap)), error: null, count: withCount ? rows.length : null }; } }; };
  for (const [total, cap, withCount, label] of [[0, 1000, true, "0행"], [999, 1000, true, "999행"], [1000, 1000, true, "1,000행"], [2500, 1000, true, "2,500행"], [2500, 300, true, "2,500행 · 서버 한도 300"], [2500, 1000, false, "2,500행 · 개수 모름"], [700, 5000, false, "700행 · 개수 모름"]]) {
    const sv = server(table(total), cap, withCount);
    const r = await selectAll(sv.page, (x) => x.id);
    check(`나눠 받기 ${label} → 모두 ${total}행 · 중복 없음`, r.error === null && r.data.length === total && new Set(r.data.map((x) => x.id)).size === total, `${r.data?.length} (요청 ${sv.calls.length}번)`);
  }
  const sv = server(table(999), 1000, true);
  await selectAll(sv.page, (x) => x.id);
  check("한 번에 다 받으면 요청은 1번", sv.calls.length === 1);
  const ignore = { n: 0, page: async () => { ignore.n++; return { data: table(1500), error: null, count: null }; } };
  const all = await selectAll(ignore.page, (x) => x.id);
  check("범위를 무시하고 전부 주는 서버 — 같은 행을 두 번 넣지 않고 멈춤", all.data.length === 1500 && ignore.n === 2, `${all.data.length} · ${ignore.n}번`);
  let k = 0;
  const failing = await selectAll(async (from) => (k++ === 1 ? { data: null, error: { message: "끊김" } } : { data: table(3000).slice(from, from + 1000), error: null, count: 3000 }), (x) => x.id);
  check("중간에 오류 → 일부만 받은 것을 돌려주지 않고 오류", failing.data === null && failing.error?.message === "끊김");
}

// ── 고객 행동 (D-155)
{
  const now = Date.parse("2026-12-08T03:00:00Z");
  const ev = (daysAgo, origin) => ({ id: `e${seq++}`, sessionId: "s", eventType: "finder_complete", createdAt: new Date(now - daysAgo * 86_400_000).toISOString(), origin, payload: {} });
  const c = A.computeCustomerInsight([ev(1, "live"), ev(3, "live"), ev(10, "live"), ev(40, "live"), ev(2, "seed")], now);
  check("실제 발생 이벤트 — 최근 7일 2건 · 전체 4건", c.liveCountRecent === 2 && c.liveCount === 4 && c.recent.finder_complete === 3 && c.totalCount === 5);
}

summary("unit43 (핵심 계산: 성장률·재고 상태·추천 생산량·채널·월별·목표·사업화 자료·가져오기·나눠 받기)");
