import type {
  CustomerAccount,
  CustomerPurchase,
  Settlement,
  ActionStatus,
  B2BAccount,
  Channel,
  CustomerEvent,
  CustomerEventType,
  CustomerProfile,
  GrowthAction,
  GrowthActionCandidate,
  Inventory,
  KpiSnapshot,
  Product,
  SalesRecord,
  SkinConcern,
  ProductionPlan,
} from "./types";
import type { PlanningSettings } from "./types";
import { DEFAULT_PLANNING } from "./planning";
import { daysBetween, todayISO, addDaysISO } from "./date";
import { repurchaseDue, repurchaseSchedule } from "./repurchase";
import { summarizeReceivables } from "./settlements";

/* ==========================================================================
   MIRYEO Growth AX — Analytics Adapter (RULE / STATISTICAL)
   DB 행(sales_records, customer_events) → 화면이 쓰는 지표로 변환한다.
   계산 가능한 것은 모두 코드로 계산한다. LLM 없이 동작 (AI METHOD MATRIX 참조).
   ========================================================================== */

/** "판매 없음": 재고는 있는데 최근 4주 판매 기록이 없음 — 소진일을 계산할 수 없어 과잉·안정으로 부르지 않는다 (PASS 43, D-154) */
export type StockStatus = "안정" | "부족주의" | "품절위험" | "과잉" | "판매 없음" | "데이터 없음";

export interface ProductMetrics {
  productId: string;
  weekly: number[]; // 8주, index 0 = 가장 오래된 주
  currentStock: number;
  recent4wUnits: number;
  prev4wUnits: number;
  /** (최근 4주 − 이전 4주) ÷ 이전 4주. 이전 4주 판매가 없으면 0 — 성장률을 지어내지 않는다 (newSales 참고) */
  growthRate: number;
  /** 비교할 '이전 4주'가 없음 — 이전 4주 판매가 0이거나, 판매 기록이 8주(56일)보다 짧아 이전 4주가 다 차지 않음.
      화면에는 성장률 대신 '신규' (PASS 43, D-154) */
  newSales: boolean;
  /** 판매 기록이 있는 기간(일) — 첫 판매일부터 판매 기준일까지. 0 = 판매 기록 없음 */
  historyDays: number;
  dailyVelocity: number;
  daysOfStock: number;
  marginRate: number | null;
  recent4wRevenue: number;
  stockStatus: StockStatus;
  recommendedOrder: number;
  /** 추세 반영 예측 일판매 (최근 4주 × (1 + 성장률 보정)) */
  forecastDaily: number;
  /** 현재 + 입고예정 */
  availableStock: number;
  leadTimeDays: number | null;
  /** 생산 착수 마감일 — 생산기간 입력 상품만 */
  orderDeadline: string | null;
  daysToDeadline: number | null;
  /** 추천 수량 계산 근거 */
  planBasis: "생산기간 반영" | "6주 예측";
}

/** 생산 판단 기준 (화면·근거에 그대로 표시) — 안전일수: 생산 지연·판매 변동 대비, 커버일수: 입고 후 판매할 기간 */
/** 생산 계획 기본값 — 조직별 운영 기준값(src/lib/planning.ts)이 있으면 그 값을 쓴다 (PASS 15, R-21) */
export const PLANNING = { safetyDays: DEFAULT_PLANNING.safetyDays, coverDays: DEFAULT_PLANNING.coverDays, roundTo: DEFAULT_PLANNING.roundTo } as const;
export type PlanBasis = Pick<PlanningSettings, "safetyDays" | "coverDays" | "roundTo">;

export const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);

/** 판매 분석 기준일 — 모든 채널 같은 날(문자열) 또는 채널별 기준일(채널 ID → 날짜, PASS 27 R-24 · D-086) */
export type SalesAsOf = string | ((channelId: string) => string);
const asOfRef = (a: SalesAsOf) => (typeof a === "string" ? () => a : a);

/** 판매 행을 기준일 기준 주 단위 버킷(0 = 최근 7일)으로 집계 → 오래된 순 8칸 배열 */
export function weeklyUnits(sales: SalesRecord[], filter: (s: SalesRecord) => boolean, today: SalesAsOf = todayISO()): number[] {
  return weeklySum(sales, filter, today, (s) => s.units);
}

/** weeklyUnits와 같은 주 버킷의 매출 합 — 뒤 4칸 합 = '최근 4주' 매출 (대시보드 숫자 칸 추세선, PASS 30) */
export function weeklyRevenue(sales: SalesRecord[], filter: (s: SalesRecord) => boolean, today: SalesAsOf = todayISO()): number[] {
  return weeklySum(sales, filter, today, (s) => s.revenue);
}

function weeklySum(sales: SalesRecord[], filter: (s: SalesRecord) => boolean, today: SalesAsOf, pick: (s: SalesRecord) => number): number[] {
  const buckets = Array(8).fill(0) as number[];
  const ref = asOfRef(today);
  for (const s of sales) {
    if (!filter(s)) continue;
    const ago = daysBetween(s.saleDate, ref(s.channelId));
    if (ago < 0 || ago >= 56) continue;
    buckets[7 - Math.floor(ago / 7)] += pick(s);
  }
  return buckets;
}

function revenueBetween(sales: SalesRecord[], filter: (s: SalesRecord) => boolean, fromAgo: number, toAgo: number, today: SalesAsOf) {
  let total = 0;
  const ref = asOfRef(today);
  for (const s of sales) {
    if (!filter(s)) continue;
    const ago = daysBetween(s.saleDate, ref(s.channelId));
    if (ago >= fromAgo && ago < toAgo) total += s.revenue;
  }
  return total;
}

