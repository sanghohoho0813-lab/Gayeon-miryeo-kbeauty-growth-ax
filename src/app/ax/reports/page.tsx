"use client";

import { ActionOutcomeView } from "@/components/ax/ActionOutcomeView";
import { useMemo, useState } from "react";
import { useBusy } from "@/lib/use-busy";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ChevronDown, ExternalLink, FileText, Lock, Plus, XCircle } from "lucide-react";
import { PageHeader } from "@/components/ax/PageHeader";
import { InfoTip } from "@/components/ax/InfoTip";
import { DataCard, StatusBadge, type Tone } from "@/components/ax/Cards";
import { AiReadyButton, AI_SPECS } from "@/components/ax/AiReady";
import { EmptyState } from "@/components/ax/States";
import { Modal } from "@/components/ax/Modal";
import { toast } from "@/components/ax/Toast";
import { useData, useModel } from "@/components/providers/DataProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { can } from "@/lib/permissions";
import { isLive } from "@/lib/config";
import { addDaysISO, daysBetween, formatDateKR, formatDateTimeKR } from "@/lib/date";
import { BaselineHistory, BaselineLockModal, BASELINE_SOURCE_LABEL } from "@/components/ax/BaselineLock";
import { formatChange, formatKpiValue, lastDays, measureMoneyKpis, PROOF_TYPE_LABEL, type MoneyKpiMeasure } from "@/lib/evidence";
import type { ProofEvent } from "@/lib/types";
import { buildEvidencePack, MILESTONE_STATE_LABEL, pilotMilestones, type MilestoneState } from "@/lib/evidence-pack";

/* PASS 14: 화면 글자는 한글 우선 — 내부 상태 코드(BASELINE REQUIRED 등)는 괄호 속 보조로만 */
type EvStatus = "기준값 필요" | "확인 필요" | "측정중" | "증거 축적중" | "결과 확정";
const EV_TONE: Record<EvStatus, Tone> = { "기준값 필요": "warning", "확인 필요": "warning", 측정중: "info", "증거 축적중": "primary", "결과 확정": "success" };
const KIND_LABEL = { COST: "비용 KPI", REVENUE: "매출 KPI", SCALE: "확장 KPI" } as const;

const MILESTONE_TONE: Record<MilestoneState, Tone> = { met: "success", late: "info", open: "primary", missed: "danger", upcoming: "neutral", unpiloted: "neutral" };
// desc: 계획 설명 — PASS 58(D-176)부터 화면에 싣지 않는다. 판정 기준(milestones)이 같은 내용을 기록으로 말한다
const PLAN = [
  { from: 0, to: 0, title: "Week 0", name: "기준값 잠금", desc: "실데이터 1~2종 입력 · KPI 측정방식 확정 · AX OWNER 지정" },
  { from: 1, to: 4, title: "Week 1~4", name: "도입 · 첫 증거", desc: "주 2회 이상 사용 · 첫 Proof Event 3건" },
  { from: 5, to: 8, title: "Week 5~8", name: "사업 성과 비교", desc: "Baseline 대비 변화를 실측으로 비교" },
  { from: 9, to: 12, title: "Week 9~12", name: "기업가치 증빙", desc: "증빙 묶음(Evidence Pack — 위 '12주 Evidence Pack') · 정부·투자자 설명 순서" },
];

