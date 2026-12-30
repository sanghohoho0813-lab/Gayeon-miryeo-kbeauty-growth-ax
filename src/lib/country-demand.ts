/* 국가별 수요 → 생산 판정 (PASS 60, D-178)
   나라별 확정 선주문·문의를 상품마다 모아, 납기 때 쓸 수 있는 재고와 맞대고 부족분을 OEM 조건(생산기간·최소수량·생산 단위)으로 판정한다.

   납기 때 쓸 수 있는 재고 = 지금 재고 + 입고 예정 − 그때까지 평소 판매 예상 − 안전재고 일수만큼의 판매
     · 평소 판매 예상 = 예측 일판매 × 납기까지 일수 (생산 착수 일정과 같은 예측 일판매)
     · 안전재고 일수 = 운영 기준값 '안전일수' (생산 착수 일정과 같은 값)
   주문 순서: 확정 선주문이 먼저(납기 빠른 순), 문의는 그 뒤 — 문의가 확정 주문의 재고를 가져가지 않는다.
   판정:
     재고로 충족(STOCK) — 납기 때 남는 재고로 채움
     생산 추천(PRODUCE) — 확정 주문이 부족하고, 납기까지 생산기간이 남음 → 착수 마감 = 납기 − 생산기간
     납기 불가(LATE)   — 확정 주문이 부족한데 납기까지 생산기간보다 짧음 (지금 만들어도 늦음) → 납기 협의
     보류(HOLD)        — 납기 미입력 · 생산기간 미입력 · 문의 단계(확정 전)
   추천 생산량 = 생산 추천 줄의 부족분 합을 생산 단위로 올리고, 최소수량보다 적게 추천하지 않는다 (초과분을 함께 표시).
   계산에 넣지 않는 것: 가격·원가·마진, 나라별 상품 적합도, 문의가 확정될 확률(가중치) — 실제 자료로 검증한 뒤 정한다.
   숫자를 지어내지 않는다: 자료가 없으면 '보류'와 이유를 낸다. */
import type { DemandKind, DemandSignal } from "./types";
import { addDaysISO, daysBetween } from "./date";

export type DemandVerdict = "STOCK" | "PRODUCE" | "LATE" | "HOLD";
export const VERDICT_LABEL: Record<DemandVerdict, string> = { STOCK: "재고로 충족", PRODUCE: "생산 추천", LATE: "납기 불가", HOLD: "보류" };
export const KIND_LABEL: Record<DemandKind, string> = { PREORDER: "확정 선주문", INQUIRY: "문의·예상" };

export interface DemandProductInfo {
  id: string;
  name: string;
  sku: string;
  leadTimeDays?: number | null;
  moq?: number | null;
}

export interface DemandInput {
  signals: DemandSignal[];
  products: DemandProductInfo[];
  /** 지금 재고 + 입고 예정 (상품 지표 availableStock과 같은 값) */
  available: (productId: string) => number;
  /** 예측 일판매 (상품 지표 forecastDaily와 같은 값) */
  forecastDaily: (productId: string) => number;
  /** 생산 착수 일정의 평소 판매용 추천 (같이 보여 주기만 한다 — 합치지 않는다) */
  regular?: (productId: string) => { recommendedOrder: number; orderDeadline: string | null } | null;
  plan: { safetyDays: number; roundTo: number };
  today: string;
}

export interface DemandRow {
  signal: DemandSignal;
  verdict: DemandVerdict;
  /** 이 줄에서 재고로 채우지 못한 수량 */
  shortage: number;
  /** 이 줄에 쓸 수 있었던 재고 (앞선 주문이 쓴 뒤) — 납기 미입력이면 null */
  stockForRow: number | null;
  daysToDue: number | null;
  /** 생산 착수 마감 (생산 추천만) */
  startBy: string | null;
  reason: string;
}