/** asOf: 판매 분석 기준일 (마지막 판매일 — D-053, 채널별 입력 주기 — D-086). 재고·착수 마감은 오늘(today) 기준 */
export function computeProductMetrics(product: Product, inventory: Inventory | undefined, sales: SalesRecord[], today: string, asOf: SalesAsOf = today, plan: PlanBasis = PLANNING): ProductMetrics {
  const weekly = weeklyUnits(sales, (s) => s.productId === product.id, asOf);
  const recent4wUnits = sum(weekly.slice(4));
  const prev4wUnits = sum(weekly.slice(0, 4));
  const historyDays = historySpan(sales, (s) => s.productId === product.id, asOf);
  // 비교할 '이전 4주'가 온전할 때만 성장률을 낸다 (D-154).
  //  - 이전 4주 판매가 0: 예전에는 +100%로 두어 성장 SKU·추천 생산량(+50%)·Action 문장에 그대로 쓰였다.
  //  - 판매 기록이 8주보다 짧음(새 상품·실데이터를 막 넣은 첫 몇 주): 이전 4주가 일부만 차서 5주치 자료로 +300%가 나왔다.
  const comparable = prev4wUnits > 0 && historyDays >= 56;
  const newSales = recent4wUnits > 0 && !comparable;
  const growthRate = comparable ? (recent4wUnits - prev4wUnits) / prev4wUnits : 0;
  // 판매속도는 실제로 판 기간으로 나눈다 — 판매 7일째인 상품을 28일로 나누면 속도가 1/4로 나와 재고가 넉넉해 보였다. 하루 이틀 자료로 튀지 않게 최소 7일
  const dailyVelocity = recent4wUnits / velocityDays(historyDays);
  const currentStock = inventory?.currentStock ?? 0;
  const daysOfStock = dailyVelocity > 0 ? currentStock / dailyVelocity : Infinity;
  const marginRate = product.cost != null && product.price > 0 ? (product.price - product.cost) / product.price : null;
  const recent4wRevenue = revenueBetween(sales, (s) => s.productId === product.id, 0, 28, asOf);

  let stockStatus: StockStatus = "안정";
  const safety = inventory?.safetyStock ?? 0;
  if (!inventory) stockStatus = "데이터 없음";
  // 재고 0 — 팔 것이 없어 판매가 0이 된 것일 수 있다. 예전에는 최근 판매가 0이면 '안정'이었다 (품절이 판매 둔화로 읽힘, D-154)
  else if (currentStock <= 0 && (recent4wUnits > 0 || prev4wUnits > 0)) stockStatus = "품절위험";
  else if (recent4wUnits <= 0) stockStatus = "판매 없음"; // 판매속도 0 → 소진일 무한대. 예전에는 재고가 많으면 '과잉 · 약 null일분'으로 나왔다
  else if (daysOfStock <= 10) stockStatus = "품절위험";
  else if (daysOfStock <= 21) stockStatus = "부족주의";
  else if (safety > 0 && currentStock < safety) stockStatus = "부족주의"; // 안전재고 아래 — 입력 안내("이 수량 아래면 주의")대로
  else if (daysOfStock > 120 && currentStock > safety * 3) stockStatus = "과잉";

  const forecastDaily = dailyVelocity * (1 + Math.max(-0.3, Math.min(growthRate, 1)) * 0.5);
  const availableStock = currentStock + (inventory?.incomingStock ?? 0);
  const leadTimeDays = product.leadTimeDays ?? null;
  let recommendedOrder = inventory ? sixWeekOrder(forecastDaily, availableStock, plan, product.moq) : 0;
  let orderDeadline: string | null = null;
  let daysToDeadline: number | null = null;
  let planBasis: ProductMetrics["planBasis"] = "6주 예측";
  const pp = inventory ? planProduction(forecastDaily, availableStock, leadTimeDays, product.moq, plan, today) : null;
  if (pp) {
    ({ daysToDeadline, orderDeadline, recommendedOrder } = pp);
    planBasis = "생산기간 반영";
  }

  return { productId: product.id, weekly, currentStock, recent4wUnits, prev4wUnits, growthRate, newSales, historyDays, dailyVelocity, daysOfStock, marginRate, recent4wRevenue, stockStatus, recommendedOrder, forecastDaily, availableStock, leadTimeDays, orderDeadline, daysToDeadline, planBasis };
}

/** 생산기간 미입력 상품의 추천 수량 — 입고 후 판매 일수(기본 42일 = 6주) 예상 판매 − 가용 재고.
    생산 단위로 '올림' — 설정 화면 안내·생산기간 반영 식(planProduction)과 같게. 예전에는 반올림이라 부족 24개·단위 50개가 '불필요'로 나왔다 (D-154) */
export function sixWeekOrder(forecastDaily: number, availableStock: number, plan: PlanBasis = PLANNING, moq?: number | null) {
  const need = forecastDaily * plan.coverDays - availableStock;
  return need > EPS ? Math.max(moq ?? 0, ceilTo(need, plan.roundTo)) : 0; // 최소 생산수량보다 적게 추천하지 않는다 (생산기간 반영 식과 같게)
}

/** 소수 계산 오차 보정 — 9개/28일 × 28일이 27.999999999999996이 되어 D-0이 D−1로, 필요 50개가 100개로 올라가던 것 (D-154) */
const EPS = 1e-9;
const ceilTo = (value: number, unit: number) => Math.ceil(value / unit - EPS) * unit;

/** 판매 기록이 있는 기간(일) — 조건에 맞는 판매 중 가장 오래된 날부터 기준일까지 (미래 날짜 행 제외). 없으면 0 */
export function historySpan(sales: SalesRecord[], filter: (s: SalesRecord) => boolean, today: SalesAsOf): number {
  const ref = asOfRef(today);
  let first = -1;
  for (const s of sales) {
    if (!filter(s)) continue;
    const ago = daysBetween(s.saleDate, ref(s.channelId));
    if (ago > first) first = ago;
  }
  return first < 0 ? 0 : first + 1;
}
/** '최근 4주' 판매속도의 분모 — 판매 기록이 28일보다 짧으면 그 기간(최소 7일) */
export const velocityDays = (historyDays: number) => (historyDays <= 0 || historyDays >= 28 ? 28 : Math.max(7, historyDays));

/** 추천 수량 근거 글 — '6주 예측'은 입고 후 일수가 42일일 때만 맞는 말 (운영 기준값에서 바꿀 수 있다) */
export function planBasisText(basis: ProductMetrics["planBasis"], coverDays: number): string {
  if (basis !== "6주 예측") return basis;
  return `${coverDaysText(coverDays)} 예측`;
}
export const coverDaysText = (days: number) => (days % 7 === 0 ? `${days / 7}주` : `${days}일`);

/** 상품 '판매 상태' — 저장된 값이 아니라 지금 판매 기록으로 계산한다 (PASS 43, D-156).
    예전에는 등록할 때 넣은 값('신규')을 그대로 보여, 실제 상품은 계속 '신규'였고 시연 상품은 '성장' 배지 옆에 −20%가 나올 수 있었다.
    성장·부진 기준(±10%)은 대시보드 '성장 SKU'·'부진 SKU' 개수와 같다. */
