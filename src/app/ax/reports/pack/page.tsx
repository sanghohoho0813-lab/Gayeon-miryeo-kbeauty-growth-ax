"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { StatusBadge } from "@/components/ax/Cards";
import { useData, useModel } from "@/components/providers/DataProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { can, ROLE_LABEL } from "@/lib/permissions";
import { membersApi } from "@/lib/members";
import { DATA_SOURCE_LABEL, isLive } from "@/lib/config";
import { formatDateKR, formatDateTimeKR } from "@/lib/date";
import { formatChange, formatKpiValue } from "@/lib/evidence";
import { buildEvidencePack, MILESTONE_STATE_LABEL, pilotMilestones, packEventsFrom, packPeopleCsv, packProofsCsv, packWeeksCsv, withPackEvents, type DelegationSpan, type PackMember, type PackWeek } from "@/lib/evidence-pack";
import type { CustomerEvent } from "@/lib/types";
import { downloadCSV } from "@/lib/export";
import type { KpiKey, ProofStatus } from "@/lib/types";

/* 12주 실증 Evidence Pack (PASS 45, D-160) — EVIDENCE_PLAN의 마지막 산출물. 인쇄(PDF 저장)용 레이아웃.
   시스템에 기록된 사실만 모은다. 목표값·개선률을 만들지 않고, Baseline을 잠근 KPI만 변화를 보인다. */

const STATUS_LABEL: Record<ProofStatus, string> = { RESULT_CONFIRMED: "결과 확정", RECORDED: "측정중", REJECTED: "반려" };
const STATUS_TONE: Record<ProofStatus, "success" | "info" | "neutral"> = { RESULT_CONFIRMED: "success", RECORDED: "info", REJECTED: "neutral" };
const KPI_SHORT: Record<KpiKey, string> = { COST: "대응 리드타임 (시간)", REVENUE: "Finder→Passport (%)", SCALE: "완료 Action (건/주)" };
const n = (v: number | null) => (v == null ? "—" : v.toLocaleString());
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const spanText = (x: DelegationSpan) => (x.known ? `${pct(x.share)} (완료 ${x.known}건)` : "완료 없음");

