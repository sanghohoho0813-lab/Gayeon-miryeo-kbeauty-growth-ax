"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Copy, Download, ListTree } from "lucide-react";
import { Drawer } from "@/components/ax/Modal";
import { toast } from "@/components/ax/Toast";
import { useModel } from "@/components/providers/DataProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { copyText } from "@/lib/clipboard";
import { isLive } from "@/lib/config";
import { downloadCSV } from "@/lib/export";
import { basisText, buildMetricBasis, FINANCIAL_METRICS, METRIC_KEYS, type BasisKey, type MetricBasis, type MetricKey } from "@/lib/metric-basis";
import { buildBusinessBasis } from "@/lib/business-basis";
import type { ReportPeriod } from "@/lib/business-report";
import { can } from "@/lib/permissions";

/* 숫자 근거 (PASS 44, D-159) — 대시보드 핵심 숫자가 어떻게 센 값인지: 정의 · 기간 · 구성 · 주의 · 원본 행(CSV).
   주소에 ?basis=키 가 있으면 그 숫자를 펼친 채 연다(현장확인 안내·보고에서 바로 열기). */

// 파일 이름은 다른 내보내기처럼 영문으로 (한글 이름은 브라우저에 따라 버려진다)
const FILE: Record<BasisKey, string> = { revenue28: "revenue_4w", b2bExport: "b2b_export_4w", monthRevenue: "revenue_month", grossProfit: "gross_profit_month", receivables: "receivables", stockRisk: "stock_risk", bizTotal: "business_revenue", bizRecent3: "business_recent3", bizMargin: "business_margin" };
const isKey = (v: string | null): v is MetricKey => !!v && (METRIC_KEYS as string[]).includes(v);

export function MetricBasisButton() {
  const { role } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const fin = can(role, "view_financials");
  const keys = useMemo(() => METRIC_KEYS.filter((k) => fin || !FINANCIAL_METRICS.includes(k)), [fin]);
  const asked = params.get("basis");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<BasisKey | null>(null);
  // 주소로 바로 열기 — 권한 없는 숫자를 가리키면 목록만 연다
  useEffect(() => {
    if (!isKey(asked)) return;
    setOpen(true);
    setActive(keys.includes(asked) ? asked : null);
  }, [asked, keys]);
  const close = () => {
    setOpen(false);
    if (asked) router.replace(pathname, { scroll: false }); // 닫은 뒤 새로고침해도 다시 열리지 않게
  };
  return (
    <>
      {/* 좁은 화면은 아이콘만 (머리줄이 세 줄로 감기지 않게, PASS 58) — 화면 읽기에는 '숫자 근거' 그대로 */}
      <button type="button" className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[0.82rem] font-semibold text-ink-soft hover:bg-surface-muted" onClick={() => { setActive(null); setOpen(true); }} data-testid="basis-open" aria-label="숫자 근거">
        <ListTree size={15} aria-hidden /> <span className="hidden @md:inline">숫자 근거</span>
      </button>
      {open && <BasisDrawer keys={keys} active={active} onActive={setActive} onClose={close} finNote={keys.length < METRIC_KEYS.length} />}
    </>
  );
}

/** 월별 실적 화면 — 고른 달의 매출·매출총이익과 받을 돈의 근거 (PASS 46, R-48). 화면 자체가 대표·관리자 전용 */
export function MonthBasisButton({ month }: { month: string }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<BasisKey | null>(null);
  return (
    <>
      <button type="button" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-[0.84rem] font-semibold text-ink-soft hover:bg-surface-muted" onClick={() => { setActive(null); setOpen(true); }} data-testid="basis-open">
        <ListTree size={15} aria-hidden /> 숫자 근거
      </button>
      {open && <BasisDrawer keys={["monthRevenue", "grossProfit", "receivables"]} month={month} active={active} onActive={setActive} onClose={() => setOpen(false)} intro="이 달의 매출·매출총이익과 지금 받을 돈이 어떤 기록을 어떻게 센 값인지 보여 줍니다. 원본 행을 CSV로 받아 더하면 같은 숫자가 나옵니다." />}
    </>
  );
}

/** 사업화 실적 자료 — 기간 매출·최근 완료 3개월·매출총이익률의 근거 (PASS 51, D-167, R-48). 화면 자체가 대표·관리자 전용 */
export function BusinessBasisButton({ period }: { period: ReportPeriod }) {
  const m = useModel();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<BasisKey | null>(null);
  const list = useMemo(() => (open ? buildBusinessBasis(m.snapshot, m.today, isLive, period) : []), [open, m.snapshot, m.today, period]);
  return (
    <>
      <button type="button" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-[0.84rem] font-semibold text-ink-soft hover:bg-surface-muted" onClick={() => { setActive(null); setOpen(true); }} data-testid="basis-open">
        <ListTree size={15} aria-hidden /> 숫자 근거
      </button>
      {open && <BasisDrawer list={list} fileSuffix={`_${period}`} active={active} onActive={setActive} onClose={() => setOpen(false)} intro="신청서에 옮겨 적는 매출·최근 3개월·이익률이 어떤 판매 행을 어떻게 센 값인지 보여 줍니다. 원본 행을 CSV로 받아 더하면 같은 숫자가 나옵니다(이익률은 매출총이익 합 ÷ 매출 합)." />}
    </>
  );
}

