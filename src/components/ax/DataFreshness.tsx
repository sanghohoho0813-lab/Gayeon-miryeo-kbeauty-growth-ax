"use client";

import { useModel } from "@/components/providers/DataProvider";
import { isLive } from "@/lib/config";
import { formatDateKR, formatDateTimeKR } from "@/lib/date";

/* Data Source / Freshness / Health — PASS 57 (D-173): 테두리 칩 대신 회색 글 한 줄. 불러온 시각은 마우스 올림 안내로, 상태는 문제가 있을 때만 */
export function DataFreshness() {
  const m = useModel();
  const health = m.snapshot.products.length === 0 ? "상품 없음" : m.kpis.salesRowCount === 0 ? "판매 데이터 없음" : "정상";
  const tone = isLive ? "var(--success)" : "var(--warning)";
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.8rem] text-ink-soft" data-testid="data-freshness" title={`불러옴 ${formatDateTimeKR(m.snapshot.loadedAt)}`}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: tone }} aria-hidden />
      <span className="font-semibold" style={{ color: tone }}>{isLive ? "LIVE" : m.snapshot.practice ? "DEMO · 샘플 연습" : "DEMO"}</span>
      <span className="whitespace-nowrap"><span className="hidden @md:inline">· 최근 판매일 </span><span className="@md:hidden">· 판매 </span>{m.kpis.lastSaleDate ? <><span className="hidden @md:inline">{formatDateKR(m.kpis.lastSaleDate).slice(0, 5)}</span>{formatDateKR(m.kpis.lastSaleDate).slice(5)}</> : "-"}</span>
      {health !== "정상" && <span className="whitespace-nowrap font-semibold" style={{ color: "var(--warning)" }}>· {health}</span>}
    </span>
  );
}