export type SaleStatusNow = "성장" | "안정" | "부진" | "신규" | "판매 없음";
export function saleStatusOf(m: Pick<ProductMetrics, "growthRate" | "newSales" | "recent4wUnits">): SaleStatusNow {
  if (m.newSales) return "신규";
  if (m.recent4wUnits <= 0) return "판매 없음";
  if (m.growthRate > 0.1) return "성장";
  if (m.growthRate < -0.1) return "부진";
  return "안정";
}

/** 성장률 글 — 이전 기간 값이 없으면 숫자를 만들지 않는다 */
export function growthText(m: { growthRate: number; newSales: boolean; recent4wUnits: number; prev4wUnits: number }): string {
  if (m.newSales) return "신규";
  if (m.prev4wUnits <= 0 && m.recent4wUnits <= 0) return "-";
  return formatPct(m.growthRate);
}

/** OEM 생산기간 반영 생산 판단 (계약 별지 제1호 ②) — 상품 지표와 '조건 바꿔 보기'(scenario.ts)가 같은 식을 쓴다.
    가용 재고가 버티는 기간이 '생산기간 + 안전일수'보다 짧아지기 전에 착수해야 품절 없이 입고된다.
    착수 마감 = 버티는 기간 − (생산기간 + 안전일수), 소수점 버림. 생산기간이 없거나 판매가 없으면 null */
export function planProduction(forecastDaily: number, availableStock: number, leadTimeDays: number | null, moq: number | null | undefined, plan: PlanBasis, today: string) {
  if (!leadTimeDays || forecastDaily <= 0) return null;
  const coverDays = availableStock / forecastDaily;
  const daysToDeadline = Math.floor(coverDays - leadTimeDays - plan.safetyDays + EPS);
  const need = forecastDaily * (leadTimeDays + plan.safetyDays + plan.coverDays) - availableStock;
  return {
    coverDays,
    daysToDeadline,
    orderDeadline: addDaysISO(today, daysToDeadline),
    recommendedOrder: need > EPS ? Math.max(moq ?? 0, ceilTo(need, plan.roundTo)) : 0,
  };
}

/** "재고 부족": 재고 상태가 품절위험·부족주의인 상품 전부 — 대시보드 '재고 위험 SKU' 개수와 같다 (PASS 43, D-155).
    예전 '성장·부족'은 판매가 빠른 상품만 넣어, 재고 위험 1개인데 이 칸은 0개일 수 있었다 */
export type MatrixZone = "재고 부족" | "안정" | "느린 판매" | "과잉재고";
export function matrixZone(m: ProductMetrics): MatrixZone {
  const fast = m.growthRate > 0.1 || m.newSales || m.dailyVelocity >= 15;
  if (m.stockStatus === "품절위험" || m.stockStatus === "부족주의") return "재고 부족";
  if (m.stockStatus === "판매 없음") return "느린 판매";
  if (!fast && m.stockStatus === "과잉") return "과잉재고";
  if (!fast && m.growthRate < -0.05) return "느린 판매";
  return "안정";
}

/* ---------- 채널 ---------- */
export interface ChannelStats {
  channel: Channel;
  recentRevenue: number;
  prevRevenue: number;
  growthRate: number;
  recentUnits: number;
  profitIndex: number; // 기준 마진 68% - 평균 할인율 (Demo 규칙)
  topProductIds: string[];
  /** 이 채널의 '최근 4주' 끝 날 (채널별 입력 주기 — D-086) */
  asOf: string;
  /** 이전 4주와 비교할 수 있음 — 이전 4주 매출이 있고 판매 기록이 8주 이상. 아니면 growthRate는 0이고 화면에는 '신규'·'-' (PASS 43, D-154) */
  comparable: boolean;
}

export function computeChannelStats(channels: Channel[], sales: SalesRecord[], today: SalesAsOf): ChannelStats[] {
  const ref = asOfRef(today);
  return channels.map((channel) => {
    const f = (s: SalesRecord) => s.channelId === channel.id;
    const asOf = ref(channel.id);
    const recentRevenue = revenueBetween(sales, f, 0, 28, asOf);
    const prevRevenue = revenueBetween(sales, f, 28, 56, asOf);
    const byProduct = new Map<string, number>();
    let recentUnits = 0;
    for (const s of sales) {
      if (!f(s)) continue;
      const ago = daysBetween(s.saleDate, asOf);
      if (ago < 0 || ago >= 28) continue;
      recentUnits += s.units;
      byProduct.set(s.productId, (byProduct.get(s.productId) ?? 0) + s.revenue);
    }
    const comparable = prevRevenue > 0 && historySpan(sales, f, asOf) >= 56;
    return {
      channel,
      recentRevenue,
      prevRevenue,
      growthRate: comparable ? (recentRevenue - prevRevenue) / prevRevenue : 0,
      comparable,
      recentUnits,
      profitIndex: Math.max(0, 0.68 - channel.avgDiscountRate),
      topProductIds: [...byProduct.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id),
      asOf,
    };
  });
}

/* ---------- 고객 행동 (Customer Event Bridge) ---------- */
export const EVENT_LABEL: Record<CustomerEventType, string> = {
  view_product: "제품 조회",
  wishlist_add: "찜 추가",
  wishlist_remove: "찜 해제",
  finder_start: "Finder 시작",
  finder_complete: "Finder 완료",
  passport_save: "Passport 저장",
  recommendation_view: "추천 노출",
  outbound_purchase_click: "구매채널 이동",
};

/** 관심점수 가중치 — RULE. 전환에 가까운 행동일수록 높게 */
const INTEREST_WEIGHT: Partial<Record<CustomerEventType, number>> = {
  view_product: 0.2,
  wishlist_add: 2,
  wishlist_remove: -2,
  recommendation_view: 1,
  passport_save: 3,
  outbound_purchase_click: 2,
};
export const INTEREST_THRESHOLD = 20;
export const INTEREST_GROWTH_MIN = 0.3;

export interface ProductInterest {
  productId: string;
  recentScore: number;
  prevScore: number;
  growth: number | null;
  recentCounts: Partial<Record<CustomerEventType, number>>;
}

export interface CustomerInsight {
  recent: Record<CustomerEventType, number>;
  prev: Record<CustomerEventType, number>;
  finderSessionsRecent: number;
  passportSessionsRecent: number;
  conversionRecent: number | null;
  conversionPrev: number | null;
  productInterest: ProductInterest[];
  concerns: { concern: SkinConcern; count: number }[];
  daily: { date: string; finder: number; passport: number; wishlist: number; outbound: number }[];
  liveEvents: CustomerEvent[];
  /** 실제 발생(시연 기준값 아님) 고객 행동 — 불러온 전체 */
  liveCount: number;
  /** 그중 최근 7일 (대시보드 '최근 7일' 칸에는 이 값) */
  liveCountRecent: number;
  totalCount: number;
}

