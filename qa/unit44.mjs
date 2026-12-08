// 단위 검사 — 숫자 근거 (PASS 44, D-159): 근거의 값 = 화면이 쓰는 값 = 원본 행을 더한 값. 여러 자료로.
//   node qa/unit44.mjs   (저장소 루트에서, 브라우저 불필요)
import { check, summary } from "./lib.mjs";
import { loadLib } from "./load-ts.mjs";

const B = await loadLib("metric-basis.ts");
const { buildModel } = await loadLib("model.ts");
const M = await loadLib("monthly.ts");
const S = await loadLib("settlements.ts");
const D = await loadLib("date.ts");
const TODAY = D.todayISO();
const day = (n) => D.addDaysISO(TODAY, -n);
let seq = 0;

const product = (id, over = {}) => ({ id, sku: id.toUpperCase(), name: `상품 ${id}`, category: "크림", price: 20000, cost: 6000, status: "신규", isDemo: false, isPublished: true, mainChannelIds: [], concerns: [], leadTimeDays: null, moq: null, ...over });
const channel = (id, over = {}) => ({ id, name: `채널 ${id}`, type: "자사몰", active: true, avgDiscountRate: 0.1, ...over });
const sale = (productId, channelId, ago, units, revenue) => ({ id: `s${seq++}`, productId, channelId, saleDate: day(ago), units, revenue: revenue ?? units * 20000, source: "csv" });
const settle = (over = {}) => ({ id: `t${seq++}`, kind: "B2B", counterparty: "거래처", amount: 1_000_000, paidAmount: 0, issuedOn: day(40), dueOn: day(10), status: "OPEN", ...over });
const snapshot = (over = {}) => ({
  org: { name: "검수", pilotStartedOn: null }, products: [], inventory: [], production: [], channels: [], sales: [], b2b: [], exports: [], customers: [], customerEvents: [],
  actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], importBatches: [], loadedAt: "", ...over,
});
const sum = (rows, col) => rows.reduce((a, r) => a + (typeof r[col] === "number" ? r[col] : 0), 0);

/** 근거 6개가 모두: 값 = 모델(화면) 값 = 원본 행 합 */
function verify(label, snap) {
  const m = buildModel(snap);
  const [, cur] = M.monthlySummary(snap.sales, snap.products, snap.channels, m.today, 2);
  const want = { revenue28: m.kpis.revenue28, b2bExport: m.kpis.b2bExportRevenue28, monthRevenue: cur.revenue, grossProfit: cur.grossProfit, receivables: S.summarizeReceivables(snap.settlements, m.today).outstanding, stockRisk: m.kpis.stockRiskSku };
  for (const key of B.METRIC_KEYS) {
    const b = B.buildMetricBasis(m, key);
    check(`${label} — ${key}: 근거 값 = 화면 값`, b.value === want[key], `${b.value} / ${want[key]}`);
    check(`${label} — ${key}: 원본 행 합 = 값`, B.basisRowTotal(b) === b.value, `${B.basisRowTotal(b)} / ${b.value}`);
    const text = [b.title, b.valueText, b.period, ...b.definition, ...b.notes, ...b.parts.flatMap((p) => [p.label, p.valueText]), b.rowLabel].join(" ");
    check(`${label} — ${key}: 글에 깨진 값 없음`, !/NaN|undefined|null|Infinity|Invalid/.test(text), text.slice(0, 200));
  }
  return m;
}