function BasisDrawer({ keys, list: given, month, fileSuffix, active, onActive, onClose, intro, finNote }: { keys?: MetricKey[]; list?: MetricBasis[]; month?: string; fileSuffix?: string; active: BasisKey | null; onActive: (k: BasisKey | null) => void; onClose: () => void; intro?: string; finNote?: boolean }) {
  const m = useModel();
  const list = useMemo(() => given ?? (keys ?? []).map((k) => buildMetricBasis(m, k, month)), [given, m, keys, month]);
  return (
    <Drawer open onClose={onClose} title="숫자 근거">
      <div data-testid="basis-drawer">
        <p className="text-[0.9rem] text-ink-soft">{intro ?? "대시보드의 핵심 숫자가 어떤 기록을 어떻게 센 값인지 보여 줍니다. 원본 행을 CSV로 받아 더하면 같은 숫자가 나옵니다."}</p>
        {!isLive && <p className="mt-2 rounded-lg px-3 py-2 text-[0.84rem] font-semibold" style={{ background: "var(--warning-soft)", color: "var(--warning)" }}>DEMO 데이터 — 시연용 예시이며 실제 실적이 아닙니다.</p>}
        <ul className="mt-4 space-y-2.5">
          {list.map((b) => <BasisItem key={b.key} b={b} open={active === b.key} onToggle={() => onActive(active === b.key ? null : b.key)} today={m.today} suffix={fileSuffix ?? (month && (b.key === "monthRevenue" || b.key === "grossProfit") && month !== m.today.slice(0, 7) ? `_${month}` : "")} />)}
        </ul>
        {finNote && <p className="mt-3 text-[0.82rem] text-ink-soft">매출·이익·받을 돈의 근거는 대표·관리자만 볼 수 있습니다.</p>}
      </div>
    </Drawer>
  );
}

function BasisItem({ b, open, onToggle, today, suffix }: { b: MetricBasis; open: boolean; onToggle: () => void; today: string; suffix: string }) {
  const panel = `basis-panel-${b.key}`;
  return (
    <li className="rounded-xl border" style={{ borderColor: "var(--border)" }} data-testid={`basis-${b.key}`} data-value={b.value}>
      <h3>
        <button type="button" className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left hover:bg-surface-muted" aria-expanded={open} aria-controls={panel} onClick={onToggle}>
          <span className="min-w-0 flex-1 text-[0.95rem] font-semibold leading-snug">{b.title}</span>
          <span className="tabular shrink-0 text-[1.05rem] font-extrabold" data-testid="basis-value">{b.valueText}</span>
          <ChevronDown size={18} className={`shrink-0 text-ink-soft transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </h3>
      {open && (
        <div id={panel} className="border-t px-3.5 pb-3.5 pt-3 text-[0.9rem]" style={{ borderColor: "var(--border)" }} data-testid="basis-panel">
          <dl className="space-y-2.5">
            <div>
              <dt className="text-[0.78rem] font-bold text-ink-soft">어떻게 센 값인가</dt>
              <dd><ul className="mt-1 list-disc space-y-1 pl-4">{b.definition.map((d) => <li key={d}>{d}</li>)}</ul></dd>
            </div>
            <div>
              <dt className="text-[0.78rem] font-bold text-ink-soft">기간</dt>
              <dd className="tabular mt-0.5" data-testid="basis-period">{b.period}</dd>
            </div>
            {b.parts.length > 0 && (
              <div>
                <dt className="text-[0.78rem] font-bold text-ink-soft">구성</dt>
                <dd>
                  <ul className="mt-1 space-y-1.5" data-testid="basis-parts">
                    {b.parts.map((p) => (
                      <li key={p.label}>
                        <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-any">{p.label}</span><span className="tabular shrink-0 font-semibold">{p.valueText}{p.share != null && <span className="ml-1 font-normal text-ink-soft">{Math.round(p.share * 100)}%</span>}</span></div>
                        {p.share != null && <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-muted" aria-hidden><span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, p.share * 100))}%`, background: "var(--chart-1)" }} /></span>}
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
            {b.notes.length > 0 && (
              <div>
                <dt className="text-[0.78rem] font-bold text-ink-soft">함께 볼 것</dt>
                <dd><ul className="mt-1 list-disc space-y-1 pl-4 text-ink-soft" data-testid="basis-notes">{b.notes.map((n) => <li key={n}>{n}</li>)}</ul></dd>
              </div>
            )}
          </dl>
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <button type="button" className="btn-secondary !min-h-[40px] text-[0.86rem]" disabled={b.rows.length === 0} onClick={() => { downloadCSV(`miryeo_basis_${FILE[b.key]}${suffix}_${today}${isLive ? "" : "_DEMO"}.csv`, b.rows); toast(`${b.rowLabel}을 받았습니다`); }} data-testid="basis-csv">
              <Download size={15} aria-hidden /> 원본 행 CSV <span className="tabular font-normal text-ink-soft">{b.rowLabel}</span>
            </button>
            <button type="button" className="btn-ghost !min-h-[40px] text-[0.86rem]" onClick={async () => { const ok = await copyText(basisText(b, { demo: !isLive })); toast(ok ? "근거 글을 복사했습니다" : "복사하지 못했습니다", ok ? "success" : "error"); }} data-testid="basis-copy">
              <Copy size={15} aria-hidden /> 글 복사
            </button>
            <Link href={b.href} className="btn-ghost !min-h-[40px] text-[0.86rem]">자세히 보기</Link>
          </div>
        </div>
      )}
    </li>
  );
}