export interface ProductDemand {
  product: DemandProductInfo;
  rows: DemandRow[];
  confirmedQty: number;
  inquiryQty: number;
  /** 생산 추천 줄의 부족분 합 */
  shortConfirmed: number;
  /** 납기 불가 줄의 부족분 합 (지금 만들어도 늦음 — 납기 협의) */
  shortLate: number;
  /** 문의 줄 중 생산기간 안에 만들 수 있는 부족분 합 */
  shortInquiry: number;
  recommended: number;
  /** 추천 − 부족분 (최소수량·생산 단위 때문에 더 만드는 수량) */
  excess: number;
  recommendedWithInquiry: number;
  startBy: string | null;
  regular: { recommendedOrder: number; orderDeadline: string | null } | null;
  verdict: DemandVerdict;
}

export interface CountryDemand {
  country: string;
  confirmedQty: number;
  inquiryQty: number;
  counts: Record<DemandVerdict, number>;
  productIds: string[];
}

export interface DemandPlan {
  rows: DemandRow[];
  products: ProductDemand[];
  countries: CountryDemand[];
  counts: Record<DemandVerdict, number>;
}

const EPS = 1e-9;
const ceilTo = (v: number, unit: number) => Math.ceil(v / Math.max(1, unit) - EPS) * Math.max(1, unit);
const n0 = (v: number) => Math.max(0, Math.round(v));
const zero = (): Record<DemandVerdict, number> => ({ STOCK: 0, PRODUCE: 0, LATE: 0, HOLD: 0 });
const md = (iso: string) => `${iso.slice(5, 7)}.${iso.slice(8, 10)}`;

/** 판정 우선순위 — 상품·나라 머리에는 가장 급한 것 */
const RANK: Record<DemandVerdict, number> = { PRODUCE: 0, LATE: 1, HOLD: 2, STOCK: 3 };

export function recommendQty(short: number, moq: number | null | undefined, roundTo: number): number {
  return short > EPS ? Math.max(moq ?? 0, ceilTo(short, roundTo)) : 0;
}

