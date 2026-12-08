import type { AxModel } from "./model";
import type { CsvRow } from "./export";
import { formatKRW, formatPct } from "./analytics";
import { addDaysISO, daysBetween, formatDateKR } from "./date";
import { monthlySummary, monthUpTo, noEntryThisMonth, samePeriodDay } from "./monthly";
import { AGING_BUCKETS, AGING_LABEL, agingOf, outstanding, overdueDays, SETTLEMENT_KIND_LABEL, SETTLEMENT_STATUS_LABEL, summarizeReceivables } from "./settlements";

/* 숫자 근거 (PASS 44, D-159) — 대시보드 핵심 숫자가 '어떻게 센 값인지'를 그 숫자를 만든 원본 행과 함께 내놓는다.
   심사·현장확인의 "이 숫자 근거가 뭡니까?"에 화면으로 답하기 위한 것. 값은 화면과 같은 계산에서 가져오고,
   rows(원본 행)를 sumColumn으로 더하면 그 값이 된다 — qa/unit44가 여러 자료로 확인한다.
   정의 문장은 PASS 43(D-154 · D-155)에서 맞춘 기준 그대로 쓴다. 기준을 바꾸면 여기 문장도 함께 바꾼다. */

export type MetricKey = "revenue28" | "b2bExport" | "monthRevenue" | "grossProfit" | "receivables" | "stockRisk";
/** 근거를 보이는 숫자 — 대시보드·월별 실적(MetricKey) + 사업화 실적 자료 (PASS 51, D-167) */
export type BasisKey = MetricKey | "bizTotal" | "bizRecent3" | "bizMargin";
/** 재무 권한(view_financials)이 있어야 보는 숫자 */
export const FINANCIAL_METRICS: MetricKey[] = ["revenue28", "b2bExport", "monthRevenue", "grossProfit", "receivables"];
export const METRIC_KEYS: MetricKey[] = ["revenue28", "b2bExport", "monthRevenue", "grossProfit", "receivables", "stockRisk"];

export interface MetricPart { label: string; valueText: string; share: number | null }
export interface MetricBasis {
  key: BasisKey;
  /** 화면에 쓰인 이름 그대로 */
  title: string;
  value: number;
  /** 화면 표시와 같은 글 */
  valueText: string;
  /** 무엇을 어떻게 셌는지 */
  definition: string[];
  /** 센 기간 */
  period: string;
  /** 구성 (큰 순서) */
  parts: MetricPart[];
  /** 주의할 점 — 기준일이 다른 채널, 원가 미입력, 비교 기준 등 */
  notes: string[];
  /** 이 숫자를 만든 원본 행 */
  rows: CsvRow[];
  /** rows에서 이 열을 더하면 value (개수를 세는 숫자는 null — 행 수가 value) */
  sumColumn: string | null;
  /** "판매 행 1,234건" */
  rowLabel: string;
  /** 자세히 보는 화면 */
  href: string;
}

const monthLastDay = (ym: string) => { const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)); return d.toISOString().slice(0, 10); };
const SOURCE: Record<string, string> = { manual: "직접 입력", csv: "파일", api: "연동", seed: "시연 기준값" };
const share = (v: number, total: number) => (total > 0 ? v / total : null);
const pctText = (s: number | null) => (s == null ? "" : ` (${Math.round(s * 100)}%)`);

function partsOf(entries: [string, number][], total: number, top = 6): MetricPart[] {
  const sorted = entries.filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
  const head = sorted.slice(0, top).map(([label, v]) => ({ label, valueText: formatKRW(v), share: share(v, total) }));
  const rest = sorted.slice(top).reduce((a, [, v]) => a + v, 0);
  return rest !== 0 ? [...head, { label: `그 밖 ${sorted.length - top}곳`, valueText: formatKRW(rest), share: share(rest, total) }] : head;
}