// ── 1. 보통 자료: 채널 3개(하나는 B2B), 8주 판매, 원가 일부 없음, 정산 여러 상태
{
  const products = [product("a"), product("b", { cost: null }), product("c", { price: 30000, cost: 12000 })];
  const channels = [channel("mall"), channel("b2b", { type: "B2B" }), channel("exp", { type: "수출" })];
  const sales = [];
  for (let i = 0; i < 56; i++) { sales.push(sale("a", "mall", i, 5), sale("b", "mall", i, 2)); if (i % 7 === 0) sales.push(sale("c", "b2b", i, 20, 500000)); if (i % 14 === 3) sales.push(sale("a", "exp", i, 50, 800000)); }
  const inventory = [{ productId: "a", currentStock: 40, safetyStock: 0, incomingStock: 500 }, { productId: "b", currentStock: 400, safetyStock: 0, incomingStock: 0 }, { productId: "c", currentStock: 30, safetyStock: 100, incomingStock: 0 }];
  const settlements = [settle(), settle({ status: "PARTIAL", paidAmount: 300_000, dueOn: D.addDaysISO(TODAY, 5) }), settle({ status: "PAID", paidAmount: 1_000_000 }), settle({ status: "CANCELLED" }), settle({ dueOn: null, amount: 250_000 }), settle({ dueOn: TODAY, amount: 70_000 })];
  const m = verify("보통", snapshot({ products, channels, sales, inventory, settlements }));
  const rev = B.buildMetricBasis(m, "revenue28");
  check("보통 — 최근 4주 매출 구성의 합 = 값", rev.parts.length === 3 && Math.abs(rev.parts.reduce((a, p) => a + (p.share ?? 0), 0) - 1) < 1e-9);
  check("보통 — 기간은 판매 기준일에서 거꾸로 28일", rev.period === `${D.formatDateKR(day(27))} ~ ${D.formatDateKR(TODAY)}`, rev.period);
  check("보통 — 원본 행에 최근 4주 밖의 행 없음", rev.rows.every((r) => r["판매일"] >= day(27) && r["판매일"] <= TODAY) && rev.rows.length === sales.filter((s) => s.saleDate >= day(27)).length);
  const be = B.buildMetricBasis(m, "b2bExport");
  check("보통 — B2B·수출 원본 행은 그 유형 채널만", be.rows.length > 0 && be.rows.every((r) => r["채널"] === "채널 b2b" || r["채널"] === "채널 exp"));
  const gp = B.buildMetricBasis(m, "grossProfit");
  check("보통 — 원가 없는 상품은 이익 칸이 비고, 그 매출을 따로 밝힘", gp.rows.some((r) => r["매출총이익"] === null && r["SKU"] === "B") && gp.parts.some((p) => /원가 미입력/.test(p.label)) && gp.notes.some((n) => /원가가 없는 제품/.test(n)));
  const rc = B.buildMetricBasis(m, "receivables");
  // 받을 돈 = 1,000,000 + 700,000 + 250,000 + 70,000 (완납·취소 제외)
  check("보통 — 받을 돈 2,020,000 (완납·취소 제외, 부분 입금은 남은 금액)", rc.value === 2_020_000 && rc.rows.length === 4, `${rc.value} · ${rc.rows.length}행`);
  check("보통 — 기한이 오늘인 건은 연체 일수 0", rc.rows.find((r) => r["청구액"] === 70_000)["연체 일수"] === 0 && rc.rows.find((r) => r["남은 금액"] === 1_000_000)["연체 일수"] === 10);
  const sr = B.buildMetricBasis(m, "stockRisk");
  check("보통 — 재고 위험 2개 (8일분 품절위험 · 안전재고 아래 부족주의)", sr.value === 2 && sr.rows.map((r) => r["상태"]).sort().join() === "부족주의,품절위험", JSON.stringify(sr.rows.map((r) => [r.SKU, r["상태"], r["버티는 일수"]])));
}

// ── 2. 채널을 끔 · 삭제된 채널의 판매 · 미래 날짜 판매
{
  const products = [product("a")];
  const channels = [channel("on"), channel("off", { active: false })];
  const sales = [];
  for (let i = 0; i < 56; i++) sales.push(sale("a", "on", i, 3), sale("a", "off", i, 2));
  sales.push(sale("a", "gone", 3, 9), sale("a", "on", -4, 100)); // 등록되지 않은 채널 · 4일 뒤 날짜
  const m = verify("채널 끔", snapshot({ products, channels, sales, inventory: [{ productId: "a", currentStock: 1000, safetyStock: 0, incomingStock: 0 }] }));
  const rev = B.buildMetricBasis(m, "revenue28");
  check("채널 끔 — 꺼진 채널 매출 포함(구성에 '사용 안 함' 표시) · 미래 날짜·삭제된 채널 행 제외", rev.value === 28 * 5 * 20000 && rev.parts.some((p) => /사용 안 함/.test(p.label)) && rev.rows.every((r) => r["판매일"] <= TODAY && r["채널"] !== "삭제된 채널"), String(rev.value));
  check("채널 끔 — 사용 안 하는 채널을 포함했다고 밝힘", rev.notes.some((n) => /사용하지 않는 채널/.test(n)));
  const mo = B.buildMetricBasis(m, "monthRevenue");
  check("채널 끔 — 이번 달 매출 원본에 미래 날짜 행 없음", mo.rows.every((r) => r["판매일"] <= TODAY));
}

