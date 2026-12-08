"use client";

import { Download, Printer } from "lucide-react";
import { StatusBadge } from "./Cards";
import { useModel } from "@/components/providers/DataProvider";
import { isLive, DATA_SOURCE_LABEL } from "@/lib/config";
import { formatDateKR, formatDateTimeKR } from "@/lib/date";
import { formatKRW, formatPrice } from "@/lib/analytics";
import { monthLabel } from "@/lib/monthly";
import { BASELINE_SOURCE_LABEL, formatKpiValue } from "@/lib/evidence";
import { downloadCSV } from "@/lib/export";
import { useState, useEffect } from "react";
import { buildBusinessReport, businessReportRows, REPORT_PERIODS, type ReportPeriod, type Share } from "@/lib/business-report";
import { BusinessBasisButton } from "./MetricBasis";
import { buildEvidencePack, MILESTONE_STATE_LABEL, pilotMilestones } from "@/lib/evidence-pack";

/* 사업화 실적 자료 — 정책자금·보증·벤처 신청서에 첨부할 '시스템 기록 근거'. 인쇄·PDF·CSV.
   평가 문장·전망·회사 소개는 쓰지 않는다 (신청서 본문은 대표가 작성). */
const pct = (v: number | null, signed = false) => (v == null ? "—" : `${signed && v > 0 ? "+" : ""}${Math.round(v * 1000) / 10}%`);