/** 고객 전환 흐름 4단계 (PASS 32, D-104) — 최근 7일 '행동 수'(사람 수 아님).
 *  rate = 앞 단계 대비(앞 단계 0이면 null), delta = 이전 7일 대비(이전 0이면 null). 첫 단계 rate는 null */
export const FUNNEL_STEPS = [
  { key: "finder_start", label: "Finder 시작" },
  { key: "finder_complete", label: "Finder 완료" },
  { key: "passport_save", label: "Passport 저장" },
  { key: "outbound_purchase_click", label: "구매채널 이동" },
] as const satisfies readonly { key: CustomerEventType; label: string }[];
export interface FunnelStep { key: CustomerEventType; label: string; n: number; prev: number; rate: number | null; delta: number | null }
export function customerFunnel(c: { recent: Partial<Record<string, number>>; prev: Partial<Record<string, number>> }): FunnelStep[] {
  const out: FunnelStep[] = [];
  FUNNEL_STEPS.forEach((f, i) => {
    const n = c.recent[f.key] ?? 0;
    const prev = c.prev[f.key] ?? 0;
    const before = i > 0 ? out[i - 1].n : 0;
    out.push({ key: f.key, label: f.label, n, prev, rate: i > 0 && before > 0 ? n / before : null, delta: prev > 0 ? (n - prev) / prev : null });
  });
  return out;
}

/** 고객 전환 흐름 '사람 수' (PASS 33, D-113) — 고객 브라우저(익명 session_id) 기준, 앞 단계를 모두 거친 사람만 다음 단계로 센다.
 *  그래서 단계마다 줄어든다(진짜 퍼널). 저장이 막혀 'anonymous'로 묶인 세션은 여러 사람이 섞이므로 제외.
 *  창은 행동 수와 같다: 최근 7일 / 그 이전 7일 */
export function funnelPeopleCounts(events: CustomerEvent[], now: number = Date.now()): { recent: Record<string, number>; prev: Record<string, number> } {
  const day = 86_400_000;
  const seen = { recent: new Map<string, Set<string>>(), prev: new Map<string, Set<string>>() };
  for (const e of events) {
    if (!e.sessionId || e.sessionId === "s-anonymous") continue;
    const age = now - Date.parse(e.createdAt);
    if (age < 0 || age >= 14 * day) continue;
    const bucket = age < 7 * day ? seen.recent : seen.prev;
    const set = bucket.get(e.eventType) ?? new Set<string>();
    set.add(e.sessionId);
    bucket.set(e.eventType, set);
  }
  const count = (m: Map<string, Set<string>>) => {
    const out: Record<string, number> = {};
    let pool: string[] | null = null;
    for (const f of FUNNEL_STEPS) {
      const has = m.get(f.key) ?? new Set<string>();
      pool = pool == null ? [...has] : pool.filter((sid: string) => has.has(sid));
      out[f.key] = pool.length;
    }
    return out;
  };
  return { recent: count(seen.recent), prev: count(seen.prev) };
}

const emptyCounts = () =>
  Object.fromEntries(Object.keys(EVENT_LABEL).map((k) => [k, 0])) as Record<CustomerEventType, number>;

function eventProductIds(e: CustomerEvent): string[] {
  if (e.productId) return [e.productId];
  const ids = (e.payload?.productIds as string[] | undefined) ?? [];
  return Array.isArray(ids) ? ids : [];
}

export function computeCustomerInsight(events: CustomerEvent[], now: number = Date.now()): CustomerInsight {
  const day = 86_400_000;
  const recent = emptyCounts();
  const prev = emptyCounts();
  const finderRecent = new Set<string>();
  const passportRecent = new Set<string>();
  const finderPrev = new Set<string>();
  const passportPrev = new Set<string>();
  const scores = new Map<string, ProductInterest>();
  const concernCount = new Map<SkinConcern, number>();
  const today = todayISO(new Date(now));
  const daily = Array.from({ length: 14 }, (_, i) => ({ date: addDaysISO(today, i - 13), finder: 0, passport: 0, wishlist: 0, outbound: 0 }));

  for (const e of events) {
    const age = now - Date.parse(e.createdAt);
    if (age < 0 || age >= 14 * day) continue;
    const isRecent = age < 7 * day;
    const counts = isRecent ? recent : prev;
    counts[e.eventType] += 1;
    if (e.eventType === "finder_complete") (isRecent ? finderRecent : finderPrev).add(e.sessionId + e.id);
    if (e.eventType === "passport_save") (isRecent ? passportRecent : passportPrev).add(e.sessionId + e.id);
    if (e.eventType === "finder_complete" && isRecent) {
      for (const c of (e.payload?.concerns as SkinConcern[] | undefined) ?? []) concernCount.set(c, (concernCount.get(c) ?? 0) + 1);
    }
    const w = INTEREST_WEIGHT[e.eventType] ?? 0;
    if (w !== 0) {
      for (const pid of eventProductIds(e)) {
        const pi = scores.get(pid) ?? { productId: pid, recentScore: 0, prevScore: 0, growth: null, recentCounts: {} };
        if (isRecent) {
          pi.recentScore += w;
          pi.recentCounts[e.eventType] = (pi.recentCounts[e.eventType] ?? 0) + 1;
        } else pi.prevScore += w;
        scores.set(pid, pi);
      }
    }
    const d = daily.find((x) => x.date === todayISO(new Date(Date.parse(e.createdAt))));
    if (d) {
      if (e.eventType === "finder_complete") d.finder += 1;
      if (e.eventType === "passport_save") d.passport += 1;
      if (e.eventType === "wishlist_add") d.wishlist += 1;
      if (e.eventType === "outbound_purchase_click") d.outbound += 1;
    }
  }
  const productInterest = [...scores.values()]
    .map((p) => ({ ...p, recentScore: Math.round(p.recentScore * 10) / 10, prevScore: Math.round(p.prevScore * 10) / 10, growth: p.prevScore > 0 ? (p.recentScore - p.prevScore) / p.prevScore : null }))
    .sort((a, b) => b.recentScore - a.recentScore);
  const live = events.filter((e) => e.origin === "live");
  const liveRecent = live.filter((e) => { const age = now - Date.parse(e.createdAt); return age >= 0 && age < 7 * day; });
  return {
    recent,
    prev,
    finderSessionsRecent: finderRecent.size,
    passportSessionsRecent: passportRecent.size,
    conversionRecent: finderRecent.size > 0 ? passportRecent.size / finderRecent.size : null,
    conversionPrev: finderPrev.size > 0 ? passportPrev.size / finderPrev.size : null,
    productInterest,
    concerns: [...concernCount.entries()].map(([concern, count]) => ({ concern, count })).sort((a, b) => b.count - a.count),
    daily,
    liveEvents: live.slice(-30).reverse(),
    liveCount: live.length,
    liveCountRecent: liveRecent.length,
    totalCount: events.length,
  };
}