// ── 3. 판매 입력이 사흘 밀림 · 주 1회 올리는 채널
{
  const products = [product("a")];
  const channels = [channel("daily"), channel("weekly", { inputCycle: "weekly" })];
  const sales = [];
  for (let i = 3; i < 60; i++) sales.push(sale("a", "daily", i, 4));
  for (let i = 9; i < 60; i += 7) sales.push(sale("a", "weekly", i, 30));
  const m = verify("입력 밀림", snapshot({ products, channels, sales, inventory: [{ productId: "a", currentStock: 5000, safetyStock: 0, incomingStock: 0 }] }));
  const rev = B.buildMetricBasis(m, "revenue28");
  check("입력 밀림 — 기간 끝 = 판매 기준일(오늘−3일)", m.salesAsOf === day(3) && rev.period.endsWith(D.formatDateKR(day(3))), `${m.salesAsOf} ${rev.period}`);
  check("입력 밀림 — 오늘 판매가 없어 며칠까지로 셌는지 밝힘", rev.notes.some((n) => n.includes(D.formatDateKR(day(3)))));
  check("입력 밀림 — 주 1회 채널은 자기 마지막 입력일까지임을 밝힘", m.asOfFor("weekly") === day(9) && rev.notes.some((n) => /채널 weekly/.test(n) && n.includes(D.formatDateKR(day(9)))), rev.notes.join(" | "));
  check("입력 밀림 — 주 1회 채널의 원본 행은 그 채널 기준 28일 안", rev.rows.filter((r) => r["채널"] === "채널 weekly").every((r) => r["판매일"] <= day(9) && r["판매일"] > day(9 + 28)));
}

// ── 4. 빈 자료 · 판매 기록이 3주뿐
{
  const m0 = verify("빈 자료", snapshot());
  check("빈 자료 — 값 0 · 행 0 · 구성 없음", B.METRIC_KEYS.every((k) => { const b = B.buildMetricBasis(m0, k); return b.value === 0 && b.rows.length === 0 && b.parts.length === 0; }));
  const sales = []; for (let i = 0; i < 21; i++) sales.push(sale("a", "mall", i, 4));
  const m = verify("3주 자료", snapshot({ products: [product("a")], channels: [channel("mall")], sales, inventory: [{ productId: "a", currentStock: 1000, safetyStock: 0, incomingStock: 0 }] }));
  check("3주 자료 — 이전 4주 비교는 8주부터라고 밝힘 (% 없음)", B.buildMetricBasis(m, "revenue28").notes.some((n) => /8주 이상/.test(n)) && !B.buildMetricBasis(m, "revenue28").notes.some((n) => /%/.test(n)));
}

// ── 5. 복사용 글
{
  const m = buildModel(snapshot({ products: [product("a")], channels: [channel("mall")], sales: [sale("a", "mall", 1, 2)], settlements: [settle()] }));
  const t = B.basisText(B.buildMetricBasis(m, "receivables"), { demo: true });
  check("복사 글 — DEMO 표시 · 이름·값·기간·정의·원본 건수", t.startsWith("[DEMO 데이터 — 실제 실적 아님] 받을 돈 (미수금): ") && /기간: /.test(t) && /청구액 − 입금액/.test(t) && /원본: 청구·정산 1건/.test(t), t.slice(0, 160));
  check("복사 글 — Live에는 DEMO 표시 없음", !B.basisText(B.buildMetricBasis(m, "receivables"), { demo: false }).includes("DEMO"));
  check("재무 권한이 필요한 숫자 5개 · 그 밖 1개(재고 위험)", B.FINANCIAL_METRICS.length === 5 && B.METRIC_KEYS.filter((k) => !B.FINANCIAL_METRICS.includes(k)).join() === "stockRisk");
}

summary("unit44 (숫자 근거: 값 = 화면 값 = 원본 행 합)");
