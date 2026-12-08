import type { DataSnapshot } from "./data/source";
import type { CsvRow } from "./export";
import type { SalesRecord } from "./types";
import { formatPrice } from "./analytics";
import { formatDateKR } from "./date";
import { businessScope, buildBusinessReport, type ReportPeriod } from "./business-report";
import type { MetricBasis } from "./metric-basis";

/* 사업화 실적 자료 숫자 근거 (PASS 51, D-167, R-48) — 신청서에 옮겨 적는 숫자 3개가 어떤 판매 행을 어떻게 센 값인지.
   같은 계산(buildBusinessReport)의 값을 그대로 쓰고, 원본 행은 같은 범위(businessScope · 기간 · 기준일 뒤 제외)로 뽑는다.
   원본 행 CSV를 더하면 화면의 값이 나온다(이익률은 매출총이익 합 ÷ 매출 합). */

const SOURCE: Record<SalesRecord["source"], string> = { manual: "직접 입력", csv: "파일", api: "연동", seed: "시연 자료" };
const pctText = (v: number | null, signed = false) => (v == null ? "—" : `${signed && v > 0 ? "+" : ""}${Math.round(v * 1000) / 10}%`);
const ym = (m: string) => m.replace("-", ".");

export function buildBusinessBasis(s0: DataSnapshot, today: string, live: boolean, period: ReportPeriod): MetricBasis[] {
  const r = buildBusinessReport(s0, today, live, period);
  const s = businessScope(s0, live);
  const prod = new Map(s.products.map((p) => [p.id, p]));
  const ch = new Map(s.channels.map((c) => [c.id, c]));
  const inPeriod = s.sales.filter((x) => x.saleDate >= r.from && x.saleDate <= r.to).sort((a, b) => a.saleDate.localeCompare(b.saleDate) || a.id.localeCompare(b.id));
  const row = (x: SalesRecord): CsvRow => ({ 판매일: x.saleDate, 상품: prod.get(x.productId)?.name ?? "삭제된 상품", SKU: prod.get(x.productId)?.sku ?? "", 채널: ch.get(x.channelId)?.name ?? "삭제된 채널", 수량: x.units, 매출: x.revenue, 입력: SOURCE[x.source] });
  const scopeNote = live ? "Demo 표시 상품과 시연용 판매는 뺐습니다." : "DEMO 자료 그대로입니다 — 실제 실적이 아닙니다.";
  const common = [
    ...(r.notLoadedBefore ? [`${formatDateKR(r.notLoadedBefore)} 앞의 판매는 불러오지 않았습니다 — 그 앞 달은 0이 아니라 '불러오지 않음'입니다.`] : []),
    "기준일 뒤 날짜로 입력된 판매(데이터 품질 오류)는 세지 않습니다.",
  ];

  // 1. 기간 매출
  const total: MetricBasis = {
    key: "bizTotal", title: `기간 매출 (${r.periodLabel})`, value: r.sales.total, valueText: formatPrice(r.sales.total),
    definition: ["판매 기록(직접 입력·파일·연동)의 매출을 판매일이 기간 안인 것만 더한 값입니다.", scopeNote],
    period: `${formatDateKR(r.from)} ~ ${formatDateKR(r.to)}`,
    parts: r.channels.byType.map((t) => ({ label: `${t.type} 채널`, valueText: formatPrice(t.revenue), share: t.share })),
    notes: [...common, ...(r.sales.partialMonth ? [`${ym(r.sales.partialMonth)}은 진행 중인 달이라 기준일까지만 들어 있습니다.`] : [])],
    rows: inPeriod.map(row), sumColumn: "매출", rowLabel: `판매 행 ${inPeriod.length.toLocaleString()}건`, href: "/ax/monthly",
  };

  // 2. 최근 완료 3개월 — 진행 중인 달 제외
  const complete = r.sales.monthly.filter((x) => x.month !== r.sales.partialMonth);
  const recentMonths = complete.slice(-3).map((x) => x.month);
  const recentRows = inPeriod.filter((x) => recentMonths.includes(x.saleDate.slice(0, 7)));
  const recent: MetricBasis = {
    key: "bizRecent3", title: `최근 완료 3개월 (${r.sales.recentLabel})`, value: r.sales.recent3, valueText: formatPrice(r.sales.recent3),
    definition: ["진행 중인 이번 달을 뺀, 끝난 달 중 최근 3개월의 매출 합입니다.", "비교는 그 앞 3개월입니다 — 기간 안에 끝난 달이 6개 이상일 때만 비교합니다."],
    period: recentMonths.length ? `${ym(recentMonths[0])} ~ ${ym(recentMonths[recentMonths.length - 1])}` : "-",
    parts: complete.slice(-3).map((x) => ({ label: ym(x.month), valueText: formatPrice(x.revenue), share: r.sales.recent3 > 0 ? x.revenue / r.sales.recent3 : null })),
    notes: [
      r.sales.prev3 == null ? "기간 안에 끝난 달이 6개가 안 돼 직전 3개월과 비교하지 않습니다." : `직전 3개월(${complete.slice(-6, -3).map((x) => ym(x.month)).join("·")}) ${formatPrice(r.sales.prev3)} → ${pctText(r.sales.growth3, true)}`,
      ...common,
    ],
    rows: recentRows.map(row), sumColumn: "매출", rowLabel: `판매 행 ${recentRows.length.toLocaleString()}건`, href: "/ax/monthly",
  };

  // 3. 매출총이익률 — 원가를 입력한 상품의 판매만
  const costed = inPeriod.filter((x) => prod.get(x.productId)?.cost != null);
  const costedRevenue = costed.reduce((a, x) => a + x.revenue, 0);
  const uncosted = r.sales.total - costedRevenue;
  const margin: MetricBasis = {
    key: "bizMargin", title: "매출총이익률 (원가 입력 상품)", value: r.sales.grossMargin ?? 0, valueText: pctText(r.sales.grossMargin),
    definition: ["매출총이익 ÷ 매출 — 원가(개당)를 입력한 상품의 판매만 셉니다.", "매출총이익 = 매출 − 수량 × 원가(개당). 할인·수수료·물류비는 들어 있지 않습니다."],
    period: `${formatDateKR(r.from)} ~ ${formatDateKR(r.to)}`,
    parts: [
      { label: "원가 입력 상품 매출", valueText: formatPrice(costedRevenue), share: r.sales.total > 0 ? costedRevenue / r.sales.total : null },
      { label: "원가 미입력 상품 매출 (이익률에서 뺌)", valueText: formatPrice(uncosted), share: r.sales.total > 0 ? uncosted / r.sales.total : null },
    ],
    notes: [`원본 행의 매출총이익 합 ÷ 매출 합 = ${pctText(r.sales.grossMargin)}`, ...common],
    rows: costed.map((x) => { const c = prod.get(x.productId)!.cost!; return { ...row(x), "원가(개당)": c, 매출원가: x.units * c, 매출총이익: x.revenue - x.units * c }; }),
    sumColumn: null, rowLabel: `원가 입력 상품 판매 행 ${costed.length.toLocaleString()}건`, href: "/ax/data?tab=products",
  };
  return [total, recent, margin];
}