export default function EvidencePackPage() {
  const m = useModel();
  const { source } = useData();
  const { role } = useSession();
  // Live는 평소 고객 행동을 최근 60일만 불러온다 — 12주 묶음에 필요한 앞 기간을 따로 불러와 합친다 (PASS 47, D-163)
  const need = useMemo(() => packEventsFrom(m.snapshot, m.today), [m]);
  const [extra, setExtra] = useState<{ from: string; events: CustomerEvent[] } | null>(null);
  const [extraState, setExtraState] = useState<"idle" | "loading" | "error">("idle");
  const [extraError, setExtraError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!need || !source?.loadCustomerEventsSince || extra?.from === need) return;
    let alive = true;
    setExtraState("loading");
    source.loadCustomerEventsSince(need)
      .then((events) => { if (alive) { setExtra({ from: need, events }); setExtraState("idle"); } })
      .catch((e: unknown) => { if (alive) { setExtraError(e instanceof Error ? e.message : String(e)); setExtraState("error"); } });
    return () => { alive = false; };
  }, [need, source, extra?.from, retry]);
  const snap = useMemo(() => (need && extra?.from === need ? withPackEvents(m.snapshot, extra.events, need) : m.snapshot), [m.snapshot, need, extra]);
  // 처리 당시 역할이 없는 기록(migration 012 전)은 지금 구성원 목록으로 보충 (PASS 48, D-164) — 목록은 대표·관리자만 볼 수 있다
  const listMembers = isLive && role !== "STAFF";
  const [members, setMembers] = useState<PackMember[] | null>(null);
  const [membersError, setMembersError] = useState("");
  useEffect(() => {
    if (!listMembers) return;
    let alive = true;
    membersApi.list()
      .then((list) => { if (alive) setMembers(list.map((x) => ({ email: x.email, role: x.role }))); })
      .catch((e: unknown) => { if (alive) setMembersError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [listMembers]);
  const p = useMemo(() => buildEvidencePack(snap, m.today, isLive, { members }), [snap, m.today, members]);
  const d = p.delegation;
  const milestones = useMemo(() => pilotMilestones(snap, p, m.today), [snap, p, m.today]);
  const file = (kind: string) => `miryeo_evidence_pack_${kind}_${m.today}${isLive ? "" : "_DEMO"}.csv`;
  const pilotLine = p.pilotStart
    ? p.currentWeek != null && p.currentWeek < 0 ? `Pilot 시작 전 (시작 ${formatDateKR(p.pilotStart)})` : `Pilot ${formatDateKR(p.pilotStart)} ~ ${formatDateKR(p.endOn)} · 지금 ${p.currentWeek! > 12 ? "12주 완료" : `Week ${p.currentWeek}`}`
    : "Pilot 시작일 미지정 — 최근 13주 참고";
  return (
    <div className="mx-auto max-w-[1040px]">
      <div data-print="hide" className="mb-5 flex flex-wrap items-center justify-between gap-3" data-testid="pack-toolbar">
        <Link href="/ax/reports" className="btn-ghost !min-h-[40px] text-[0.9rem]"><ArrowLeft size={16} aria-hidden /> 실증·Evidence</Link>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-secondary !min-h-[40px] text-[0.88rem]" disabled={p.weeks.length === 0} onClick={() => downloadCSV(file("weeks"), packWeeksCsv(p))} data-testid="pack-csv-weeks"><Download size={15} aria-hidden /> 주별 표 CSV</button>
          <button className="btn-secondary !min-h-[40px] text-[0.88rem]" disabled={p.proofs.length === 0} onClick={() => downloadCSV(file("proofs"), packProofsCsv(p))} data-testid="pack-csv-proofs"><Download size={15} aria-hidden /> Proof 목록 CSV</button>
          <button className="btn-secondary !min-h-[40px] text-[0.88rem]" disabled={p.people.length === 0} onClick={() => downloadCSV(file("people"), packPeopleCsv(p))} data-testid="pack-csv-people"><Download size={15} aria-hidden /> 처리 참여 CSV</button>
          <button className="btn-primary !min-h-[40px] text-[0.9rem]" onClick={() => window.print()}><Printer size={16} aria-hidden /> 인쇄 / PDF 저장</button>
        </div>
      </div>

      <article data-testid="evidence-pack" className="ax-card p-6 @3xl:p-9 print:!border-0 print:!p-0">
        <header className="border-b pb-5" style={{ borderColor: "var(--border)" }}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[0.82rem] font-bold tracking-wide text-ink-soft">MIRYEO BUSINESS AX · 12주 실증 EVIDENCE PACK</div>
              <h1 className="mt-1 text-[1.6rem] font-bold leading-tight">{p.orgName}</h1>
              <p className="tabular mt-1 text-[0.95rem]" data-testid="pack-period">{pilotLine}</p>
              {p.weeks.length > 0 && <p className="tabular text-[0.88rem] text-ink-soft">기록 기간 {formatDateKR(p.range.from)} ~ {formatDateKR(p.range.to)}</p>}
            </div>
            <div className="text-right text-[0.84rem]">
              <StatusBadge tone={isLive ? "success" : "warning"}>{DATA_SOURCE_LABEL}</StatusBadge>
              <div className="mt-1.5 text-ink-soft">AX OWNER {m.snapshot.org.axOwnerName || "REQUIRED / UNASSIGNED"}</div>
              <div className="text-ink-soft">작성 {formatDateTimeKR(new Date().toISOString())}</div>
            </div>
          </div>
          {!isLive && <p className="mt-3 rounded-lg p-2.5 text-[0.86rem] font-bold" style={{ background: "var(--warning-soft)", color: "var(--warning)" }} data-testid="pack-demo-warning">DEMO 데이터 — 시연용 예시입니다. 실증 자료로 제출할 수 없습니다.</p>}
          {need && extraState === "loading" && <p className="mt-3 rounded-lg bg-surface-muted p-2.5 text-[0.86rem]" role="status" data-testid="pack-events-loading">12주 고객 행동을 더 불러오는 중입니다. 끝나기 전까지 고객 숫자는 최근 60일만 셉니다.</p>}
          {need && extraState === "error" && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg p-2.5 text-[0.86rem]" style={{ background: "var(--danger-soft)", color: "var(--danger)" }} role="alert" data-testid="pack-events-error">
              <span className="min-w-0 flex-1 break-any">12주 고객 행동을 더 불러오지 못했습니다 — 고객 숫자는 최근 60일만 셉니다. ({extraError})</span>
              <button className="btn-secondary !min-h-[40px] text-[0.84rem]" data-print="hide" onClick={() => setRetry((r) => r + 1)}>다시 불러오기</button>
            </div>
          )}
          <p className="mt-3 text-[0.86rem] text-ink-soft">이 자료의 숫자는 모두 이 시스템에 기록된 판매·Action·Proof·고객 행동에서 계산했습니다. 목표값은 만들지 않으며, 기준값(Baseline)을 잠근 KPI만 변화를 표시합니다.</p>
        </header>

        {p.weeks.length === 0 ? (
          <p className="mt-6 rounded-xl bg-surface-muted p-4 text-[0.92rem]">Pilot 시작 전입니다. 시작일({formatDateKR(p.pilotStart)})부터 주별 기록이 쌓입니다.</p>
        ) : (
          <>
            <Section n={1} title="요약">
              <div className="grid grid-cols-2 gap-2 @xl:grid-cols-4" data-testid="pack-summary">
                <Stat label="Proof 결과 확정 (대표)" value={p.proofCounts.confirmed} />
                <Stat label="Proof 측정중" value={p.proofCounts.recorded} />
                <Stat label="완료 Action" value={p.operating.actionsDone} sub={`Proof까지 이어짐 ${p.operating.doneWithProof}`} />
                <Stat label="새 Action (RULE 감지)" value={p.operating.actionsCreated} />
                <Stat label="Action 상태 변경 기록" value={p.operating.statusChanges} />
                <Stat label="판매 기록 행" value={p.operating.salesRows} />
                <Stat label={p.customers.loadedFrom ? `고객 행동 (${formatDateKR(p.customers.loadedFrom)}부터)` : "고객 행동"} value={p.customers.events} sub={`실제 발생 ${p.customers.liveEvents.toLocaleString()}`} />
                <Stat label="Finder 완료 세션" value={p.customers.finderSessions} sub={`Passport 저장 ${p.customers.passportSessions}`} />
              </div>
              <h3 className="mt-4 text-[0.95rem] font-bold">12주 계획 판정 <span className="text-[0.8rem] font-normal text-ink-soft">(EVIDENCE_PLAN의 완료 판정을 기록으로)</span></h3>
              <div tabIndex={0} className="table-scroll mt-2" role="region" aria-label="12주 계획 판정">
                <table className="w-full text-[0.86rem]" data-testid="pack-milestones">
                  <thead><tr className="border-b text-left text-ink-soft" style={{ borderColor: "var(--border)" }}><th className="py-2 pr-3 font-semibold">단계</th><th className="py-2 pr-3 font-semibold">판정 기준</th><th className="py-2 pr-3 font-semibold">판정</th><th className="py-2 font-semibold">기록</th></tr></thead>
                  <tbody>{milestones.map((x) => <tr key={x.key} className="border-b align-top" style={{ borderColor: "var(--border)" }} data-state={x.state}><td className="tabular py-1.5 pr-3 font-semibold whitespace-nowrap">{x.title}</td><td className="py-1.5 pr-3">{x.criterion}</td><td className="py-1.5 pr-3 whitespace-nowrap font-semibold">{MILESTONE_STATE_LABEL[x.state]}</td><td className="tabular py-1.5 text-ink-soft">{x.detail}{x.metOn ? ` · ${formatDateKR(x.metOn)}` : ""}{x.endOn ? ` (단계 끝 ${formatDateKR(x.endOn)})` : ""}</td></tr>)}</tbody>
                </table>
              </div>
              <p className="mt-1.5 text-[0.8rem] text-ink-soft">'주 2회 이상 사용'처럼 이 시스템이 기록하지 않는 목표는 판정하지 않습니다.</p>
            </Section>

            <Section n={2} title={`Money KPI 3 — 기준값 대비${p.compareLabel ? ` (${p.compareLabel} 측정)` : ""}`}>
              <div tabIndex={0} className="table-scroll" role="region" aria-label="Money KPI 기준값 대비">
                <table className="w-full text-[0.88rem]" data-testid="pack-kpis">
                  <thead><tr className="border-b text-left text-ink-soft" style={{ borderColor: "var(--border)" }}><th className="py-2 pr-3 font-semibold">KPI</th><th className="py-2 pr-3 font-semibold">Baseline</th><th className="py-2 pr-3 font-semibold">{p.compareLabel || "측정"}</th><th className="py-2 pr-3 font-semibold">변화</th><th className="py-2 font-semibold">표본</th></tr></thead>
                  <tbody>
                    {p.kpis.map((k) => (
                      <tr key={k.key} className="border-b align-top" style={{ borderColor: "var(--border)" }} data-kpi={k.key}>
                        <td className="py-2 pr-3"><b>{k.key}</b> · {k.name}<div className="text-[0.76rem] text-ink-soft">{k.direction === "lower" ? "낮을수록 좋음" : "높을수록 좋음"}</div></td>
                        <td className="tabular py-2 pr-3">{k.baseline ? <>{formatKpiValue(k.baseline.value, k.unit)}<div className="text-[0.76rem] text-ink-soft">{formatDateKR(k.baseline.lockedAt)} 잠금</div></> : <span style={{ color: "var(--warning)" }}>REQUIRED</span>}</td>
                        <td className="tabular py-2 pr-3">{formatKpiValue(k.current, k.unit)}</td>
                        <td className="tabular py-2 pr-3" style={k.change ? { color: k.change.improved ? "var(--success)" : "var(--danger)" } : undefined}>{k.change ? `${formatChange(k.change, k.unit)} ${k.change.improved ? "개선" : "악화"}` : "-"}</td>
                        <td className="py-2 text-ink-soft">{k.sampleLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[0.8rem] text-ink-soft">TARGET은 고객 확정 전 설정하지 않습니다 (DO NOT INVENT). 표본이 5 미만이면 변화는 참고용입니다.{p.pilotStart ? " Week 0은 기준 주라 비교에서 뺍니다." : ""}</p>
            </Section>

            <Section n={3} title="주별 추이">
              <div className="grid gap-2.5 @2xl:grid-cols-3" data-testid="pack-trends">
                {(["COST", "REVENUE", "SCALE"] as KpiKey[]).map((key) => <Trend key={key} kpi={key} weeks={p.weeks} />)}
              </div>
              <div tabIndex={0} className="table-scroll mt-3" role="region" aria-label="주별 기록 표">
                <table className="w-full whitespace-nowrap text-[0.82rem]" data-testid="pack-weeks">
                  <thead>
                    <tr className="border-b text-left text-ink-soft" style={{ borderColor: "var(--border)" }}>
                      {["주차", "기간", "COST", "REVENUE", "SCALE", "Action 생성", "착수", "완료", "대표 외 완료", "Proof 기록", "확정", "판매 행", "고객 행동", "Finder 세션"].map((h) => <th key={h} className="py-2 pr-3 font-semibold">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {p.weeks.map((w) => (
                      <tr key={w.from} className="tabular border-b" style={{ borderColor: "var(--border)" }} data-week={w.week ?? w.label}>
                        <td className="py-1.5 pr-3 font-semibold">{w.label}{w.partial && <span className="ml-1 font-normal text-ink-soft">(진행 중)</span>}</td>
                        <td className="py-1.5 pr-3 text-ink-soft">{w.from.slice(5).replace("-", ".")}~{w.to.slice(5).replace("-", ".")}</td>
                        <td className="py-1.5 pr-3">{n(w.kpi.COST.value)}</td>
                        <td className="py-1.5 pr-3">{w.kpi.REVENUE.value == null ? "—" : `${w.kpi.REVENUE.value}%`}</td>
                        <td className="py-1.5 pr-3">{n(w.kpi.SCALE.value)}</td>
                        <td className="py-1.5 pr-3">{w.actionsCreated}</td>
                        <td className="py-1.5 pr-3">{w.actionsStarted}</td>
                        <td className="py-1.5 pr-3">{w.actionsDone}</td>
                        <td className="py-1.5 pr-3" data-testid="week-others">{w.actionsDone ? <>{w.doneByOthers}{w.doneRoleUnknown > 0 && <span className="text-ink-soft"> (모름 {w.doneRoleUnknown})</span>}</> : "—"}</td>
                        <td className="py-1.5 pr-3">{w.proofsRecorded}</td>
                        <td className="py-1.5 pr-3">{w.proofsConfirmed}</td>
                        <td className="py-1.5 pr-3">{w.salesRows.toLocaleString()}</td>
                        <td className="py-1.5 pr-3">{w.customerEvents == null ? <span className="text-ink-soft">불러오지 않음</span> : w.customerEvents.toLocaleString()}</td>
                        <td className="py-1.5">{w.finderSessions == null ? "—" : w.finderSessions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[0.8rem] text-ink-soft">COST = 그 주에 승인·착수된 Action이 생성부터 착수까지 걸린 평균 시간 · REVENUE = 그 주 Finder 완료 세션 중 Passport에 저장한 비율 · SCALE = 그 주 완료 수(진행 중인 주는 지난 날 기준 주 환산) · 대표 외 완료 = 관리자·직원이 완료한 수(역할을 모르면 '모름'으로 따로).  '—'는 측정할 기록이 없는 주입니다. 주별 REVENUE는 그 주 안에 Finder 완료와 Passport 저장이 모두 있는 세션만 셉니다 — 여러 주를 합친 §2 값은 주를 넘겨 저장한 세션도 들어가 더 높을 수 있습니다.</p>
            </Section>

            <Section n={4} title={`Proof 목록 (${p.proofs.length})`}>
              {p.proofs.length === 0 ? <Empty>이 기간에 기록된 Proof가 없습니다. Action을 승인·실행하고 결과를 기록하면 여기에 쌓입니다.</Empty> : (
                <ol className="space-y-2" data-testid="pack-proofs">
                  {p.proofs.map((x) => (
                    <li key={x.id} className="print-break-avoid rounded-xl border p-3.5 text-[0.88rem]" style={{ borderColor: "var(--border)" }} data-status={x.status}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone={STATUS_TONE[x.status]}>{STATUS_LABEL[x.status]}</StatusBadge>
                        <StatusBadge tone="neutral">{x.type}</StatusBadge>
                        <span className="tabular text-ink-soft">{formatDateKR(x.createdAt)} · {x.actor} · {x.dataSource}</span>
                      </div>
                      <dl className="mt-2 grid gap-x-4 gap-y-1 @xl:grid-cols-2">
                        <Row k="계기" v={x.trigger} /><Row k="판단" v={x.decision} /><Row k="실행" v={x.action} /><Row k="결과" v={x.result} />
                        {(x.before || x.after) && <Row k="KPI" v={`${x.before || "-"} → ${x.after || "-"}`} className="@xl:col-span-2" />}
                      </dl>
                      {x.confirmedAt && <p className="tabular mt-1 text-[0.8rem] text-ink-soft">대표 확정 {formatDateKR(x.confirmedAt)}</p>}
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-2 text-[0.8rem] text-ink-soft">실증 자료로 셀 수 있는 것은 대표(OWNER)가 결과를 확정한 Proof뿐입니다.</p>
            </Section>

            <Section n={5} title="기업가치 증거 — 측정된 것만">
              <ul className="space-y-2 text-[0.9rem]" data-testid="pack-enterprise">
                <Fact label="표준화된 업무 흐름" text={`Action 상태 변경 ${p.operating.statusChanges.toLocaleString()}건 기록 · 완료 ${p.operating.actionsDone}건 중 Proof까지 이어진 것 ${p.operating.doneWithProof}건`} />
                <Fact label="자사 고객 데이터" text={`고객 행동 ${p.customers.events.toLocaleString()}건 (실제 발생 ${p.customers.liveEvents.toLocaleString()}) · Finder 완료 ${p.customers.finderSessions}세션${p.customers.topConcerns.length ? ` · 많이 고른 고민 ${p.customers.topConcerns.map((c) => `${c.concern} ${c.count}`).join(", ")}` : ""}`} />
                <Fact label="반복 방문" text={`2일 이상 다른 날에 행동이 있는 방문 ${p.customers.repeatSessions} / ${p.customers.sessions}세션 · Passport 저장 후 다시 온 방문 ${p.customers.returnedAfterPassport}세션`} />
                <Fact label="대표 외 처리" text={d.othersKnown ? `완료 ${d.othersKnown}건 중 관리자·직원 ${d.done.ADMIN + d.done.STAFF}건 (${pct(d.othersShare)}) · 대표 ${d.done.OWNER} · 관리자 ${d.done.ADMIN} · 직원 ${d.done.STAFF}${d.done.unknown ? ` · 역할 확인 불가 ${d.done.unknown}` : ""}${d.trend ? ` · ${d.trend.early.label} ${spanText(d.trend.early)} → ${d.trend.recent.label} ${spanText(d.trend.recent)}` : ""}` : d.done.unknown ? `완료 ${d.done.unknown}건 — 처리한 사람의 역할을 확인할 수 없습니다` : "이 기간에 완료한 Action이 없습니다"} testId="pack-delegation" />
                <Fact label="기술자산 기록" text={p.techAssets.length ? p.techAssets.map((t) => `${t.kind} ${t.status}${t.referenceNo ? ` (${t.referenceNo})` : ""}`).join(" · ") : "기록된 상태 없음 — 사실 확인 전에는 표시하지 않습니다"} />
              </ul>
              <h3 className="mt-4 text-[0.95rem] font-bold">처리 참여 — 사람별 기록</h3>
              {p.people.length === 0 ? <Empty>이 기간에 Action을 처리하거나 Proof를 기록한 사람이 없습니다.</Empty> : (
                <div tabIndex={0} className="table-scroll mt-2" role="region" aria-label="사람별 처리 기록">
                  <table className="w-full text-[0.86rem]" data-testid="pack-people">
                    <thead><tr className="border-b text-left text-ink-soft" style={{ borderColor: "var(--border)" }}><th className="py-2 pr-3 font-semibold">이름(기록된 그대로)</th><th className="py-2 pr-3 font-semibold">역할</th><th className="py-2 pr-3 font-semibold">승인·착수</th><th className="py-2 pr-3 font-semibold">완료</th><th className="py-2 font-semibold">Proof 기록</th></tr></thead>
                    <tbody>{p.people.map((x) => <tr key={x.name} className="tabular border-b" style={{ borderColor: "var(--border)" }}><td className="py-1.5 pr-3">{x.name}</td><td className="py-1.5 pr-3" data-role={x.role ?? "unknown"} data-role-source={x.roleSource ?? "unknown"}>{x.role ? `${ROLE_LABEL[x.role]}${x.roleSource === "members" ? " *" : ""}` : <span className="text-ink-soft">확인 불가</span>}</td><td className="py-1.5 pr-3">{x.started}</td><td className="py-1.5 pr-3">{x.done}</td><td className="py-1.5">{x.proofs}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
              <p className="mt-2 text-[0.8rem] text-ink-soft" data-testid="pack-role-note">
                역할은 이름으로 짐작하지 않습니다 — 처리 당시 기록 {d.sources.recorded}건{d.sources.members > 0 && ` · 지금 구성원 목록 기준(*) ${d.sources.members}건`}{d.sources.name > 0 && ` · Demo 역할 이름 ${d.sources.name}건`} · 확인 불가 {d.sources.unknown}건 (착수·완료·Proof 기록).
                {d.sources.members > 0 && " 지금 구성원 목록 기준은 그동안 역할이 바뀌었으면 다를 수 있습니다."}
                {isLive && role === "STAFF" && " 구성원 목록은 대표·관리자만 볼 수 있어, 처리 당시 역할이 없는 기록은 '확인 불가'로 셉니다."}
                {membersError && ` 구성원 목록을 불러오지 못했습니다(${membersError}) — 처리 당시 역할이 없는 기록은 '확인 불가'로 셉니다.`}
                {d.trend == null && p.pilotStart && " 처음 4주(Week 1~4)와 최근 4주 비교는 Week 8부터 보입니다."}
              </p>
            </Section>

            <Section n={6} title="설명 순서 — 같은 증거, 두 가지 관점">
              <div className="grid gap-3 @2xl:grid-cols-2 text-[0.88rem]" data-testid="pack-story">
                <Story title="정책·보증 (현장 문제 → 실증)" items={[
                  ["현장 문제", "판매·재고·채널·고객 기록이 흩어져 판단이 늦음 — 대표 확인·현장 사례 필요"],
                  ["도입", p.pilotStart ? `Pilot ${formatDateKR(p.pilotStart)} 시작 · AX OWNER ${m.snapshot.org.axOwnerName || "미지정"}` : "Pilot 시작일 미지정"],
                  ["실사용", `Action ${p.operating.actionsCreated}건 감지 · 완료 ${p.operating.actionsDone}건${d.othersKnown ? `(대표 외 ${pct(d.othersShare)})` : ""} · 결과 확정 Proof ${p.proofCounts.confirmed}건 (§1·§4·§5)`],
                  ["효과", p.kpis.some((k) => k.change) ? p.kpis.filter((k) => k.change).map((k) => `${k.key} ${formatChange(k.change!, k.unit)}`).join(" · ") + " (§2)" : "Baseline을 잠근 뒤 실측으로 비교 (§2)"],
                  ["확산 가능성", "회사 계획 — 대표 답변 준비"],
                ]} />
                <Story title="투자 (반복 문제 → 표준 업무 → 자사 데이터)" items={[
                  ["반복되는 문제", "다채널·OEM 운영의 재고·생산·채널 판단 — 대표 확인 필요"],
                  ["표준화된 업무", `상태 변경 ${p.operating.statusChanges}건 · Proof까지 이어진 완료 ${p.operating.doneWithProof}건 (§5)`],
                  ["자사 고객 데이터", `고객 행동 ${p.customers.events.toLocaleString()}건 · 반복 방문 ${p.customers.repeatSessions}세션 (§5)`],
                  ["수익 구조", "단가·비용 자료 — 대표 답변 준비"],
                  ["확장", "SKU·채널이 늘 때 같은 흐름으로 처리 — 실측은 §3 주별 기록"],
                ]} />
              </div>
              <p className="mt-2 text-[0.8rem] text-ink-soft">'대표 확인 필요'·'대표 답변 준비'는 시스템 기록이 아닌 회사 사실·계획입니다. 정책 수치·제도 문구는 제출 시점에 공식 자료로 확인해 적습니다.</p>
            </Section>

            <Section n={7} title="데이터 출처·한계">
              <ul className="space-y-1.5 text-[0.88rem]" data-testid="pack-provenance">
                <li>Proof 출처: {Object.keys(p.provenance.proofBySource).length ? Object.entries(p.provenance.proofBySource).map(([k, v]) => `${k} ${v}건`).join(" · ") : "없음"}</li>
                <li>Action 판단 방식: {Object.keys(p.provenance.actionsByMethod).length ? Object.entries(p.provenance.actionsByMethod).map(([k, v]) => `${k} ${v}건`).join(" · ") : "없음"} (사람 승인 필수)</li>
                {p.gaps.map((g) => <li key={g} style={{ color: "var(--warning)" }}>{g}</li>)}
                {milestones.filter((x) => x.state === "missed").map((x) => <li key={x.key} style={{ color: "var(--warning)" }} data-testid="pack-gap-missed">12주 계획 {x.title} 미충족 — {x.detail}</li>)}
                {can(role, "manage_org") && !p.pilotStart && <li data-print="hide"><Link href="/ax/settings#pilot" className="font-semibold underline">설정에서 Pilot 시작일 지정 →</Link></li>}
              </ul>
            </Section>
          </>
        )}
      </article>
    </div>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="mb-3 text-[1.1rem] font-bold"><span className="tabular text-ink-soft">{n}.</span> {title}</h2>
      {children}
    </section>
  );
}
function Stat({ label, value, sub }: { label: string; value: number | string; sub?: string }) {
  return (
    <div className="rounded-xl bg-surface-muted px-3.5 py-3">
      <div className="text-[0.78rem] text-ink-soft">{label}</div>
      <div className="tabular mt-0.5 text-[1.2rem] font-bold">{typeof value === "number" ? value.toLocaleString() : value}</div>
      {sub && <div className="tabular text-[0.76rem] text-ink-soft">{sub}</div>}
    </div>
  );
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-surface-muted p-3.5 text-[0.88rem] text-ink-soft">{children}</p>;
}
function Row({ k, v, className = "" }: { k: string; v: string; className?: string }) {
  return <div className={`flex gap-2 ${className}`}><dt className="w-10 shrink-0 text-ink-soft">{k}</dt><dd className="min-w-0 break-any">{v || "-"}</dd></div>;
}
function Fact({ label, text, testId }: { label: string; text: string; testId?: string }) {
  return <li className="rounded-xl border px-3.5 py-2.5" style={{ borderColor: "var(--border)" }} data-testid={testId}><b>{label}</b><span className="ml-2 break-any text-ink-soft">{text}</span></li>;
}
function Story({ title, items }: { title: string; items: [string, string][] }) {
  return (
    <div className="print-break-avoid rounded-xl border p-3.5" style={{ borderColor: "var(--border)" }}>
      <h3 className="font-bold">{title}</h3>
      <ol className="mt-2 space-y-1.5">{items.map(([k, v], i) => <li key={k} className="flex gap-2"><span className="tabular shrink-0 font-semibold text-ink-soft">{i + 1}.</span><span><b>{k}</b> — <span className="break-any">{v}</span></span></li>)}</ol>
    </div>
  );
}

/** KPI 한 개의 주별 점 그래프 — 값이 없는 주는 비움. 낭독기에는 값 목록 */
function Trend({ kpi, weeks }: { kpi: KpiKey; weeks: PackWeek[] }) {
  const vals = weeks.map((w) => w.kpi[kpi].value);
  const nums = vals.filter((v): v is number => v != null);
  const max = Math.max(1, ...nums);
  const W = 240, H = 64, pad = 6;
  const x = (i: number) => pad + (weeks.length <= 1 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (weeks.length - 1));
  const y = (v: number) => H - pad - (v / max) * (H - 2 * pad);
  const label = `${KPI_SHORT[kpi]} 주별: ${weeks.map((w, i) => `${w.label} ${vals[i] == null ? "기록 없음" : vals[i]}`).join(", ")}`;
  let d = "";
  vals.forEach((v, i) => { if (v == null) return; d += `${d && vals[i - 1] != null ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; });
  return (
    <figure className="print-break-avoid rounded-xl border p-3" style={{ borderColor: "var(--border)" }} data-trend={kpi}>
      <figcaption className="text-[0.82rem] font-semibold"><b>{kpi}</b> <span className="text-ink-soft">{KPI_SHORT[kpi]}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1.5 h-16 w-full" role="img" aria-label={label} preserveAspectRatio="none">
        <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} stroke="var(--border)" strokeWidth="1" />
        {d && <path d={d} fill="none" stroke="var(--chart-1)" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
        {vals.map((v, i) => (v == null ? null : <circle key={i} cx={x(i)} cy={y(v)} r="2.6" fill="var(--chart-1)" />))}
      </svg>
      <p className="tabular mt-1 text-[0.76rem] text-ink-soft">{nums.length ? `기록 있는 주 ${nums.length}/${weeks.length} · 최근 ${vals.filter((v) => v != null).slice(-1)[0]}` : "기록 없음"}</p>
    </figure>
  );
}
