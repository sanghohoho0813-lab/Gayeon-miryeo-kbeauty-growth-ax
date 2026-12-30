// 단위 검사 — PASS 60 (D-178): 국가별 수요 → 생산 판정 (src/lib/country-demand.ts)
//   손으로 계산한 기댓값과 대조. node qa/unit60.mjs
import { check, summary } from "./lib.mjs";
import { loadLib } from "./load-ts.mjs";

const C = await loadLib("country-demand.ts");
const TODAY = "2027-01-10";
const plan = { safetyDays: 14, roundTo: 50 };
const P = [
  { id: "a", name: "상품 A", sku: "A", leadTimeDays: 30, moq: 1000 },
  { id: "b", name: "상품 B", sku: "B", leadTimeDays: 45, moq: 500 },
  { id: "c", name: "상품 C", sku: "C", leadTimeDays: null, moq: null },
  { id: "d", name: "상품 D", sku: "D", leadTimeDays: 20, moq: 0 },
];
// 재고(현재+입고)·예측 일판매 — 손 계산하기 쉬운 값
const AVAIL = { a: 3000, b: 0, c: 100, d: 1000 };
const DAILY = { a: 20, b: 10, c: 0, d: 0 };
let n = 0;
const sig = (country, productId, kind, quantity, dueOn, over = {}) => ({ id: `s${++n}`, country, productId, kind, quantity, dueOn, status: "OPEN", createdAt: `2027-01-0${(n % 9) + 1}T00:00:00Z`, ...over });
const run = (signals, extra = {}) => C.planCountryDemand({ signals, products: P, available: (id) => AVAIL[id] ?? 0, forecastDaily: (id) => DAILY[id] ?? 0, plan, today: TODAY, ...extra });
const row = (r, id) => r.rows.find((x) => x.signal.id === id);

// ── 1. 재고로 충족 — 납기 40일: 3000 − 20 × (40 + 14) = 1920 ≥ 800
{
  n = 0;
  const r = run([sig("국가 A", "a", "PREORDER", 800, "2027-02-19")]);
  const x = row(r, "s1");
  check("재고 충족 — 납기 때 쓸 수 있는 재고 = 재고 − 일판매×(납기까지 + 안전일수) = 1,920", x.verdict === "STOCK" && x.stockForRow === 1920 && x.shortage === 0, JSON.stringify(x));
  check("재고 충족 — 추천 생산 0", r.products[0].recommended === 0 && r.products[0].verdict === "STOCK");
}

// ── 2. 앞선 확정 주문이 쓴 재고를 다음 주문에서 뺀다 → 부족분 생산 추천 · 최소수량·생산 단위
{
  n = 0;
  const r = run([sig("국가 A", "a", "PREORDER", 1500, "2027-02-19"), sig("국가 B", "a", "PREORDER", 1000, "2027-03-01")]);
  // 첫 줄 1920 중 1500 사용. 둘째 줄: 3000 − 20×(50+14) = 1720, 1720 − 1500 = 220 → 부족 780
  const s2 = row(r, "s2");
  check("다음 주문 — 남은 재고 220개 · 부족 780", s2.stockForRow === 220 && s2.shortage === 780 && s2.verdict === "PRODUCE", JSON.stringify(s2));
  check("착수 마감 = 납기 − 생산기간 30일 = 2027-01-30", s2.startBy === "2027-01-30", s2.startBy);
  const p = r.products[0];
  check("추천 생산 = max(최소 1,000, 780을 50단위로 올림 800) = 1,000 · 초과 220", p.recommended === 1000 && p.excess === 220 && p.shortConfirmed === 780, JSON.stringify({ rec: p.recommended, ex: p.excess }));
  check("상품 판정 = 생산 추천 · 확정 수량 2,500", p.verdict === "PRODUCE" && p.confirmedQty === 2500);
}

// ── 3. 생산 단위 올림 (최소수량보다 큼)
{
  check("부족 1,234 → 50단위 1,250 (최소 1,000보다 큼)", C.recommendQty(1234, 1000, 50) === 1250);
  check("부족 0 → 추천 0 (최소수량을 만들지 않음)", C.recommendQty(0, 1000, 50) === 0);
}

// ── 4. 납기 불가 — 재고 없음 · 납기 30일 < 생산기간 45일
{
  n = 0;
  const r = run([sig("국가 B", "b", "PREORDER", 600, "2027-02-09")]);
  const x = row(r, "s1");
  check("납기 불가 — 납기까지 30일 < 생산기간 45일, 부족 600", x.verdict === "LATE" && x.daysToDue === 30 && x.shortage === 600 && /지금 만들어도 늦음/.test(x.reason), x.reason);
  check("납기 불가는 추천 생산에 넣지 않음 (납기 협의) · 부족은 따로", r.products[0].recommended === 0 && r.products[0].shortLate === 600 && r.products[0].verdict === "LATE");
}

// ── 5. 납기 지남
{
  n = 0;
  const r = run([sig("국가 B", "b", "PREORDER", 100, "2027-01-05")]);
  check("납기 지남 — 납기 불가 · '납기 지남'", row(r, "s1").verdict === "LATE" && /납기 지남/.test(row(r, "s1").reason));
}