/* ---------- KPI ---------- */
export interface DashboardKpis {
  revenue28: number;
  revenueGrowth: number | null;
  totalSku: number;
  growingSku: number;
  decliningSku: number;
  stockRiskSku: number;
  overStockSku: number;
  b2bExportRevenue28: number;
  b2bExportGrowth: number | null;
  salesRowCount: number;
  lastSaleDate: string | null;
}

/** channelStats: '최근 4주 매출' 합계에 넣을 채널 — 모든 채널(비활성 포함)을 넘긴다. 채널을 껐다고 이미 판 매출이 사라지지 않는다 (PASS 43, D-155).
    today: 마지막 판매일은 오늘까지의 행만 (잘못 넣은 미래 날짜 한 줄이 '최근 판매일'을 미래로 만들지 않게) */
export function computeKpis(products: Product[], metrics: Map<string, ProductMetrics>, channelStats: ChannelStats[], sales: SalesRecord[], today?: string): DashboardKpis {
  const revenue28 = sum(channelStats.map((c) => c.recentRevenue));
  const prev = sum(channelStats.map((c) => c.prevRevenue));
  const be = channelStats.filter((c) => c.channel.type === "B2B" || c.channel.type === "수출");
  const beRecent = sum(be.map((c) => c.recentRevenue));
  const bePrev = sum(be.map((c) => c.prevRevenue));
  let growing = 0, declining = 0, risk = 0, over = 0;
  for (const p of products) {
    const m = metrics.get(p.id);
    if (!m) continue;
    if (m.growthRate > 0.1) growing++;
    if (m.growthRate < -0.1) declining++;
    if (m.stockStatus === "품절위험" || m.stockStatus === "부족주의") risk++;
    if (m.stockStatus === "과잉") over++;
  }
  // 전체 매출 성장률은 판매 기록이 8주 이상 쌓인 뒤에만 — 실데이터를 넣은 첫 5주째에 '+300%'가 나오지 않게 (D-154)
  const enoughHistory = channelStats.some((c) => c.comparable);
  const last = sales.reduce<string | null>((acc, s) => ((!today || s.saleDate <= today) && (!acc || s.saleDate > acc) ? s.saleDate : acc), null);
  return {
    revenue28,
    revenueGrowth: prev > 0 && enoughHistory ? (revenue28 - prev) / prev : null,
    totalSku: products.length,
    growingSku: growing,
    decliningSku: declining,
    stockRiskSku: risk,
    overStockSku: over,
    b2bExportRevenue28: beRecent,
    b2bExportGrowth: bePrev > 0 && be.every((c) => c.comparable || c.recentRevenue + c.prevRevenue <= 0) ? (beRecent - bePrev) / bePrev : null,
    salesRowCount: sales.length,
    lastSaleDate: last,
  };
}

/* ---------- AI Product Insight (규칙 기반 문장) ---------- */
export function productInsight(m: ProductMetrics): { summary: string; evidence: string[] } {
  const g = Math.round(m.growthRate * 100);
  const days = Number.isFinite(m.daysOfStock) ? Math.round(m.daysOfStock) : null;
  let summary: string;
  if (m.stockStatus === "데이터 없음") summary = "재고 데이터가 아직 입력되지 않았습니다. 재고를 입력하면 소진일과 발주 추천이 계산됩니다.";
  else if (m.stockStatus === "판매 없음") summary = m.prev4wUnits > 0
    ? `최근 4주 판매 기록이 없습니다 (이전 4주 ${m.prev4wUnits.toLocaleString()}개). 판매가 멈춘 것인지, 입력이 빠진 것인지 확인하세요.`
    : "최근 8주 판매 기록이 없습니다. 판매를 입력하면 소진일과 생산 추천이 계산됩니다.";
  else if (m.newSales && m.stockStatus === "품절위험") summary = `최근 4주에 팔리기 시작했고, 현재 재고는 약 ${days}일분입니다. 추가 생산 확보 검토가 필요합니다.`;
  else if (m.stockStatus === "품절위험" && m.growthRate > 0.1) summary = `최근 4주 판매가 이전 4주보다 ${g}% 증가했고, 현재 재고는 약 ${days}일분입니다. 추가 생산 확보 검토가 필요합니다.`;
  else if (m.stockStatus === "과잉") summary = `판매속도 대비 재고가 약 ${days}일분으로 과잉입니다. 프로모션 또는 B2B·수출 소진 전략 검토가 필요합니다.`;
  else if (m.growthRate > 0.15) summary = `최근 4주 판매가 ${g}% 증가했습니다. 성장이 이어지면 생산 일정을 앞당길지 검토하세요.`;
  else if (m.growthRate < -0.1) summary = `최근 4주 판매가 ${Math.abs(g)}% 감소했습니다. 채널·가격·시즌 요인을 점검하세요.`;
  else summary = "판매와 재고가 안정 구간입니다. 주간 판매속도 변화를 관찰하세요.";
  return {
    summary,
    evidence: [
      `최근 4주 판매 ${m.recent4wUnits.toLocaleString()}개 (이전 4주 ${m.prev4wUnits.toLocaleString()}개, ${m.prev4wUnits > 0 ? `${g >= 0 ? "+" : ""}${g}%` : m.newSales ? "신규" : "비교할 판매 없음"})`,
      days !== null ? `재고 소진 예상 약 ${days}일 (일 평균 ${m.dailyVelocity.toFixed(1)}개)` : "판매 데이터 없음 — 소진일 계산 불가",
      m.marginRate != null ? `마진율 약 ${Math.round(m.marginRate * 100)}%` : "원가 미입력 — 마진 계산 불가",
    ],
  };
}