/** 최근 4주(채널별 기준일에서 거꾸로 28일)에 든 판매 행 — 등록된 채널의 행만(대시보드 합계와 같은 범위) */
function recentSales(m: AxModel, onlyTypes?: string[]) {
  const ch = new Map(m.snapshot.channels.map((c) => [c.id, c]));
  return m.snapshot.sales.filter((s) => {
    const c = ch.get(s.channelId);
    if (!c || (onlyTypes && !onlyTypes.includes(c.type))) return false;
    const ago = daysBetween(s.saleDate, m.asOfFor(s.channelId));
    return ago >= 0 && ago < 28;
  });
}

function salesRows(m: AxModel, sales: AxModel["snapshot"]["sales"]): CsvRow[] {
  const ch = new Map(m.snapshot.channels.map((c) => [c.id, c.name]));
  return [...sales]
    .sort((a, b) => a.saleDate.localeCompare(b.saleDate))
    .map((s) => ({ 판매일: s.saleDate, 채널: ch.get(s.channelId) ?? "삭제된 채널", SKU: m.productById.get(s.productId)?.sku ?? "", 상품: m.productById.get(s.productId)?.name ?? "삭제된 상품", 수량: s.units, 매출: s.revenue, 입력: SOURCE[s.source] ?? s.source }));
}

function fourWeek(m: AxModel, key: "revenue28" | "b2bExport"): MetricBasis {
  const be = key === "b2bExport";
  const sales = recentSales(m, be ? ["B2B", "수출"] : undefined);
  const value = be ? m.kpis.b2bExportRevenue28 : m.kpis.revenue28;
  const growth = be ? m.kpis.b2bExportGrowth : m.kpis.revenueGrowth;
  const byCh = new Map<string, number>();
  const names = new Map(m.snapshot.channels.map((c) => [c.id, c.name + (c.active ? "" : " (사용 안 함)")]));
  for (const s of sales) byCh.set(names.get(s.channelId) ?? s.channelId, (byCh.get(names.get(s.channelId) ?? s.channelId) ?? 0) + s.revenue);
  // 기준일이 조직 기준일과 다른 채널 (주·월 단위로 올리는 채널)
  const other = m.snapshot.channels.filter((c) => (!be || c.type === "B2B" || c.type === "수출") && m.asOfFor(c.id) !== m.salesAsOf).map((c) => `${c.name} ${formatDateKR(m.asOfFor(c.id))}까지`);
  const notes = [
    growth != null ? `이전 4주 대비 ${formatPct(growth)} — 바로 앞 28일의 같은 합계와 비교합니다.` : value > 0 ? "이전 4주와의 비교는 판매 기록이 8주 이상 쌓인 뒤에 표시합니다." : "",
    other.length ? `입력 주기가 다른 채널은 각자 마지막 입력일까지 28일을 셉니다: ${other.join(" · ")}.` : "",
    m.salesAsOf < m.today ? `오늘(${formatDateKR(m.today)}) 판매가 아직 없어 ${formatDateKR(m.salesAsOf)}까지로 셉니다.` : "",
    !be && m.snapshot.channels.some((c) => !c.active && [...byCh.keys()].includes(`${c.name} (사용 안 함)`)) ? "사용하지 않는 채널에서 이미 판 매출도 포함합니다." : "",
  ].filter(Boolean);
  return {
    key,
    title: be ? "B2B·수출 (최근 4주)" : "매출 (최근 4주)",
    value,
    valueText: formatKRW(value),
    definition: [
      be ? "채널 유형이 B2B 또는 수출인 채널의 판매 기록에서, 최근 4주(28일)에 든 행의 매출을 모두 더한 값입니다." : "판매 기록에서 최근 4주(28일)에 든 행의 매출을 모두 더한 값입니다.",
      "'최근 4주'의 끝은 마지막 판매일입니다. 날짜가 오늘 이후로 들어간 행은 세지 않습니다.",
    ],
    period: `${formatDateKR(addDaysISO(m.salesAsOf, -27))} ~ ${formatDateKR(m.salesAsOf)}`,
    parts: partsOf([...byCh.entries()], value),
    notes,
    rows: salesRows(m, sales),
    sumColumn: "매출",
    rowLabel: `판매 행 ${sales.length.toLocaleString()}건`,
    href: be ? "/ax/channels?tab=b2b" : "/ax/channels",
  };
}