export default function ReportsPage() {
  const m = useModel();
  const { run } = useData();
  const saving = useBusy(); // 두 번 누름에 같은 저장이 두 번 실행되지 않게 (D-150)
  const { role, actorName } = useSession();
  const [manual, setManual] = useState(false);
  const [lockKpi, setLockKpi] = useState<MoneyKpiMeasure | null>(null);
  const proofs = [...m.snapshot.proofEvents].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const confirmed = proofs.filter((p) => p.status === "RESULT_CONFIRMED").length;
  const pilotStart = m.snapshot.org.pilotStartedOn;
  const week = pilotStart ? Math.max(0, Math.floor(daysBetween(pilotStart, m.today) / 7)) : null;

  // 12주 계획 판정 · 대표 외 처리 (PASS 49, D-165) — Evidence Pack과 같은 계산
  const pack = useMemo(() => buildEvidencePack(m.snapshot, m.today, isLive), [m.snapshot, m.today]);
  const milestones = useMemo(() => pilotMilestones(m.snapshot, pack, m.today), [m.snapshot, pack, m.today]);
  const deleg = pack.delegation;

  const range = lastDays(28, m.today);
  const money = measureMoneyKpis(m.snapshot, range);
  const doneActions = m.actions.filter((a) => a.status === "DONE").length;
  const axOwner = m.snapshot.org.axOwnerName?.trim();

  const operating: [string, string, EvStatus][] = [
    ["Action 실행률", `${doneActions}/${m.actions.length} 완료`, doneActions ? "증거 축적중" : "측정중"],
    [m.snapshot.loadedSince ? "고객 행동 데이터 (최근 60일)" : "고객 행동 데이터 축적", `${m.customer.totalCount.toLocaleString()}건 (실제 발생 ${m.customer.liveCount})`, m.customer.liveCount ? "증거 축적중" : "측정중"],
    ["재고 위험 대응", `재고 관련 Proof ${proofs.filter((p) => p.eventType === "INVENTORY_RISK_RESPONSE").length}건`, "측정중"],
    ["Money KPI 기준값", `${money.filter((k) => k.baseline).length}/3 잠금`, money.every((k) => k.baseline) ? "증거 축적중" : "기준값 필요"],
  ];
  const enterprise: [string, string, EvStatus][] = [
    ["표준화된 업무 흐름", "Action 5단계 + Proof Event 구조 운영", m.snapshot.actionEvents.length ? "증거 축적중" : "측정중"],
    ["자사 고객 데이터", "Finder 고민·관심 제품 — 자사 DB 축적", m.customer.liveCount ? "증거 축적중" : "측정중"],
    ["대표 개인의존도 감소", deleg.othersKnown ? `${pack.pilotStart ? "Pilot 기간" : "최근 13주"} 완료 ${deleg.othersKnown}건 중 관리자·직원 ${Math.round((deleg.othersShare ?? 0) * 100)}% (처리한 사람의 역할 기준 — Evidence Pack §5)` : "직원 처리 Action 비율 — 역할을 아는 완료 처리가 아직 없음", deleg.othersKnown ? "증거 축적중" : "측정중"],
    ["IP / 특허", "상태 미확인 — 사실 확인 전 표시하지 않음", "확인 필요"],
  ];
  const locked = money.filter((k) => k.baseline).length;
  const phaseAt = week == null ? 0 : PLAN.findIndex((p) => week >= p.from && week <= p.to);
  const endOn = pilotStart ? addDaysISO(pilotStart, 12 * 7 + 6) : null;

  return (
    <div>
      <PageHeader
        title="실증·Evidence"
        description="판단 → 실행 → 결과를 Proof Event로 남기고, 12주 동안 Operating / Enterprise Value Evidence를 축적합니다. Baseline이 없으면 개선률을 만들지 않습니다."
        actions={<><Link href="/ax/reports/weekly" className="btn-secondary !min-h-[40px] text-[0.86rem]"><FileText size={15} aria-hidden /> 주간 리포트</Link><Link href="/ax/reports/pack" className="btn-secondary !min-h-[40px] text-[0.86rem]" data-testid="pack-link"><FileText size={15} aria-hidden /> 12주 Evidence Pack</Link><AiReadyButton spec={AI_SPECS.report} /><span title={isLive ? undefined : "시연용 가상 자료라 실증 자료로 쓸 수 없습니다"}><StatusBadge tone={isLive ? "success" : "warning"}>{isLive ? "LIVE" : "DEMO · 실증 자료 아님"}</StatusBadge></span></>}
      />

      {/* 12주 실증 진행 — 단계 타임라인 + 증거 3종(Proof·기준값·책임자)을 한 카드로 (이전: 상태 카드 3장 + 계획 카드 따로) */}
      <DataCard title="12주 실증 진행" subtitle={week == null ? undefined : `시작 ${formatDateKR(pilotStart)} · Week 12 끝 ${formatDateKR(endOn)}`} info="Week 0(기준값 잠금)부터 Week 12(기업가치 증빙)까지 실증 단계입니다. Week 0 시작일을 지정하면 주차가 계산됩니다." action={
        <span className="tabular text-[1.35rem] font-bold" data-testid="pilot-week">{week == null ? "시작 전" : week > 12 ? "12주 완료" : `Week ${week} / 12`}</span>
      }>
        <ol className="grid gap-3 @3xl:grid-cols-4 @3xl:gap-3" aria-label="12주 실증 단계" data-testid="pilot-timeline">
          {PLAN.map((p, i) => {
            const state = week != null && week > p.to ? "done" : i === phaseAt ? "current" : "next";
            const fill = state === "done" ? 1 : state === "current" && week != null ? (week - p.from + 1) / (p.to - p.from + 1) : 0;
            return (
              <li key={p.title} aria-current={state === "current" ? "step" : undefined} data-phase={state} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 @3xl:block">
                <span className="row-span-2 mt-1 flex h-6 w-6 items-center justify-center rounded-full text-[0.72rem] font-bold @3xl:hidden" style={state === "next" ? { background: "var(--surface-muted)", color: "var(--text-secondary)" } : { background: "var(--primary)", color: "#fff" }} aria-hidden>{state === "done" ? <CheckCircle2 size={14} /> : i + 1}</span>
                <span className="relative order-last mt-1.5 block h-2 overflow-hidden rounded-full bg-surface-muted @3xl:order-none @3xl:mt-0" aria-hidden>
                  <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${fill * 100}%`, background: "var(--primary)" }} />
                </span>
                <span className="block @3xl:mt-2">
                  <span className="text-[0.78rem] font-semibold text-ink-soft">{p.title}</span>
                  <span className="block font-bold leading-snug" style={state === "current" ? { color: "var(--primary)" } : undefined}>{p.name}{state === "current" && <span className="sr-only"> (현재 단계)</span>}</span>
                  <span className="mt-1.5 block text-[0.78rem] leading-snug" data-testid={`milestone-${milestones[i].key}`} data-state={milestones[i].state}>
                    <span className="font-semibold text-ink-soft">판정</span> {milestones[i].criterion}
                    <span className="mt-1 flex flex-wrap items-center gap-1.5"><StatusBadge tone={MILESTONE_TONE[milestones[i].state]}>{MILESTONE_STATE_LABEL[milestones[i].state]}</StatusBadge><span className="tabular text-ink-soft">{milestones[i].detail}{milestones[i].metOn && milestones[i].state !== "upcoming" ? ` · ${formatDateKR(milestones[i].metOn)}` : ""}</span></span>
                    {milestones[i].next && <Link href={milestones[i].next!.href} className="mt-0.5 inline-flex min-h-[32px] items-center gap-1 font-semibold" style={{ color: "var(--primary)" }} data-testid={`next-step-${milestones[i].key}`}>{milestones[i].next!.label} <ArrowRight size={13} aria-hidden /></Link>}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
        <div className="mt-5 grid grid-cols-1 gap-2.5 @md:grid-cols-3" data-testid="pilot-stats">
          <a href="#proofs" className="row-hover rounded-xl border p-3.5" style={{ borderColor: "var(--border)" }}>
            <span className="text-[0.82rem] font-semibold text-ink-soft">Proof Event</span>
            <span className="tabular block text-[1.35rem] font-bold">{proofs.length}건</span>
            <span className="text-[0.82rem] text-ink-soft">결과 확정 {confirmed} · 측정중 {proofs.filter((p) => p.status === "RECORDED").length}</span>
          </a>
          <a href="#baseline" className="row-hover rounded-xl border p-3.5" style={{ borderColor: "var(--border)" }}>
            <span className="text-[0.82rem] font-semibold text-ink-soft">Money KPI 기준값</span>
            <span className="tabular block text-[1.35rem] font-bold" style={locked < 3 ? { color: "var(--warning)" } : undefined}>{locked} / 3 잠금</span>
            <span className="text-[0.82rem] text-ink-soft">{locked < 3 ? "잠그기 전에는 개선률을 만들지 않습니다" : "기준값 대비 변화 측정 중"}</span>
          </a>
          <div className="rounded-xl border p-3.5" style={{ borderColor: "var(--border)" }}>
            <span className="text-[0.82rem] font-semibold text-ink-soft">AX OWNER (실증 책임자)</span>
            {axOwner ? (
              <><span className="block text-[1.15rem] font-bold leading-snug">{axOwner}</span><span className="text-[0.82rem] text-ink-soft">주 1회 Evidence 점검</span></>
            ) : (
              <>
                <span className="block text-[1.15rem] font-bold leading-snug" style={{ color: "var(--warning)" }}>미지정 <span className="text-[0.78rem] font-semibold">(REQUIRED / UNASSIGNED)</span></span>
                {can(role, "manage_org") ? <Link href="/ax/settings#pilot" className="inline-flex min-h-[32px] items-center gap-1 text-[0.84rem] font-semibold" style={{ color: "var(--primary)" }}>지정하기 <ArrowRight size={14} aria-hidden /></Link> : <span className="text-[0.82rem] text-ink-soft">대표가 지정합니다</span>}
              </>
            )}
          </div>
        </div>
        {week == null && can(role, "manage_org") && <Link href="/ax/settings#pilot" className="btn-secondary mt-4 !min-h-[40px] text-[0.86rem]">Week 0 시작일 지정 <ArrowRight size={15} aria-hidden /></Link>}
      </DataCard>

      <DataCard className="mt-5" id="baseline" title="Money KPI 3 — 기준값(Baseline) 대비" info={<>기준값을 잠근 뒤의 실측 변화만 표시합니다. 현재 측정값은 {isLive ? "Supabase 실데이터" : "DEMO 기준값 + 이 브라우저에서 발생한 행동"} 기준이고, 표본이 적으면 변화율은 참고용입니다. 목표는 실측 후 정하며 임의로 만들지 않습니다.{!can(role, "manage_org") && " Baseline 잠금은 대표(OWNER) 권한입니다."}</>}>
        <div className="grid gap-3 @4xl:grid-cols-3">
          {money.map((k) => {
            const status: EvStatus = !k.baseline ? "기준값 필요" : k.current == null ? "측정중" : "증거 축적중";
            return (
              <div key={k.key} data-testid={`kpi-${k.key}`} className="flex flex-col rounded-xl border p-4" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-center justify-between gap-2"><span className="text-[0.8rem] font-bold text-ink-soft">{KIND_LABEL[k.key]}</span><StatusBadge tone={EV_TONE[status]}>{status}</StatusBadge></div>
                <div className="mt-1.5 flex items-center gap-1 font-bold leading-snug">{k.name}<InfoTip text={`측정: ${k.method} · ${k.direction === "lower" ? "낮을수록" : "높을수록"} 좋음 · 목표는 실측 후 설정`} label={`${k.name} 측정 방식`} /></div>
                <dl className="mt-3 space-y-1.5 text-[0.86rem]">
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-soft">기준값</dt>
                    {k.baseline ? (
                      <dd className="text-right"><span className="tabular font-semibold">{formatKpiValue(k.baseline.value, k.unit)}</span><span className="block text-[0.78rem] text-ink-soft">{k.baseline.periodFrom ? `${formatDateKR(k.baseline.periodFrom)}~${formatDateKR(k.baseline.periodTo)} · ` : ""}{BASELINE_SOURCE_LABEL[k.baseline.source]}</span></dd>
                    ) : <dd className="text-right font-semibold" style={{ color: "var(--warning)" }}>미입력<span className="block text-[0.74rem]">REQUIRED / UNKNOWN</span></dd>}
                  </div>
                  <div className="flex justify-between gap-2"><dt className="text-ink-soft">현재 (최근 28일)</dt><dd className="text-right"><span className="tabular font-semibold">{formatKpiValue(k.current, k.unit)}</span><span className="block text-[0.78rem] text-ink-soft">{k.sampleLabel}</span></dd></div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-soft">기준값 대비</dt>
                    <dd className="tabular text-right font-semibold" style={k.change ? { color: k.change.improved ? "var(--success)" : "var(--danger)" } : undefined}>
                      {k.change ? `${formatChange(k.change, k.unit)} ${k.change.improved ? "개선" : "악화"}` : <span className="font-normal text-ink-soft">{k.baseline ? "측정값 대기" : "Baseline 잠금 후 표시"}</span>}
                    </dd>
                  </div>
                </dl>
                <BaselineHistory items={k.history} />
                {can(role, "manage_org") && (
                  <button className="btn-secondary mt-auto !min-h-[40px] text-[0.85rem]" style={{ marginTop: "0.9rem" }} onClick={() => setLockKpi(k)}>
                    <Lock size={15} aria-hidden /> {k.baseline ? "다시 잠금 (이력 보존)" : "Baseline 잠금"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </DataCard>

      <DataCard className="mt-5" id="proofs" title="Proof Event — 판단·실행·결과" info="Action을 승인·실행하고 결과를 기록하면 Proof Event가 생깁니다. 대표(OWNER)가 결과를 확정해야 실증 자료로 셉니다." action={can(role, "execute_action") && <button className="btn-secondary !min-h-[40px] text-[0.86rem]" onClick={() => setManual(true)}><Plus size={15} aria-hidden /> 수동 Proof 기록</button>}>
        {proofs.length === 0 ? (
          <EmptyState title="아직 Proof Event가 없습니다" desc="AI Growth Center에서 Action을 승인·실행하고 결과를 기록하면 자동으로 생성됩니다." action={<Link href="/ax/growth" className="btn-primary">Action 처리하러 가기</Link>} />
        ) : (
          <ul className="stagger space-y-3">{proofs.map((p) => <ProofItem key={p.id} p={p} canConfirm={can(role, "confirm_proof")} onStatus={(status) => void saving.once(async () => {
            try { await run((s) => s.updateProof(p.id, { status, resultConfirmedAt: status === "RESULT_CONFIRMED" ? new Date().toISOString() : null })); toast(status === "RESULT_CONFIRMED" ? "결과를 확정했습니다" : "반려했습니다"); } catch (e) { toast(e instanceof Error ? e.message : "실패", "error"); }
          })} />)}</ul>
        )}
      </DataCard>

      <DataCard className="mt-5" title="증거 현황 — 운영 · 기업가치" collapsible defaultOpen={false} testId="evidence-status" info="12주 동안 쌓아야 할 운영 증거(Operating Evidence)와 기업가치 증거(Enterprise Value)의 현재 상태입니다.">
      <div className="grid gap-5 @4xl:grid-cols-2">
        {([["운영 증거 (Operating Evidence)", operating], ["기업가치 증거 (Enterprise Value)", enterprise]] as const).map(([title, items]) => (
          <div key={title}>
            <h3 className="mb-2 font-bold">{title}</h3>
            <ul className="space-y-2">
              {items.map(([name, desc, st]) => (
                <li key={name} className="flex items-start justify-between gap-3 rounded-xl bg-surface-muted px-4 py-3">
                  <span><span className="block font-semibold">{name}</span><span className="text-[0.86rem] text-ink-soft">{desc}</span></span>
                  <StatusBadge tone={EV_TONE[st]}>{st}</StatusBadge>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      </DataCard>

      <details className="ax-card group mt-5 p-4 @md:p-5 @3xl:p-6" data-testid="before-after">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[1.08rem] font-bold @md:text-[1.15rem]">
          운영 방식 Before / After (정성)
          <ChevronDown size={18} className="shrink-0 text-ink-soft transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="mt-4 grid gap-3 @3xl:grid-cols-2">
          {[
            ["데이터 확인", "채널 관리자 화면·엑셀에 분산", "한 화면에서 4주 판매·재고·고객 행동"],
            ["생산 판단", "경험 의존", "판매속도·재고일수 근거 + 사람 승인"],
            ["고객 반응", "외부 플랫폼에 흩어짐", "Finder·Passport·찜이 자사 DB로"],
            ["실행 추적", "구두 지시, 결과 기록 없음", "Action 5단계 + Proof Event"],
          ].map(([l, b, a]) => (
            <li key={l} className="rounded-xl border p-4" style={{ borderColor: "var(--border)" }}>
              <div className="font-bold">{l}</div>
              <div className="mt-2 grid gap-2 text-[0.88rem] @xl:grid-cols-2">
                <div className="rounded-lg bg-surface-muted p-2.5 text-ink-soft">Before · {b}</div>
                <div className="rounded-lg p-2.5 font-medium" style={{ background: "var(--primary-soft)", color: "var(--primary)" }}>After · {a}</div>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[0.8rem] text-ink-soft">정량 Before/After는 Baseline 확정 후 실측값으로만 표시합니다.</p>
      </details>

      {lockKpi && <BaselineLockModal kpi={lockKpi} range={range} onClose={() => setLockKpi(null)} />}
      {manual && <ManualProof onClose={() => setManual(false)} onSave={(p) => void saving.once(async () => {
        try { await run((s) => s.createProof({ ...p, actorName, actorRole: role, dataSource: "MANUAL", status: "RECORDED" })); toast("수동 Proof를 기록했습니다"); setManual(false); } catch (e) { toast(e instanceof Error ? e.message : "실패", "error"); }
      })} />}
    </div>
  );
}

function ProofItem({ p, canConfirm, onStatus }: { p: ProofEvent; canConfirm: boolean; onStatus: (s: ProofEvent["status"]) => void }) {
  const tone: Tone = p.status === "RESULT_CONFIRMED" ? "success" : p.status === "REJECTED" ? "neutral" : "info";
  return (
    <li className="rounded-2xl border p-4" style={{ borderColor: "var(--border)" }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge tone={tone}>{p.status === "RESULT_CONFIRMED" ? "결과 확정" : p.status === "REJECTED" ? "반려" : "측정중"}</StatusBadge>
        <StatusBadge tone="neutral">{PROOF_TYPE_LABEL[p.eventType] ?? p.eventType}</StatusBadge>
        <StatusBadge tone={p.dataSource === "SUPABASE LIVE" || p.dataSource === "MANUAL" ? "primary" : "warning"}>{p.dataSource}</StatusBadge>
        <span className="text-[0.8rem] text-ink-soft">{formatDateTimeKR(p.createdAt)} · {p.actorName}</span>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-[0.9rem] @3xl:grid-cols-2">
        <div><dt className="inline font-semibold">계기 · </dt><dd className="inline text-ink-soft">{p.trigger}</dd></div>
        <div><dt className="inline font-semibold">판단 ({p.decisionMethod}) · </dt><dd className="inline text-ink-soft">{p.decision}</dd></div>
        <div><dt className="inline font-semibold">승인 · </dt><dd className="inline text-ink-soft">{p.humanApproval}</dd></div>
        <div><dt className="inline font-semibold">실행 · </dt><dd className="inline text-ink-soft">{p.action}</dd></div>
        <div className="@3xl:col-span-2"><dt className="inline font-semibold">결과 · </dt><dd className="inline">{p.result}</dd></div>
      </dl>
      {(p.kpiBefore.length > 0 || p.kpiAfter.length > 0) && (
        <div className="mt-3 grid gap-2 text-[0.84rem] @xl:grid-cols-2">
          {[["KPI 이전", p.kpiBefore], ["KPI 이후", p.kpiAfter]].map(([t, list]) => (
            <div key={t as string} className="rounded-lg bg-surface-muted p-2.5">
              <div className="font-semibold">{t as string}</div>
              {(list as ProofEvent["kpiBefore"]).map((k) => <div key={k.label} className="flex justify-between"><span className="text-ink-soft">{k.label}</span><span className="tabular">{k.value}</span></div>)}
            </div>
          ))}
        </div>
      )}
      <ProofOutcome p={p} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {p.evidenceLink && <a href={p.evidenceLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[0.86rem] font-semibold" style={{ color: "var(--primary)" }}>증빙 <ExternalLink size={13} aria-hidden /></a>}
        {p.status === "RECORDED" && canConfirm && (
          <>
            <button className="btn-primary !min-h-[38px] text-[0.85rem]" onClick={() => onStatus("RESULT_CONFIRMED")}><CheckCircle2 size={15} aria-hidden /> 결과 확정</button>
            <button className="btn-secondary !min-h-[38px] text-[0.85rem]" onClick={() => onStatus("REJECTED")}><XCircle size={15} aria-hidden /> 반려</button>
          </>
        )}
        {p.status === "RECORDED" && !canConfirm && <span className="text-[0.8rem] text-ink-soft">결과 확정은 대표(OWNER) 권한</span>}
        {p.resultConfirmedAt && <span className="text-[0.8rem] text-ink-soft">확정 {formatDateTimeKR(p.resultConfirmedAt)}</span>}
      </div>
    </li>
  );
}

function ManualProof({ onClose, onSave }: { onClose: () => void; onSave: (p: Omit<ProofEvent, "id" | "createdAt" | "actorName" | "dataSource" | "status">) => void }) {
  const [f, setF] = useState({ trigger: "", decision: "", action: "", result: "", before: "", after: "", link: "" });
  const kv = (s: string) => s.split("\n").map((l) => l.split(":")).filter(([a, b]) => a?.trim() && b?.trim()).map(([label, value]) => ({ label: label.trim(), value: value.trim() }));
  const ok = f.trigger.trim() && f.decision.trim() && f.action.trim() && f.result.trim();
  return (
    <Modal open onClose={onClose} title="수동 Proof 기록" maxWidth="max-w-2xl">
      <p className="mb-3 text-[0.88rem] text-ink-soft">시스템 밖에서 한 판단·실행도 근거와 함께 기록합니다. 관찰된 사실만 입력하세요.</p>
      <div className="grid gap-3 @xl:grid-cols-2">
        {([["trigger", "Trigger (무엇을 보고)"], ["decision", "Decision (무엇을 결정)"], ["action", "Action (실제로 한 일)"], ["result", "Result (관찰된 결과)"]] as const).map(([k, l]) => (
          <div key={k}><label className="field-label" htmlFor={`mp-${k}`}>{l}</label><textarea id={`mp-${k}`} className="field" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
        ))}
        <div><label className="field-label" htmlFor="mp-before">KPI Before (줄마다 이름: 값)</label><textarea id="mp-before" className="field" placeholder="주간 취합 시간: 3시간" value={f.before} onChange={(e) => setF({ ...f, before: e.target.value })} /></div>
        <div><label className="field-label" htmlFor="mp-after">KPI After</label><textarea id="mp-after" className="field" value={f.after} onChange={(e) => setF({ ...f, after: e.target.value })} /></div>
        <div className="@xl:col-span-2"><label className="field-label" htmlFor="mp-link">증빙 링크 (선택)</label><input id="mp-link" className="field" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn-secondary" onClick={onClose}>취소</button>
        <button className="btn-primary" disabled={!ok} onClick={() => onSave({ eventType: "MANUAL", trigger: f.trigger.trim(), decision: f.decision.trim(), decisionMethod: "HUMAN", why: "", humanApproval: "수동 기록", action: f.action.trim(), result: f.result.trim(), kpiBefore: kv(f.before), kpiAfter: kv(f.after), evidenceLink: f.link.trim() || null })}>기록</button>
      </div>
    </Modal>
  );
}

/* 연결된 Action의 사후 성과 — 대표가 결과를 확정하기 전에 보는 참고 근거 */
function ProofOutcome({ p }: { p: ProofEvent }) {
  const m = useModel();
  const a = p.growthActionId ? m.snapshot.actions.find((x) => x.id === p.growthActionId) : undefined;
  return a ? <ActionOutcomeView action={a} compact /> : null;
}