/* ---------- Growth Action 후보 (RULE) ---------- */
export function generateCandidates(input: {
  products: Product[];
  metrics: Map<string, ProductMetrics>;
  channelStats: ChannelStats[];
  interest: ProductInterest[];
  b2b: B2BAccount[];
  customers: CustomerProfile[];
  today: string;
  /** OEM 생산 계획 — 이미 생산중·입고예정이면 '생산 착수' 규칙을 내지 않는다 */
  production?: ProductionPlan[];
  /** 2단계: 회원 구매기록 기반 재구매 · 정산 연체 (대표·관리자 데이터 — STAFF는 빈 배열) */
  accounts?: CustomerAccount[];
  purchases?: CustomerPurchase[];
  settlements?: Settlement[];
  /** 운영 기준값 — 판단 문장에 실제 적용한 안전일수·입고 후 일수를 쓴다 */
  plan?: PlanBasis;
}): GrowthActionCandidate[] {
  const out: GrowthActionCandidate[] = [];
  const { products, metrics, channelStats, interest, b2b, customers, today, production = [], accounts = [], purchases = [], settlements = [], plan = PLANNING } = input;
  const daysText = (m: ProductMetrics) => (Number.isFinite(m.daysOfStock) ? `${Math.round(m.daysOfStock)}일` : "-");

  for (const p of products) {
    const m = metrics.get(p.id);
    if (!m || m.stockStatus === "데이터 없음") continue;
    const g = Math.round(m.growthRate * 100);
    const snap: KpiSnapshot[] = [
      { label: "재고 소진 예상", value: daysText(m) },
      { label: "현재 재고", value: `${m.currentStock.toLocaleString()}개` },
      { label: "4주 판매 성장률", value: m.newSales ? "신규 (이전 4주 판매 없음)" : m.prev4wUnits > 0 ? `${g >= 0 ? "+" : ""}${g}%` : "-" },
    ];
    const inProduction = production.some((x) => x.productId === p.id && (x.status === "생산중" || x.status === "입고예정"));
    const leadDue = m.daysToDeadline != null && !!m.orderDeadline && m.daysToDeadline <= 14 && !inProduction && m.recommendedOrder > 0;
    if (leadDue && m.daysToDeadline != null && m.orderDeadline) {
      // OEM 생산 착수 마감 — 같은 상품의 일반 재고·생산·과잉 규칙보다 구체적이므로 대신 낸다 (판매 둔화 점검은 별개 판단이라 유지)
      const d = m.daysToDeadline, lead = m.leadTimeDays!, cover = Math.round(m.availableStock / m.forecastDaily);
      out.push({
        ruleKey: `lead:${p.id}`, category: "생산", priority: d <= 0 ? "우선" : d <= 7 ? "높음" : "중간",
        title: `${p.name} OEM 생산 착수 ${d < 0 ? "(마감 지남)" : d === 0 ? "(오늘 마감)" : `D-${d}`}`,
        judgement: d < 0
          ? `생산기간 ${lead}일과 안전재고 ${plan.safetyDays}일을 감안한 착수 마감일(${m.orderDeadline})이 지났습니다. 지금 착수해도 입고 전에 재고가 부족할 수 있습니다.`
          : d === 0
          ? `생산기간 ${lead}일과 안전재고 ${plan.safetyDays}일을 감안한 착수 마감일이 오늘(${m.orderDeadline})입니다. 오늘 생산을 시작해야 품절 없이 입고됩니다.`
          : `생산기간 ${lead}일과 안전재고 ${plan.safetyDays}일을 감안하면 ${m.orderDeadline}까지 생산을 시작해야 품절 없이 입고됩니다.`,
        evidence: [
          `예측 일판매 ${m.forecastDaily.toFixed(1)}개 (최근 4주 ${m.dailyVelocity.toFixed(1)}개 × 추세 ${g >= 0 ? "+" : ""}${g}% 반영)`,
          `가용 재고 ${m.availableStock.toLocaleString()}개 (현재 + 입고예정) → 약 ${cover}일분`,
          `생산기간 ${lead}일 + 안전 ${plan.safetyDays}일`,
          `추천 생산량 ${m.recommendedOrder.toLocaleString()}개 (입고 후 ${plan.coverDays}일분${p.moq ? ` · 최소 ${p.moq.toLocaleString()}개` : ""})`,
        ],
        impact: ["품절로 인한 판매기회 손실 방지", "급한 추가 생산(긴급 비용) 방지"],
        recommendation: `${m.orderDeadline}까지 OEM 생산 약 ${m.recommendedOrder.toLocaleString()}개 착수를 검토하세요. 착수하면 생산 계획에 '생산중'으로 기록하세요.`,
        decisionMethod: "RULE", linkedProductId: p.id, href: "/ax/products?tab=production", proofType: "PRODUCTION_ADJUSTMENT",
        snapshot: [{ label: "착수 마감", value: m.orderDeadline }, { label: "가용 재고", value: `${m.availableStock.toLocaleString()}개 (${cover}일분)` }, { label: "생산기간", value: `${lead}일` }],
      });
    }
    if (!leadDue && m.stockStatus === "품절위험" && (m.growthRate > 0.1 || m.newSales)) {
      // 새로 팔리기 시작한 상품은 성장률이 없어도 재고가 바닥나면 알린다 (D-154)
      out.push({ ruleKey: `stock:${p.id}`, category: "재고", priority: "우선", title: `${p.name} 재고 확보`, judgement: m.newSales ? `새로 팔리기 시작한 상품의 재고가 약 ${daysText(m)}분만 남았습니다.` : `판매 증가로 재고가 약 ${daysText(m)}분만 남았습니다.`, evidence: [m.newSales ? `최근 4주 판매 ${m.recent4wUnits.toLocaleString()}개 (이전 4주 판매 없음)` : `최근 4주 판매 +${g}%`, `재고 소진 예상 ${daysText(m)}`, m.recommendedOrder > 0 ? `추천 발주량 ${m.recommendedOrder.toLocaleString()}개 (${planBasisText(m.planBasis, plan.coverDays)})` : `입고 예정 포함 가용 재고 ${m.availableStock.toLocaleString()}개 — 추가 발주 없이 입고 일정 확인`], impact: ["품절로 인한 판매기회 손실 방지"], recommendation: m.recommendedOrder > 0 ? `추가 생산 약 ${m.recommendedOrder.toLocaleString()}개 발주를 검토하세요.` : `입고 예정 물량이 재고가 떨어지기 전에 들어오는지 확인하세요. 추가 발주는 지금 필요하지 않습니다.`, decisionMethod: "RULE", linkedProductId: p.id, href: "/ax/products?tab=inventory", proofType: "INVENTORY_RISK_RESPONSE", snapshot: snap });
    } else if (!leadDue && m.growthRate > 0.25 && m.stockStatus !== "과잉") {
      out.push({ ruleKey: `prod:${p.id}`, category: "생산", priority: "높음", title: `${p.name} 생산량 확대 검토`, judgement: `최근 4주 판매가 ${g}% 증가했습니다.`, evidence: [`최근 4주 판매 +${g}%`, `재고 소진 예상 ${daysText(m)}`, `일 평균 ${m.dailyVelocity.toFixed(1)}개`], impact: ["품절 위험 사전 차단"], recommendation: "다음 생산수량 상향(예: 15~20%)을 OEM 일정과 함께 검토하세요.", decisionMethod: "STATISTICAL", linkedProductId: p.id, href: "/ax/products?tab=production", proofType: "PRODUCTION_ADJUSTMENT", snapshot: snap });
    } else if (!leadDue && m.stockStatus === "과잉") {
      out.push({ ruleKey: `over:${p.id}`, category: "재고", priority: "중간", title: `${p.name} 과잉재고 소진`, judgement: `판매속도 기준 재고가 약 ${daysText(m)}분입니다.`, evidence: [`재고 소진 예상 ${daysText(m)}`, `최근 4주 판매 ${g >= 0 ? "+" : ""}${g}%`], impact: ["재고 비용·현금 흐름 개선"], recommendation: "프로모션 또는 B2B·수출 채널 소진 물량 배정을 검토하세요.", decisionMethod: "RULE", linkedProductId: p.id, href: "/ax/products?tab=inventory", proofType: "INVENTORY_RISK_RESPONSE", snapshot: snap });
    } else if (m.growthRate < -0.2) {
      out.push({ ruleKey: `slow:${p.id}`, category: "채널", priority: "중간", title: `${p.name} 판매 둔화 점검`, judgement: `최근 4주 판매가 ${Math.abs(g)}% 감소했습니다.`, evidence: [`최근 4주 판매 ${g}%`, `주요 채널 ${p.mainChannelIds.length}개`], impact: ["부진 원인 조기 파악", "과잉재고 사전 방지"], recommendation: "채널별 노출·가격·시즌 요인을 점검하고 생산 계획을 보수적으로 조정하세요.", decisionMethod: "STATISTICAL", linkedProductId: p.id, href: "/ax/channels", proofType: "CHANNEL_STRATEGY", snapshot: snap });
    }
  }

  // 고객 관심 상승 — Customer Event Bridge
  for (const pi of interest) {
    const p = products.find((x) => x.id === pi.productId);
    if (!p) continue;
    const rising = pi.recentScore >= INTEREST_THRESHOLD && (pi.growth === null || pi.growth >= INTEREST_GROWTH_MIN);
    if (!rising) continue;
    const m = metrics.get(p.id);
    const growthText = pi.growth === null ? "신규" : `+${Math.round(pi.growth * 100)}%`;
    out.push({
      ruleKey: `interest:${p.id}`,
      category: "고객 관심",
      priority: m && (m.stockStatus === "품절위험" || m.stockStatus === "부족주의") ? "우선" : "높음",
      title: `${p.name} 고객 관심 상승 대응`,
      judgement: `MIRYEO AI Beauty에서 최근 7일 관심점수가 ${pi.recentScore}점 (${growthText})으로 올랐습니다.`,
      evidence: [
        `7일 관심점수 ${pi.recentScore} / 이전 7일 ${pi.prevScore}`,
        `Passport 저장 ${pi.recentCounts.passport_save ?? 0} · 찜 ${pi.recentCounts.wishlist_add ?? 0} · 구매채널 이동 ${pi.recentCounts.outbound_purchase_click ?? 0}`,
        m ? `재고 소진 예상 ${daysText(m)}` : "재고 데이터 없음",
      ],
      impact: ["고객 수요 신호를 재고·노출 판단에 반영", "Finder → 구매 전환 기회 확대"],
      recommendation: "재고 여유를 확인하고, 고객 화면 추천 노출·구매채널 안내를 강화할지 결정하세요.",
      decisionMethod: "RULE",
      linkedProductId: p.id,
      href: "/ax/customers",
      proofType: "CUSTOMER_INTEREST_RESPONSE",
      snapshot: [
        { label: "7일 관심점수", value: `${pi.recentScore}` },
        { label: "Passport 저장(7일)", value: `${pi.recentCounts.passport_save ?? 0}` },
        { label: "재고 소진 예상", value: m ? daysText(m) : "-" },
      ],
    });
  }

  for (const cs of channelStats) {
    if (cs.growthRate > 0.3 && cs.prevRevenue > 0) {
      const g = Math.round(cs.growthRate * 100);
      out.push({ ruleKey: `ch:${cs.channel.id}`, category: "채널", priority: "높음", title: `${cs.channel.name} 성장 대응`, judgement: `최근 4주 매출이 이전 4주 대비 ${g}% 증가했습니다.`, evidence: [`최근 4주 매출 +${g}%`, `평균 할인율 ${Math.round(cs.channel.avgDiscountRate * 100)}%`], impact: ["성장 채널 기회 확보"], recommendation: "해당 채널 주력 SKU의 재고 배정과 수익성을 함께 검토하세요.", decisionMethod: "STATISTICAL", href: "/ax/channels", proofType: "CHANNEL_STRATEGY", snapshot: [{ label: "4주 매출 성장률", value: `+${g}%` }] });
    }
  }

  for (const b of b2b) {
    if (!b.nextDelivery) continue;
    const d = daysBetween(today, b.nextDelivery);
    if (d >= 0 && d <= 14) {
      out.push({ ruleKey: `b2b:${b.id}`, category: "B2B", priority: d <= 5 ? "우선" : "높음", title: `${b.name} 납품 준비`, judgement: `${d}일 후 납품 예정입니다.`, evidence: [`다음 납품일 ${b.nextDelivery}`], impact: ["납기 준수"], recommendation: "납품 수량 대비 가용 재고를 확인하고 출고 일정을 확정하세요.", decisionMethod: "RULE", href: "/ax/channels?tab=b2b", proofType: "B2B_FOLLOWUP", snapshot: [{ label: "납품까지", value: `${d}일` }] });
    }
  }

  // 재구매: 회원 구매기록(사용기간 기준 예상일)이 있으면 그것을 우선, 없으면 기존 고객 목록 기준
  if (accounts.length > 0 && purchases.length > 0) {
    const productById = new Map(products.map((p) => [p.id, p]));
    const dueItems = repurchaseDue(repurchaseSchedule(purchases, productById, today));
    const consent = new Set(accounts.filter((a) => a.marketingConsent).map((a) => a.userId));
    const members = new Set(dueItems.map((i) => i.purchase.customerUserId));
    const contactable = [...members].filter((id) => consent.has(id)).length;
    if (members.size > 0) {
      out.push({ ruleKey: "repurchase-members", category: "재구매", priority: "중간", title: `재구매 시점 회원 ${members.size}명 (안내 동의 ${contactable}명)`, judgement: `구매 기록과 제품 사용기간으로 계산한 재구매 예상일이 7일 이내이거나 최근 지난 회원이 ${members.size}명입니다.`, evidence: [`대상 제품 ${dueItems.length}건`, `마케팅 수신 동의 ${contactable}명 / 미동의 ${members.size - contactable}명`, "예상일 = 구매일 + 사용기간 × 수량 (사용기간 미입력 제품은 종류별 추정)"], impact: ["재구매 전환 기회"], recommendation: "수신 동의한 회원에게만 재구매 안내를 검토하고, 미동의 회원은 마이페이지 표시로만 안내하세요.", decisionMethod: "RULE", href: "/ax/customers#members", proofType: "REPURCHASE_OUTREACH", snapshot: [{ label: "재구매 대상 회원", value: `${members.size}명` }, { label: "안내 가능(동의)", value: `${contactable}명` }] });
    }
  } else {
    const due = customers.filter((c) => c.orderCount >= 2 && c.lastOrderAt && daysBetween(c.lastOrderAt, today) >= 60);
    if (due.length > 0) {
      out.push({ ruleKey: "repurchase", category: "재구매", priority: "중간", title: `재구매 시점 고객 ${due.length}명`, judgement: `2회 이상 구매했고 마지막 주문 후 60일이 지난 고객이 ${due.length}명입니다.`, evidence: [`대상 ${due.length}명 (구매 2회+, 60일 경과)`, "기준: 구매 주기 RULE (Demo)"], impact: ["재구매 전환 기회"], recommendation: "고객 동의 범위 안에서 맞춤 루틴 안내를 검토하세요.", decisionMethod: "RULE", href: "/ax/customers", proofType: "REPURCHASE_OUTREACH", snapshot: [{ label: "재구매 대상", value: `${due.length}명` }] });
    }
  }

  // 정산: 기한 지난 미수금
  const rs = summarizeReceivables(settlements, today);
  if (rs.overdueCount > 0) {
    out.push({ ruleKey: "settlement-overdue", category: "정산", priority: rs.maxOverdueDays >= 30 ? "우선" : "높음", title: `연체 미수금 ${rs.overdueCount}건 회수`, judgement: `입금 기한이 지난 받을 돈이 ${formatKRW(rs.overdueAmount)} 있습니다 (최장 ${rs.maxOverdueDays}일 경과).`, evidence: [`연체 ${rs.overdueCount}건 · ${formatKRW(rs.overdueAmount)}`, `전체 미수금 ${formatKRW(rs.outstanding)}`], impact: ["현금 흐름 확보", "거래처 신용 관리"], recommendation: "연체 건별로 거래처에 입금 일정을 확인하고, 입금되면 정산 화면에 기록하세요.", decisionMethod: "RULE", href: "/ax/channels?tab=settlements", proofType: "SETTLEMENT_FOLLOWUP", snapshot: [{ label: "연체 미수금", value: formatKRW(rs.overdueAmount) }, { label: "연체 건수", value: `${rs.overdueCount}건` }] });
  }
  return out;
}