// ── 6. 보류 — 납기 미입력 (재고를 쓰지 않음) · 생산기간 미입력 · 문의 단계
{
  n = 0;
  const r = run([sig("국가 A", "a", "PREORDER", 500, null), sig("국가 A", "a", "PREORDER", 1900, "2027-02-19")]);
  check("납기 미입력 — 보류, 재고를 쓰지 않음 (다음 주문이 1,920을 그대로 씀)", row(r, "s1").verdict === "HOLD" && row(r, "s2").verdict === "STOCK", `${row(r, "s1").verdict} ${row(r, "s2").verdict} ${row(r, "s2").stockForRow}`);
  n = 0;
  const r2 = run([sig("국가 C", "c", "PREORDER", 300, "2027-03-01")]);
  check("생산기간 미입력 — 보류 · 부족 200 (재고 100)", row(r2, "s1").verdict === "HOLD" && row(r2, "s1").shortage === 200 && /생산기간 미입력/.test(row(r2, "s1").reason), row(r2, "s1").reason);
}

// ── 7. 문의는 확정 주문 뒤 — 납기가 빨라도 확정 주문의 재고를 가져가지 않는다
{
  n = 0;
  const r = run([sig("국가 C", "a", "INQUIRY", 1000, "2027-01-20"), sig("국가 A", "a", "PREORDER", 1500, "2027-02-19")]);
  // 확정 먼저: 1920 중 1500. 문의(납기 10일): 3000 − 20×24 = 2520 − 1500 = 1020 ≥ 1000 → 충족
  check("문의는 확정 주문 다음 순서 — 확정 1,500 충족 · 문의 1,000도 남는 재고 1,020으로 충족", row(r, "s2").verdict === "STOCK" && row(r, "s1").verdict === "STOCK" && row(r, "s1").stockForRow === 1020, JSON.stringify([row(r, "s1"), row(r, "s2")].map((x) => [x.verdict, x.stockForRow])));
  n = 0;
  const r2 = run([sig("국가 A", "a", "PREORDER", 1800, "2027-02-19"), sig("국가 C", "a", "INQUIRY", 700, "2027-03-11")]);
  // 확정 1800 (1920 중). 문의 납기 60일: 3000 − 20×74 = 1520 − 1800 → 0, 부족 700 → 보류(문의). 생산기간 30 ≤ 60 → 문의 포함 부족 700
  const p = r2.products[0];
  check("문의 부족 — 보류 '확정되면 700개 부족' · 추천 생산에는 넣지 않음", row(r2, "s2").verdict === "HOLD" && /확정되면 700개 부족/.test(row(r2, "s2").reason) && p.recommended === 0, row(r2, "s2").reason);
  check("문의까지 포함한 추천 = max(1,000, 700→700) = 1,000", p.shortInquiry === 700 && p.recommendedWithInquiry === 1000, JSON.stringify({ si: p.shortInquiry, rw: p.recommendedWithInquiry }));
}

// ── 8. 출고·취소는 계산에서 뺀다 · 지워진 상품은 계산하지 않음
{
  n = 0;
  const r = run([sig("국가 A", "a", "PREORDER", 5000, "2027-02-19", { status: "DONE" }), sig("국가 A", "a", "PREORDER", 5000, "2027-02-19", { status: "CANCELLED" }), sig("국가 A", "zz", "PREORDER", 10, "2027-02-19")]);
  check("출고·취소·지워진 상품 — 줄 없음", r.rows.length === 0 && r.products.length === 0, String(r.rows.length));
}

// ── 9. 나라별 묶음 · 전체 건수
{
  n = 0;
  const r = run([sig("국가 A", "a", "PREORDER", 800, "2027-02-19"), sig("국가 A", "b", "PREORDER", 600, "2027-02-09"), sig("국가 B", "d", "INQUIRY", 200, "2027-02-01"), sig("국가 B", "c", "PREORDER", 50, null)]);
  const A = r.countries.find((c) => c.country === "국가 A"), B = r.countries.find((c) => c.country === "국가 B");
  check("나라별 — 국가 A 확정 1,400 · 충족 1 · 불가 1", A.confirmedQty === 1400 && A.counts.STOCK === 1 && A.counts.LATE === 1, JSON.stringify(A));
  check("나라별 — 국가 B 확정 50 · 문의 200 · 충족 1(D 재고 1,000) · 보류 1", B.confirmedQty === 50 && B.inquiryQty === 200 && B.counts.STOCK === 1 && B.counts.HOLD === 1, JSON.stringify(B));
  check("전체 건수 = 줄 수", Object.values(r.counts).reduce((a, b) => a + b, 0) === r.rows.length && r.rows.length === 4);
  check("나라 순서 — 확정 수량 많은 순", r.countries[0].country === "국가 A");
}