/** month: 'YYYY-MM' — 없으면 이번 달. 월별 실적 화면은 고른 달을 넘긴다 (PASS 46, R-48) */
function thisMonth(m: AxModel, key: "monthRevenue" | "grossProfit", month?: string): MetricBasis {
  const s = m.snapshot;
  const curMonth = m.today.slice(0, 7);
  const target = month && month <= curMonth ? month : curMonth;
  const isCur = target === curMonth;
  const endOfTarget = isCur ? m.today : monthLastDay(target);
  const [prev, cur] = monthlySummary(s.sales, s.products, s.channels, endOfTarget, 2);
  const sales = s.sales.filter((x) => x.saleDate.slice(0, 7) === cur.month && x.saleDate <= m.today);
  const noEntry = isCur && noEntryThisMonth(m.today, m.salesAsOf);
  const day = isCur ? samePeriodDay(m.today, m.salesAsOf) : Number(endOfTarget.slice(8, 10));
  const sp = isCur ? monthUpTo(s.sales, s.products, s.channels, prev.month, day) : prev;
  const ym = `${cur.month.slice(0, 4)}.${cur.month.slice(5, 7)}`;
  const period = noEntry ? `${formatDateKR(`${cur.month}-01`)} ~ (이번 달 판매 입력 전)` : `${formatDateKR(`${cur.month}-01`)} ~ ${formatDateKR(`${cur.month}-${String(day).padStart(2, "0")}`)}`;
  const ch = new Map(s.channels.map((c) => [c.id, c.name]));
  const compareNote = noEntry ? "이번 달 판매가 아직 입력되지 않아 지난달과 비교하지 않습니다."
    : !isCur ? `증감은 그 전달(${prev.month.replace("-", ".")}) 전체 매출 ${formatKRW(prev.revenue)}과 비교합니다.` : null;
  if (key === "monthRevenue") {
    const byCh = new Map<string, number>();
    for (const x of sales) byCh.set(ch.get(x.channelId) ?? "삭제된 채널", (byCh.get(ch.get(x.channelId) ?? "삭제된 채널") ?? 0) + x.revenue);
    return {
      key, title: isCur ? "이번 달 매출" : `${ym} 매출`, value: cur.revenue, valueText: formatKRW(cur.revenue),
      definition: [`판매일이 ${isCur ? "이번 달" : ym}인 판매 기록의 매출을 모두 더한 값입니다.`, "날짜가 오늘 이후로 들어간 행은 세지 않습니다."],
      period,
      parts: partsOf([...byCh.entries()], cur.revenue),
      notes: [compareNote ? compareNote : `증감은 지난달 같은 기간(1~${day}일) 매출 ${formatKRW(sp.revenue)}과 비교합니다. 지난달 전체와 비교하면 월초에는 늘 줄어든 것처럼 보이기 때문입니다.`],
      rows: salesRows(m, sales), sumColumn: "매출", rowLabel: `판매 행 ${sales.length.toLocaleString()}건`, href: "/ax/monthly",
    };
  }
  // 매출총이익 = 매출 − 수량 × 원가 (원가가 입력된 제품만)
  const rows: CsvRow[] = [...sales].sort((a, b) => a.saleDate.localeCompare(b.saleDate)).map((x) => {
    const p = m.productById.get(x.productId);
    const cost = p?.cost ?? null;
    return { 판매일: x.saleDate, 채널: ch.get(x.channelId) ?? "삭제된 채널", SKU: p?.sku ?? "", 상품: p?.name ?? "삭제된 상품", 수량: x.units, 매출: x.revenue, "원가(개당)": cost, 매출총이익: cost != null ? x.revenue - x.units * cost : null };
  });
  const uncosted = cur.revenue - cur.costedRevenue;
  return {
    key, title: isCur ? "매출총이익 (이번 달)" : `매출총이익 (${ym})`, value: cur.grossProfit, valueText: formatKRW(cur.grossProfit),
    definition: [`${isCur ? "이번 달" : ym} 판매 기록마다 '매출 − 수량 × 원가'를 구해 더한 값입니다.`, "원가가 입력된 제품의 판매만 셉니다. 배송비·수수료·인건비 같은 판매관리비는 빼지 않습니다."],
    period,
    parts: cur.revenue <= 0 ? [] : [
      { label: "원가 입력 제품 매출", valueText: formatKRW(cur.costedRevenue), share: share(cur.costedRevenue, cur.revenue) },
      { label: "그 원가 (수량 × 원가)", valueText: formatKRW(cur.costedRevenue - cur.grossProfit), share: null },
      ...(uncosted > 0 ? [{ label: "원가 미입력 제품 매출 (이익 계산에서 제외)", valueText: formatKRW(uncosted), share: share(uncosted, cur.revenue) }] : []),
    ],
    notes: [
      cur.costedRevenue > 0 ? `이익률 ${Math.round((cur.grossProfit / cur.costedRevenue) * 1000) / 10}% = 매출총이익 ÷ 원가 입력 제품 매출.` : "원가가 입력된 제품의 판매가 없어 이익을 계산하지 못합니다.",
      uncosted > 0 ? "원가가 없는 제품이 있어 실제 이익은 이 값과 다를 수 있습니다. 데이터 관리 > 상품에서 원가를 넣으면 포함됩니다." : "",
    ].filter(Boolean),
    rows, sumColumn: "매출총이익", rowLabel: `판매 행 ${sales.length.toLocaleString()}건 (원가 입력 ${rows.filter((r) => r["매출총이익"] != null).length.toLocaleString()}건)`, href: "/ax/monthly",
  };
}