/* ---------- Action 정렬 / 오늘의 Mission ---------- */
const PRIORITY_ORDER = { 우선: 0, 높음: 1, 중간: 2 } as const;
const STATUS_ORDER: Record<ActionStatus, number> = { IN_PROGRESS: 0, NEW: 1, REVIEWED: 2, DONE: 3, DISMISSED: 4 };
export const OPEN_STATUSES: ActionStatus[] = ["NEW", "REVIEWED", "IN_PROGRESS"];

/** 처리 대기 일수 (PASS 32, D-107) — 새 추천·검토 완료 상태 Action이 추천된 날부터 며칠째인지(한국 날짜 기준).
 *  실행 중·완료·보류는 null. 목록에서는 ACTION_WAIT_ALERT_DAYS일 이상일 때만 'n일째 대기'로 표시 */
export const ACTION_WAIT_ALERT_DAYS = 3;
export function actionWaitDays(a: { status: ActionStatus; createdAt: string }, today: string): number | null {
  if (a.status !== "NEW" && a.status !== "REVIEWED") return null;
  const t = new Date(a.createdAt);
  if (Number.isNaN(t.getTime())) return null;
  return Math.max(0, daysBetween(todayISO(t), today));
}
export const ACTION_COOLDOWN_DAYS = 14;