export function BusinessReportView() {
  const m = useModel();
  const [period, setPeriod] = useState<ReportPeriod>("last12");
  const r = buildBusinessReport(m.snapshot, m.today, isLive, period);
  // 12주 계획 판정 · 대표 외 완료 (PASS 55, D-171) — 실증 화면·Evidence Pack과 같은 계산 (기간 선택과 무관하게 Pilot 기준)
  const pack = buildEvidencePack(m.snapshot, m.today, isLive);
  const stages = pilotMilestones(m.snapshot, pack, m.today);
  const max = Math.max(1, ...r.sales.monthly.map((x) => x.revenue));
  const empty = r.coverage.salesRows === 0;
  // 모바일 목차 (PASS 37, D-137) — 자료가 화면 6개 길이라 절을 바로 오가게. 지금 보는 절을 표시하고, 인쇄에는 나오지 않음
  const toc = empty ? TOC.filter((x) => x.n >= 4) : TOC;
  const [active, setActive] = useState(toc[0].n);
  // 지금 절 = 위가 목차 줄 아래(150px)를 지난 마지막 절. 맨 아래까지 내리면 마지막 절 (짧아서 위까지 못 올라옴)
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const els = [...document.querySelectorAll<HTMLElement>("[data-biz-section]")];
      if (!els.length) return;
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const passed = els.filter((el) => el.getBoundingClientRect().top <= 150);
      const pick = atEnd ? els[els.length - 1] : passed[passed.length - 1] ?? els[0];
      setActive(Number(pick.dataset.bizSection));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [empty]);
  // 지금 보는 절의 칩이 목차 줄 밖이면 목차 줄만 옆으로 넘김 (scrollIntoView는 화면 스크롤을 건드릴 수 있어 쓰지 않음)
  useEffect(() => {
    const chip = document.querySelector<HTMLElement>(`[data-toc="${active}"]`);
    const rail = chip?.parentElement;
    if (!chip || !rail || rail.scrollWidth <= rail.clientWidth) return;
    const pad = 16, left = chip.offsetLeft, right = left + chip.offsetWidth;
    const to = left - pad < rail.scrollLeft ? left - pad : right + pad > rail.scrollLeft + rail.clientWidth ? right + pad - rail.clientWidth : null;
    if (to !== null) rail.scrollTo({ left: Math.max(0, to), behavior: "auto" });
  }, [active]);
  const go = (n: number) => {
    const el = document.getElementById(`biz-${n}`); if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
    setActive(n);
  };

  return (
    <div>
      <div data-print="hide" className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.88rem] text-ink-soft">정책자금·보증·벤처 신청서의 매출·판로·운영 실적 근거로 첨부합니다. 숫자는 모두 시스템 기록에서 계산되며, 회사 개요·재무제표·인증은 원본 서류를 사용합니다.</p>
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="자료 기간" className="flex gap-1 rounded-xl border bg-surface p-1" style={{ borderColor: "var(--border)" }}>
            {REPORT_PERIODS.map((x) => (
              <button key={x.id} role="radio" aria-checked={period === x.id} onClick={() => setPeriod(x.id)} className="min-h-[34px] rounded-lg px-3 text-[0.84rem] font-semibold" style={period === x.id ? { background: "var(--primary)", color: "#fff" } : { color: "var(--text-secondary)" }} data-period={x.id}>{x.label}</button>
            ))}
          </div>
          <button className="btn-secondary !min-h-[40px] text-[0.88rem]" onClick={() => downloadCSV(`miryeo_business_evidence_${r.period}_${m.today}.csv`, businessReportRows(r))}><Download size={15} aria-hidden /> 근거 데이터 CSV</button>
          <button className="btn-primary !min-h-[40px] text-[0.88rem]" onClick={() => window.print()}><Printer size={15} aria-hidden /> 인쇄 / PDF 저장</button>
        </div>
      </div>

      <nav aria-label="자료 목차" data-print="hide" className="chip-rail sticky top-[65px] z-10 -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 py-2 backdrop-blur @3xl:hidden" style={{ background: "color-mix(in srgb, var(--bg) 92%, transparent)" }} data-testid="business-toc">
        {toc.map((x) => (
          <button key={x.n} type="button" onClick={() => go(x.n)} aria-current={active === x.n ? "true" : undefined} data-toc={x.n}
            className="pressable inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[0.82rem] font-semibold"
            style={active === x.n ? { background: "var(--primary)", color: "#fff", borderColor: "var(--primary)" } : { borderColor: "var(--border)", color: "var(--text-secondary)", background: "var(--surface)" }}>
            <span className="tabular">{x.n}</span> {x.label}
          </button>
        ))}
      </nav>

      <article data-testid="business-report" className="ax-card p-6 @3xl:p-9 print:!border-0 print:!p-0">
        <header className="border-b pb-5" style={{ borderColor: "var(--border)" }}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[0.8rem] font-semibold tracking-wide text-ink-soft">사업화 실적 자료 · 시스템 기록 근거</p>
              <h2 className="mt-1 text-[1.5rem] font-bold">{m.snapshot.org.name}</h2>
              <p className="tabular mt-1 text-[0.95rem]" data-testid="business-period">{r.periodLabel} · {formatDateKR(r.from)} ~ {formatDateKR(r.to)}</p>
              {r.notLoadedBefore && <p className="mt-1 text-[0.86rem] font-semibold" style={{ color: "var(--danger)" }} data-testid="business-not-loaded">판매 기록은 {formatDateKR(r.notLoadedBefore)} 이후만 불러옵니다(최근 약 13개월). 그 앞 달은 0이 아니라 빠진 것이므로, 이 기간의 합계를 연간 실적으로 쓰지 마세요.</p>}
            </div>
            <div className="text-right text-[0.84rem]">
              <StatusBadge tone={isLive ? "success" : "warning"}>{DATA_SOURCE_LABEL}</StatusBadge>
              <div className="mt-1.5 text-ink-soft">작성 {formatDateTimeKR(new Date().toISOString())}</div>
              <div className="text-ink-soft">MIRYEO Business AX 자동 집계</div>
            </div>
          </div>
          {!isLive && <p className="mt-3 rounded-lg p-2.5 text-[0.88rem] font-bold" style={{ background: "var(--warning-soft)", color: "var(--warning)" }} data-testid="business-demo-warning">DEMO 데이터 — 시연용 예시입니다. 실제 실적이 아니므로 신청서에 제출할 수 없습니다.</p>}
          {isLive && (r.excluded.demoProducts > 0 || r.excluded.seedSales > 0) && <p className="mt-3 text-[0.84rem] text-ink-soft">Demo 표시 상품 {r.excluded.demoProducts}개와 그 판매·시드 {r.excluded.seedSales}행은 제외했습니다.</p>}
        </header>

        {empty ? (
          <p className="mt-6 rounded-xl bg-surface-muted p-4 text-[0.92rem]">기간 안에 판매 기록이 없습니다. 데이터 관리에서 판매 파일을 올리면 이 자료가 자동으로 채워집니다.</p>
        ) : (
          <>
            <Section n={1} title="매출 추이">
              <div className="-mt-2 mb-1 flex justify-end" data-print="hide"><BusinessBasisButton period={period} /></div>
              <div className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
                <Stat label={`기간 매출 (${r.coverage.monthsWithSales}개월 판매)`} money={r.sales.total} />
                <Stat label="판매 수량" value={`${r.sales.units.toLocaleString()}개`} />
                <Stat label={`최근 완료 3개월 (${r.sales.recentLabel})`} money={r.sales.recent3} sub={`직전 3개월 대비 ${pct(r.sales.growth3, true)}`} />
                <Stat label="매출총이익률 (원가 입력 상품)" value={pct(r.sales.grossMargin)} sub={r.sales.costedShare != null ? `원가 입력 매출 ${pct(r.sales.costedShare)}` : undefined} />
              </div>
              <table className="mt-3 w-full text-[0.84rem]" data-testid="business-monthly">
                <thead><tr className="text-left text-ink-soft"><th className="w-[72px] py-1 font-semibold">월</th><th className="py-1 font-semibold">매출</th><th className="w-[120px] py-1 text-right font-semibold">금액</th></tr></thead>
                <tbody>
                  {r.sales.monthly.map((x) => (
                    <tr key={x.month} className="border-t" style={{ borderColor: "var(--border)" }}>
                      <td className="tabular py-1">{monthLabel(x.month)}{x.month === r.sales.partialMonth && <span className="block text-[0.7rem] text-ink-soft">진행 중</span>}</td>
                      <td className="py-1 pr-3"><span className="block h-2.5 rounded-full" style={{ width: `${Math.max(x.revenue > 0 ? 2 : 0, Math.round((x.revenue / max) * 100))}%`, background: "var(--primary)" }} aria-hidden /></td>
                      <td className="tabular py-1 text-right">{x.revenue ? formatPrice(x.revenue) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>

            <Section n={2} title="판매 채널 · 기업 간 거래(B2B) · 수출">
              <div className="grid gap-4 @3xl:grid-cols-2">
                <ShareList title={`채널 유형별 (판매 채널 ${r.channels.activeCount}곳)`} rows={r.channels.byType.map((c) => ({ name: c.type, revenue: c.revenue, share: c.share }))} />
                <ShareList title="매출 상위 채널" rows={r.channels.top} />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 @xl:grid-cols-4">
                <Stat label="B2B 거래처 (거래중)" value={`${r.b2b.accounts}곳 (${r.b2b.active})`} />
                <Stat label="B2B 누적 거래액 (입력값)" money={r.b2b.cumulativeRevenue} />
                <Stat label="수출 권역" value={`${r.exports.regions}곳`} />
                <Stat label="수출 누적액 (입력값)" money={r.exports.cumulativeRevenue} />
              </div>
              {r.exports.list.length > 0 && <p className="mt-2 text-[0.82rem] text-ink-soft">수출: {r.exports.list.map((e) => `${e.region} ${formatPrice(e.revenue)}`).join(" · ")}</p>}
            </Section>

            <Section n={3} title="제품">
              <div className="grid gap-4 @3xl:grid-cols-[1fr_2fr]">
                <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-1">
                  <Stat label="등록 SKU" value={`${r.products.skus}개`} />
                  <Stat label="고객 화면 공개" value={`${r.products.published}개`} />
                </div>
                <ShareList title="매출 상위 제품" rows={r.products.top} />
              </div>
            </Section>
          </>
        )}

        <Section n={4} title="고객 반응 (MIRYEO AI Beauty)">
          {r.eventsLoadedSince && <p className="mb-2 text-[0.84rem]" style={{ color: "var(--warning)" }} data-testid="business-events-range">고객 행동 숫자는 {formatDateKR(r.eventsLoadedSince)} 이후(최근 60일)만 셉니다. 그 앞 기간은 이 화면에 불러오지 않습니다.</p>}
          <div className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
            <Stat label="AI 제품 추천 완료 (세션)" value={r.customers.finderSessions.toLocaleString()} />
            <Stat label="추천 결과 확인 (세션)" value={r.customers.recommendationViews.toLocaleString()} />
            <Stat label="구매처 이동" value={`${r.customers.outboundClicks.toLocaleString()}건`} />
            <Stat label="뷰티 기록 저장 (세션)" value={r.customers.passportSaves.toLocaleString()} />
            <Stat label="회원 (동의 가입)" value={`${r.customers.members}명`} />
            <Stat label="기록된 구매" value={`${r.customers.purchasesRecorded}건`} />
          </div>
        </Section>

        <Section n={5} title="AX 시스템 운영 실적">
          <div className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
            <Stat label="RULE 감지 Action" value={`${r.ax.created}건`} />
            <Stat label="실행 완료" value={`${r.ax.done}건`} />
            <Stat label="현재 진행 중" value={`${r.ax.open}건`} />
            <Stat label="Proof 기록" value={`${r.ax.proofsRecorded}건`} />
            <Stat label="Proof 결과 확정 (대표)" value={`${r.ax.proofsConfirmed}건`} />
            <Stat label="실증 시작 · AX OWNER" value={`${r.ax.pilotStartedOn ? formatDateKR(r.ax.pilotStartedOn) : "미지정"} · ${r.ax.axOwner || "미지정"}`} />
          </div>
          {pack.pilotStart && pack.currentWeek != null && pack.currentWeek >= 0 && (
            <p className="mt-2 text-[0.84rem]" data-testid="business-milestones">
              <b>12주 계획 판정</b> ({pack.currentWeek > 12 ? "12주 완료" : `지금 Week ${pack.currentWeek}`}) — {stages.map((x) => `${x.title} ${MILESTONE_STATE_LABEL[x.state]}`).join(" · ")}
              {pack.delegation.othersKnown > 0 && <> · 대표 외 완료 {Math.round((pack.delegation.othersShare ?? 0) * 100)}% (완료 {pack.delegation.othersKnown}건)</>}
              <span className="text-ink-soft"> — 기준과 기록은 12주 Evidence Pack §1·§5</span>
            </p>
          )}
          <table className="mt-3 w-full text-[0.84rem]">
            <thead><tr className="text-left text-ink-soft"><th className="py-1 font-semibold">Money KPI (최근 28일)</th><th className="py-1 font-semibold">현재</th><th className="py-1 font-semibold">Baseline (도입 전 기준)</th></tr></thead>
            <tbody>
              {r.ax.kpis.map((k) => (
                <tr key={k.key} className="border-t align-top" style={{ borderColor: "var(--border)" }}>
                  <td className="py-1.5 pr-2">{k.name}<div className="text-[0.74rem] text-ink-soft">{k.sampleLabel}</div></td>
                  <td className="tabular py-1.5 pr-2">{formatKpiValue(k.current, k.unit)}</td>
                  <td className="py-1.5">{k.baseline ? `${formatKpiValue(k.baseline.value, k.unit)} · ${BASELINE_SOURCE_LABEL[k.baseline.source]}` : "없음 — 개선률 제시 불가"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        <Section n={6} title="데이터 출처·범위">
          <ul className="list-disc space-y-1 pl-5 text-[0.86rem]">
            <li>판매 기록 {r.coverage.salesRows.toLocaleString()}행 · {r.coverage.firstSale ? `${formatDateKR(r.coverage.firstSale)} ~ ${formatDateKR(r.coverage.lastSale)}` : "없음"} · 직접 입력 {r.coverage.bySource.manual} · 파일 {r.coverage.bySource.csv}{r.coverage.bySource.seed ? ` · Demo 시드 ${r.coverage.bySource.seed}` : ""}</li>
            <li>B2B·수출 누적액은 거래처·권역별로 입력한 값이며 판매 기록과 별도입니다.</li>
            <li>판단 방식: 규칙(RULE)·통계. Action은 사람이 승인·실행하고, Proof는 대표가 결과를 확정한 것만 '확정'으로 셉니다.</li>
            <li>이 자료는 평가나 전망을 포함하지 않습니다. 해석·사업계획은 신청서 본문에 작성합니다.</li>
          </ul>
        </Section>
      </article>
    </div>
  );
}

const TOC = [{ n: 1, label: "매출" }, { n: 2, label: "채널·B2B·수출" }, { n: 3, label: "제품" }, { n: 4, label: "고객 반응" }, { n: 5, label: "AX 운영" }, { n: 6, label: "출처·범위" }];

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section id={`biz-${n}`} data-biz-section={n} className="print-break-avoid mt-7 scroll-mt-[120px]">
      <h3 tabIndex={-1} className="mb-3 text-[1.1rem] font-bold outline-none"><span className="tabular text-ink-soft">{n}.</span> {title}</h3>
      {children}
    </section>
  );
}

/* 금액 칸 (PASS 33, D-116) — 좁은 화면 2열 칸에 '₩3,307,957,750'이 숫자 중간에서 끊겼다.
   좁을 때는 '33.1억 원'으로 크게 + 정확한 금액을 아래 작게, 넓을 때(인쇄·PC)는 정확한 금액 그대로 */
function Stat({ label, value, money, sub }: { label: string; value?: string; money?: number; sub?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-surface-muted px-3.5 py-3" data-money={money}>
      <div className="text-[0.78rem] text-ink-soft">{label}</div>
      {money != null ? (
        <>
          <div className="tabular mt-0.5 whitespace-nowrap text-[1.15rem] font-bold @xl:hidden print:hidden" data-money-short>{formatKRW(money)}</div>
          <div className="tabular mt-0.5 hidden whitespace-nowrap text-[1.15rem] font-bold @xl:block print:block" data-money-exact>{formatPrice(money)}</div>
          <div className="tabular text-[0.74rem] text-ink-soft @xl:hidden print:hidden">{formatPrice(money)}</div>
        </>
      ) : <div className="break-any tabular mt-0.5 text-[1.15rem] font-bold">{value}</div>}
      {sub && <div className="tabular text-[0.8rem] text-ink-soft">{sub}</div>}
    </div>
  );
}

function ShareList({ title, rows }: { title: string; rows: Share[] }) {
  return (
    <div>
      <div className="mb-1.5 text-[0.84rem] font-semibold">{title}</div>
      {rows.length === 0 ? <p className="text-[0.84rem] text-ink-soft">기록 없음</p> : (
        <ul className="space-y-1.5">
          {rows.map((x) => (
            <li key={x.name} className="text-[0.84rem]">
              <div className="flex justify-between gap-2"><span className="break-any min-w-0">{x.name}</span><span className="tabular shrink-0">{formatPrice(x.revenue)} · {Math.round(x.share * 100)}%</span></div>
              <span className="mt-0.5 block h-1.5 rounded-full bg-surface-muted"><span className="block h-full rounded-full" style={{ width: `${Math.round(x.share * 100)}%`, background: "var(--primary)" }} /></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