function receivables(m: AxModel): MetricBasis {
  const rs = summarizeReceivables(m.snapshot.settlements, m.today);
  const open = m.snapshot.settlements.filter((x) => outstanding(x) > 0).sort((a, b) => overdueDays(b, m.today) - overdueDays(a, m.today) || outstanding(b) - outstanding(a));
  const by = new Map<string, number>();
  for (const x of open) { const b = agingOf(x, m.today); if (b) by.set(b, (by.get(b) ?? 0) + outstanding(x)); }
  return {
    key: "receivables", title: "받을 돈 (미수금)", value: rs.outstanding, valueText: formatKRW(rs.outstanding),
    definition: ["청구·정산 기록마다 '청구액 − 입금액'을 구해 더한 값입니다.", "완납·취소된 건은 빼고, 부분 입금은 남은 금액만 셉니다."],
    period: `${formatDateKR(m.today)} 현재`,
    parts: AGING_BUCKETS.filter((b) => (by.get(b) ?? 0) > 0).map((b) => ({ label: AGING_LABEL[b], valueText: formatKRW(by.get(b) ?? 0), share: share(by.get(b) ?? 0, rs.outstanding) })),
    notes: [rs.overdueCount > 0 ? `연체 ${rs.overdueCount}건 ${formatKRW(rs.overdueAmount)} — 입금 기한이 지난 건입니다. 기한이 오늘이면 연체로 세지 않습니다.` : "입금 기한이 지난 건이 없습니다.", open.some((x) => !x.dueOn) ? "입금 기한이 없는 건은 '기한 전'으로 셉니다." : ""].filter(Boolean),
    rows: open.map((x) => ({ 거래처: x.counterparty, 구분: SETTLEMENT_KIND_LABEL[x.kind], 청구일: x.issuedOn, "입금 기한": x.dueOn ?? "", 청구액: x.amount, 입금액: x.paidAmount, "남은 금액": outstanding(x), 상태: SETTLEMENT_STATUS_LABEL[x.status], "연체 일수": overdueDays(x, m.today) })),
    sumColumn: "남은 금액", rowLabel: `청구·정산 ${open.length.toLocaleString()}건`, href: "/ax/channels?tab=settlements",
  };
}