export function sortActions(actions: GrowthAction[]): GrowthAction[] {
  return [...actions].sort(
    (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.createdAt.localeCompare(b.createdAt)
  );
}

export function todayMissions(actions: GrowthAction[]): GrowthAction[] {
  return [...actions]
    .filter((a) => OPEN_STATUSES.includes(a.status))
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.createdAt.localeCompare(b.createdAt))
    .slice(0, 3);
}

/** 저장되지 않은 후보 중 새로 저장해야 할 것 (열린 Action 없음 + 최근 종료 쿨다운 경과) */
export function candidatesToMaterialize(candidates: GrowthActionCandidate[], stored: GrowthAction[], now = Date.now()): GrowthActionCandidate[] {
  return candidates.filter((c) => {
    const same = stored.filter((a) => a.ruleKey === c.ruleKey);
    if (same.some((a) => OPEN_STATUSES.includes(a.status))) return false;
    return !same.some((a) => now - Date.parse(a.updatedAt) < ACTION_COOLDOWN_DAYS * 86_400_000);
  });
}

/* ---------- 포맷 ---------- */
export function formatKRW(value: number): string {
  if (Math.abs(value) >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}억 원`;
  if (Math.abs(value) >= 10_000) return `${Math.round(value / 10_000).toLocaleString()}만 원`;
  return `${value.toLocaleString()}원`;
}
export function formatPct(rate: number | null | undefined, signed = true): string {
  if (rate == null || !Number.isFinite(rate)) return "-";
  const pct = Math.round(rate * 1000) / 10;
  return `${signed && pct > 0 ? "+" : ""}${pct}%`;
}
export function formatPrice(value: number): string {
  return `₩${value.toLocaleString()}`;
}