export function planCountryDemand(input: DemandInput): DemandPlan {
  const { today, plan } = input;
  const open = input.signals.filter((s) => s.status === "OPEN" && s.quantity > 0);
  const byProduct = new Map<string, DemandSignal[]>();
  for (const s of open) byProduct.set(s.productId, [...(byProduct.get(s.productId) ?? []), s]);

  const products: ProductDemand[] = [];
  const rows: DemandRow[] = [];
  for (const [pid, list] of byProduct) {
    const product = input.products.find((p) => p.id === pid);
    if (!product) continue; // 지워진 상품의 수요는 계산하지 않는다
    const lead = product.leadTimeDays ?? null;
    const daily = Math.max(0, input.forecastDaily(pid) || 0);
    const avail = Math.max(0, input.available(pid) || 0);
    // 납기 때 쓸 수 있는 재고 (앞선 주문을 빼기 전)
    const supplyAt = (days: number) => Math.max(0, avail - daily * (Math.max(0, days) + plan.safetyDays));
    const order = [...list].sort((a, b) =>
      (a.kind === b.kind ? 0 : a.kind === "PREORDER" ? -1 : 1) ||
      (a.dueOn && b.dueOn ? a.dueOn.localeCompare(b.dueOn) : a.dueOn ? -1 : b.dueOn ? 1 : 0) ||
      a.createdAt.localeCompare(b.createdAt));
    let used = 0;
    const mine: DemandRow[] = [];
    for (const s of order) {
      if (!s.dueOn) {
        mine.push({ signal: s, verdict: "HOLD", shortage: 0, stockForRow: null, daysToDue: null, startBy: null, reason: "납기 미입력 — 납기를 넣으면 판정합니다" });
        continue;
      }
      const d = daysBetween(today, s.dueOn);
      const left = Math.max(0, supplyAt(d) - used);
      const fromStock = Math.min(s.quantity, left);
      const short = n0(s.quantity - fromStock);
      used += fromStock;
      const base = { signal: s, shortage: short, stockForRow: n0(left), daysToDue: d };
      if (short === 0) {
        mine.push({ ...base, verdict: "STOCK", startBy: null, reason: `납기 ${md(s.dueOn)}까지 남는 재고로 충족 (쓸 수 있는 재고 약 ${n0(left).toLocaleString()}개)` });
      } else if (s.kind === "INQUIRY") {
        mine.push({ ...base, verdict: "HOLD", startBy: null, reason: `문의 단계 — 확정되면 ${short.toLocaleString()}개 부족` });
      } else if (lead == null) {
        mine.push({ ...base, verdict: "HOLD", startBy: null, reason: `생산기간 미입력 — ${short.toLocaleString()}개 부족` });
      } else if (d < lead) {
        mine.push({ ...base, verdict: "LATE", startBy: null, reason: d < 0 ? `납기 지남 — ${short.toLocaleString()}개 부족, 납기 협의 필요` : `납기까지 ${d}일 · 생산기간 ${lead}일 — 지금 만들어도 늦음 (${short.toLocaleString()}개 부족), 납기 협의 필요` });
      } else {
        const startBy = addDaysISO(s.dueOn, -lead);
        mine.push({ ...base, verdict: "PRODUCE", startBy, reason: `${short.toLocaleString()}개 부족 — ${md(startBy)}까지 생산 착수 (생산기간 ${lead}일)` });
      }
    }
    const sumBy = (f: (r: DemandRow) => boolean) => mine.filter(f).reduce((a, r) => a + r.shortage, 0);
    const shortConfirmed = sumBy((r) => r.verdict === "PRODUCE");
    const shortLate = sumBy((r) => r.verdict === "LATE");
    const shortInquiry = sumBy((r) => r.signal.kind === "INQUIRY" && r.shortage > 0 && lead != null && r.daysToDue != null && r.daysToDue >= lead);
    const recommended = recommendQty(shortConfirmed, product.moq, plan.roundTo);
    const starts = mine.filter((r) => r.startBy).map((r) => r.startBy!).sort();
    products.push({
      product, rows: mine,
      confirmedQty: list.filter((s) => s.kind === "PREORDER").reduce((a, s) => a + s.quantity, 0),
      inquiryQty: list.filter((s) => s.kind === "INQUIRY").reduce((a, s) => a + s.quantity, 0),
      shortConfirmed, shortLate, shortInquiry,
      recommended, excess: recommended - shortConfirmed,
      recommendedWithInquiry: recommendQty(shortConfirmed + shortInquiry, product.moq, plan.roundTo),
      startBy: starts[0] ?? null,
      regular: input.regular?.(pid) ?? null,
      verdict: [...mine].sort((a, b) => RANK[a.verdict] - RANK[b.verdict])[0]?.verdict ?? "STOCK",
    });
    rows.push(...mine);
  }
  products.sort((a, b) => RANK[a.verdict] - RANK[b.verdict] || (a.startBy ?? "9999").localeCompare(b.startBy ?? "9999") || a.product.name.localeCompare(b.product.name, "ko"));

  const cmap = new Map<string, CountryDemand>();
  const counts = zero();
  for (const r of rows) {
    const s = r.signal;
    const c = cmap.get(s.country) ?? { country: s.country, confirmedQty: 0, inquiryQty: 0, counts: zero(), productIds: [] };
    if (s.kind === "PREORDER") c.confirmedQty += s.quantity; else c.inquiryQty += s.quantity;
    c.counts[r.verdict]++;
    if (!c.productIds.includes(s.productId)) c.productIds.push(s.productId);
    cmap.set(s.country, c);
    counts[r.verdict]++;
  }
  const countries = [...cmap.values()].sort((a, b) => b.confirmedQty - a.confirmedQty || a.country.localeCompare(b.country, "ko"));
  return { rows, products, countries, counts };
}

/** 입력 확인 — 화면 입력칸과 백업 가져오기가 같은 규칙을 쓴다 */
export function validateDemand(d: { country: string; productId: string; quantity: number; dueOn: string | null }): string | null {
  if (!d.country.trim()) return "국가를 입력하세요";
  if (d.country.trim().length > 40) return "국가 이름은 40자까지";
  if (!d.productId) return "상품을 고르세요";
  if (!Number.isInteger(d.quantity) || d.quantity <= 0 || d.quantity > 10_000_000) return "수량은 1 이상 정수";
  if (d.dueOn != null && !/^\d{4}-\d{2}-\d{2}$/.test(d.dueOn)) return "납기는 YYYY-MM-DD";
  return null;
}