function stockRisk(m: AxModel): MetricBasis {
  const list = m.snapshot.products.map((p) => ({ p, mm: m.metrics.get(p.id)!, inv: m.snapshot.inventory.find((i) => i.productId === p.id) })).filter((x) => x.mm && (x.mm.stockStatus === "품절위험" || x.mm.stockStatus === "부족주의")).sort((a, b) => a.mm.daysOfStock - b.mm.daysOfStock);
  const count = (st: string) => list.filter((x) => x.mm.stockStatus === st).length;
  return {
    key: "stockRisk", title: "재고 위험 SKU", value: m.kpis.stockRiskSku, valueText: `${m.kpis.stockRiskSku}개`,
    definition: [
      "재고 상태가 '품절위험' 또는 '부족주의'인 상품 수입니다.",
      "품절위험: 지금 재고가 최근 4주 판매속도로 10일분 이하이거나, 팔리던 상품의 재고가 0. 부족주의: 21일분 이하이거나 안전재고 아래.",
      "판매속도 = 최근 4주 판매 수량 ÷ 28일. 판매를 시작한 지 4주가 안 된 상품은 실제로 판 기간(최소 7일)으로 나눕니다. 입고 예정 수량은 넣지 않습니다.",
    ],
    period: `재고 ${formatDateKR(m.today)} 현재 · 판매속도 ${formatDateKR(addDaysISO(m.salesAsOf, -27))} ~ ${formatDateKR(m.salesAsOf)}`,
    parts: [["품절위험", count("품절위험")], ["부족주의", count("부족주의")]].filter(([, n]) => (n as number) > 0).map(([label, n]) => ({ label: label as string, valueText: `${n}개`, share: share(n as number, list.length) })),
    notes: [m.kpis.overStockSku > 0 ? `'과잉' ${m.kpis.overStockSku}개와 '판매 없음' 상품은 이 숫자에 넣지 않습니다.` : "", list.some((x) => (x.inv?.incomingStock ?? 0) > 0) ? "입고 예정이 있는 상품은 생산 착수 일정에서 가용 재고(현재 + 입고 예정) 기준으로 다시 봅니다." : ""].filter(Boolean),
    rows: list.map(({ p, mm, inv }) => ({ SKU: p.sku, 상품: p.name, "현재 재고": mm.currentStock, 안전재고: inv?.safetyStock ?? 0, "입고 예정": inv?.incomingStock ?? 0, "최근 4주 판매": mm.recent4wUnits, "일 평균 판매": Math.round(mm.dailyVelocity * 10) / 10, "버티는 일수": Number.isFinite(mm.daysOfStock) ? Math.round(mm.daysOfStock * 10) / 10 : null, 상태: mm.stockStatus })),
    sumColumn: null, rowLabel: `상품 ${list.length.toLocaleString()}개`, href: "/ax/products?tab=inventory&status=%EC%9C%84%ED%97%98",
  };
}

/** month: 이번 달·매출총이익을 다른 달로 볼 때 'YYYY-MM' (월별 실적 화면) */
export function buildMetricBasis(m: AxModel, key: MetricKey, month?: string): MetricBasis {
  switch (key) {
    case "revenue28": case "b2bExport": return fourWeek(m, key);
    case "monthRevenue": case "grossProfit": return thisMonth(m, key, month);
    case "receivables": return receivables(m);
    case "stockRisk": return stockRisk(m);
  }
}

/** rows를 sumColumn으로 더한 값 (개수 숫자는 행 수) — 화면의 값과 같아야 한다 */
export function basisRowTotal(b: MetricBasis): number {
  if (!b.sumColumn) return b.rows.length;
  return b.rows.reduce((a, r) => a + (typeof r[b.sumColumn!] === "number" ? (r[b.sumColumn!] as number) : 0), 0);
}

/** 복사·인쇄용 한 덩어리 글 */
export function basisText(b: MetricBasis, opts: { demo: boolean }): string {
  return [
    `${opts.demo ? "[DEMO 데이터 — 실제 실적 아님] " : ""}${b.title}: ${b.valueText}`,
    `기간: ${b.period}`,
    ...b.definition.map((d) => `- ${d}`),
    ...(b.parts.length ? ["구성:", ...b.parts.map((p) => `  ${p.label} ${p.valueText}${pctText(p.share)}`)] : []),
    ...b.notes.map((n) => `※ ${n}`),
    `원본: ${b.rowLabel}`,
  ].join("\n");
}
