import type { Channel, Product, SalesRecord } from "./types";

/* 월별 매출·매출총이익 — 판매 행 기준. 이익 = 매출 − 판매수량 × 원가 (원가 입력된 제품만, 판관비 제외) */
export interface Breakdown { key: string; name: string; revenue: number; units: number; profit: number | null }
export interface MonthRow {
  month: string; // YYYY-MM
  revenue: number;
  units: number;
  /** 원가가 입력된 제품 매출 */
  costedRevenue: number;
  grossProfit: number; // costedRevenue 기준
  byChannel: Breakdown[];
  byProduct: Breakdown[];
}

export const monthKey = (iso: string) => iso.slice(0, 7);
export function recentMonths(today: string, n: number): string[] {
  const [y, m] = today.slice(0, 7).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}
export const monthLabel = (ym: string) => `${ym.slice(0, 4)}.${ym.slice(5, 7)}`;

export function monthlySummary(sales: SalesRecord[], products: Product[], channels: Channel[], today: string, n = 12): MonthRow[] {
  const productById = new Map(products.map((p) => [p.id, p]));
  const channelById = new Map(channels.map((c) => [c.id, c]));
  const months = recentMonths(today, n);
  const rows = new Map(months.map((mo) => [mo, { month: mo, revenue: 0, units: 0, costedRevenue: 0, grossProfit: 0, ch: new Map<string, Breakdown>(), pr: new Map<string, Breakdown>() }]));
  for (const s of sales) {
    // 기준일 뒤 날짜의 행(날짜를 잘못 넣은 판매 — 데이터 품질 '오늘 이후 날짜의 판매')은 세지 않는다.
    // 예전에는 '이번 달 매출'에는 들어가고 '최근 4주 매출'에서는 빠져 두 숫자가 서로 달랐다 (PASS 43, D-155)
    if (s.saleDate > today) continue;
    const r = rows.get(monthKey(s.saleDate));
    if (!r) continue;
    const p = productById.get(s.productId);
    const cost = p?.cost;
    const profit = cost != null ? s.revenue - s.units * cost : null;
    r.revenue += s.revenue;
    r.units += s.units;
    if (profit != null) { r.costedRevenue += s.revenue; r.grossProfit += profit; }
    const add = (map: Map<string, Breakdown>, key: string, name: string) => {
      const b = map.get(key) ?? { key, name, revenue: 0, units: 0, profit: 0 };
      b.revenue += s.revenue;
      b.units += s.units;
      b.profit = b.profit == null || profit == null ? null : b.profit + profit;
      map.set(key, b);
    };
    add(r.ch, s.channelId, channelById.get(s.channelId)?.name ?? "삭제된 채널");
    add(r.pr, s.productId, p?.name ?? "삭제된 상품");
  }
  return months.map((mo) => {
    const r = rows.get(mo)!;
    const sort = (m: Map<string, Breakdown>) => [...m.values()].sort((a, b) => b.revenue - a.revenue);
    return { month: mo, revenue: r.revenue, units: r.units, costedRevenue: r.costedRevenue, grossProfit: r.grossProfit, byChannel: sort(r.ch), byProduct: sort(r.pr) };
  });
}

export const marginRate = (r: { costedRevenue: number; grossProfit: number }) => (r.costedRevenue > 0 ? r.grossProfit / r.costedRevenue : null);
export const change = (cur: number, prev: number) => (prev > 0 ? (cur - prev) / prev : null);
/** 구성표 '전월 대비' (PASS 32, D-105) — 지난달 같은 채널·제품(key) 매출과 비교.
 *  null = 비교할 지난달 자료 없음(첫 달) 또는 두 달 모두 0원, "new" = 지난달 0원·이번 달 매출 있음 */
export function vsPrevMonth(r: Breakdown, prevRows: Breakdown[] | null): number | "new" | null {
  if (!prevRows) return null;
  const p = prevRows.find((x) => x.key === r.key)?.revenue ?? 0;
  if (p <= 0) return r.revenue > 0 ? "new" : null;
  return change(r.revenue, p);
}

/* 지난달 같은 기간 (PASS 33, D-112) — 진행 중인 달을 지난달 '전체'와 비교하면 줄어든 것처럼 보인다.
   이번 달 1~n일과 지난달 1~n일을 비교한다. n = 판매 기준일의 일자(마지막 판매일이 이번 달이면 그날, 아니면 오늘).
   지난달이 더 짧으면(예: 31일 vs 30일) 지난달 전체가 된다 */
export function samePeriodDay(today: string, salesAsOf: string): number {
  const asOf = salesAsOf.slice(0, 7) === today.slice(0, 7) ? salesAsOf : today;
  return Number(asOf.slice(8, 10));
}
/** 이번 달 판매가 아직 입력되지 않음(마지막 판매일이 지난달 이전) — 지난달 같은 기간과 비교하면 매달 초 '−100%'로 보이므로 비교하지 않는다 (PASS 43, D-155) */
export const noEntryThisMonth = (today: string, salesAsOf: string) => salesAsOf.slice(0, 7) < today.slice(0, 7);
export function monthUpTo(sales: SalesRecord[], products: Product[], channels: Channel[], month: string, day: number): MonthRow {
  const cut = `${month}-${String(day).padStart(2, "0")}`;
  return monthlySummary(sales.filter((s) => s.saleDate.slice(0, 7) === month && s.saleDate <= cut), products, channels, cut, 1)[0];
}