// ── 10. 상품 순서 — 생산 추천 → 납기 불가 → 보류 → 충족, 같은 판정은 착수 마감 빠른 순
{
  n = 0;
  const r = run([sig("x", "d", "PREORDER", 10, "2027-02-01"), sig("x", "b", "PREORDER", 10, "2027-02-01"), sig("x", "a", "PREORDER", 3000, "2027-03-01"), sig("x", "c", "PREORDER", 10, null)]);
  check("상품 순서 — 생산 추천(A) · 납기 불가(B) · 보류(C) · 충족(D)", r.products.map((p) => p.product.id).join("") === "abcd", r.products.map((p) => `${p.product.id}:${p.verdict}`).join(" "));
}

// ── 11. 입력 확인
{
  check("입력 확인 — 국가 없음 · 수량 0·소수 · 납기 형식", C.validateDemand({ country: " ", productId: "a", quantity: 1, dueOn: null }) && C.validateDemand({ country: "A", productId: "a", quantity: 0, dueOn: null }) && C.validateDemand({ country: "A", productId: "a", quantity: 1.5, dueOn: null }) && C.validateDemand({ country: "A", productId: "a", quantity: 1, dueOn: "2027/1/1" }) && C.validateDemand({ country: "A", productId: "a", quantity: 1, dueOn: "2027-01-01" }) === null);
}

// ── 12. 글에 깨진 값 없음
{
  n = 0;
  const r = run([sig("국가 A", "a", "PREORDER", 1, "2027-02-19"), sig("국가 B", "b", "PREORDER", 1, "2027-03-30"), sig("국가 B", "c", "INQUIRY", 1, "2027-03-30")]);
  const bad = r.rows.filter((x) => /NaN|undefined|null|Infinity/.test(x.reason));
  check("판정 이유 글에 NaN·undefined·null 없음", bad.length === 0, bad.map((x) => x.reason).join(" | "));
}

// ── 13. 백업 파일 (PASS 60): 국가별 수요를 읽고 · 상품 연결 · Live 013 전이면 가져오지 않음 · 이전 백업 지문 그대로
{
  const T = await loadLib("transfer.ts");
  const B = await loadLib("backup-status.ts");
  const prod = { id: "p-x", sku: "SKU-X", name: "상품 X", category: "크림", price: 30000, isPublished: false, concerns: [], textures: [], keyBenefits: [], usageOrder: 1, status: "신규", mainChannelIds: [], isDemo: false };
  const dm = (over) => ({ id: "d1", country: "중국", productId: "p-x", kind: "PREORDER", quantity: 500, dueOn: "2027-03-01", counterparty: "바이어", note: null, status: "OPEN", createdAt: "2027-01-01T00:00:00Z", ...over });
  const file = { kind: "miryeo-transfer", version: 1, exportedAt: "2027-01-02T00:00:00Z", fromMode: "demo", orgName: "t", org: { pilotStartedOn: null, axOwnerName: null }, channels: [], products: [prod], inventory: [], sales: [], settlements: [], monthlyTargets: [],
    demandSignals: [dm({}), dm({ id: "d2", productId: "p-없음" }), dm({ id: "d3", quantity: 0 }), dm({ id: "d4", kind: "UNKNOWN" })] };
  const parsed = T.parseTransfer(JSON.stringify(file));
  check("백업 읽기 — 맞는 수요 1건만 · 상품 없음·수량 0·구분 모름은 오류로 셈", !parsed.fatal && parsed.file.demandSignals.length === 1 && parsed.errors.some((e) => /국가별 수요/.test(e)), JSON.stringify(parsed.errors ?? parsed.fatal));
  const cur = { org: { name: "t", pilotStartedOn: null }, products: [{ ...prod, id: "live-uuid-1" }], inventory: [], production: [], channels: [], sales: [], b2b: [], exports: [], customers: [], customerEvents: [], actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], demandSignals: [], demandReady: true, loadedAt: "" };
  const plan = T.planTransfer(parsed.file, cur);
  check("가져오기 계획 — 같은 SKU의 지금 상품으로 연결해 1건 새로", plan.demand.create.length === 1 && plan.demand.create[0].productId === "live-uuid-1" && plan.demand.notReady === 0, JSON.stringify(plan.demand));
  const plan2 = T.planTransfer(parsed.file, { ...cur, demandReady: false });
  check("Live migration 013 전 — 가져오지 않고 건수만 알림", plan2.demand.create.length === 0 && plan2.demand.notReady === 1);
  const plan3 = T.planTransfer(parsed.file, { ...cur, demandSignals: [{ ...dm({}), productId: "live-uuid-1" }] });
  check("이미 있는 수요(같은 ID)는 건너뜀", plan3.demand.create.length === 0 && plan3.demand.matched === 1);
  const base = { ...file, demandSignals: undefined };
  check("백업 지문 — 국가별 수요가 없으면 이전과 같음 (빈 목록 = 필드 없음)", B.backupSignature(base) === B.backupSignature({ ...file, demandSignals: [] }));
  check("백업 지문 — 수요가 생기거나 출고 표시가 바뀌면 달라짐", B.backupSignature({ ...file, demandSignals: [dm({})] }) !== B.backupSignature(base) && B.backupSignature({ ...file, demandSignals: [dm({ status: "DONE" })] }) !== B.backupSignature({ ...file, demandSignals: [dm({})] }));
}

summary("unit60 국가별 수요 판정");
