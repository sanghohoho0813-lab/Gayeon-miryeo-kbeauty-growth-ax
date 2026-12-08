import type { DataSnapshot } from "./data/source";
import type { CsvRow } from "./export";
import type { KpiKey, ProofEvent, ProofStatus } from "./types";
import { addDaysISO, daysBetween, todayISO } from "./date";
import { activeBaseline, compareToBaseline, MONEY_KPIS, measureKpi, PROOF_TYPE_LABEL, type DateRange, type MoneyKpiDef, type MoneyKpiMeasure } from "./evidence";

/* 12주 실증 Evidence Pack (PASS 45, D-160) — EVIDENCE_PLAN의 마지막 산출물 '12주 Proof 목록 + KPI Delta'.
   시스템에 기록된 사실만 모은다. 목표값·개선률을 만들지 않는다(Baseline을 잠근 KPI만 변화 표시).
   - 주 구간: Pilot 시작일이 있으면 Week 0~12(Week k = 시작일 + 7k일부터 7일). 없으면 오늘로 끝나는 최근 13주(참고용).
   - 주별 Money KPI는 실증 화면·주간 리포트와 같은 measureKpi로 센다.
   - Live는 고객 행동을 최근 60일만 불러온다(D-158) — 그 앞 주의 고객 숫자는 0이 아니라 null('불러오지 않음'). */

export const PACK_WEEKS = 12;

export interface PackWeek {
  /** Pilot 주차(0~12). Pilot 시작일이 없으면 null */
  week: number | null;
  label: string;
  from: string;
  /** 진행 중인 주는 오늘까지 */
  to: string;
  /** 진행 중인 주 — 7일이 다 차지 않음 */
  partial: boolean;
  days: number;
  kpi: Record<KpiKey, { value: number | null; sample: number }>;
  actionsCreated: number;
  actionsStarted: number;
  actionsDone: number;
  actionsDismissed: number;
  proofsRecorded: number;
  proofsConfirmed: number;
  salesRows: number;
  /** 고객 행동 수 · Finder 완료 세션 — 불러오지 않은 기간이면 null */
  customerEvents: number | null;
  finderSessions: number | null;
}

export interface PackKpi extends MoneyKpiDef {
  /** 비교 구간(최근 4주) 측정값 */
  current: number | null;
  sample: number;
  sampleLabel: string;
  baseline: ReturnType<typeof activeBaseline>;
  change: MoneyKpiMeasure["change"];
}

export interface PackProof {
  id: string;
  createdAt: string;
  type: string;
  status: ProofStatus;
  trigger: string;
  decision: string;
  action: string;
  result: string;
  before: string;
  after: string;
  actor: string;
  dataSource: ProofEvent["dataSource"];
  confirmedAt: string | null;
}

export interface PackPerson { name: string; started: number; done: number; proofs: number }

export interface EvidencePack {
  live: boolean;
  orgName: string;
  pilotStart: string | null;
  /** 지금 Pilot 주차 (시작 전이면 음수, 미지정이면 null) */
  currentWeek: number | null;
  /** 이 묶음이 다루는 기간 */
  range: DateRange;
  /** Week 12 끝 날 (Pilot 시작일이 있을 때) */
  endOn: string | null;
  weeks: PackWeek[];
  /** KPI 비교 구간 — 최근 4주(Pilot이면 Week 1 이후만) */
  compareRange: DateRange | null;
  compareLabel: string;
  kpis: PackKpi[];
  proofs: PackProof[];
  proofCounts: { confirmed: number; recorded: number; rejected: number };
  operating: {
    actionsCreated: number;
    actionsDone: number;
    /** 완료 Action 중 Proof까지 이어진 것 */
    doneWithProof: number;
    /** 상태 변경 기록 수 */
    statusChanges: number;
    salesRows: number;
  };
  customers: {
    /** null = 기간 일부를 불러오지 않음 */
    loadedFrom: string | null;
    events: number;
    liveEvents: number;
    sessions: number;
    finderSessions: number;
    passportSessions: number;
    /** 2일 이상 다른 날에 행동이 있는 방문(세션) */
    repeatSessions: number;
    /** Passport에 저장한 뒤 다른 날 다시 온 방문 */
    returnedAfterPassport: number;
    topConcerns: { concern: string; count: number }[];
  };
  people: PackPerson[];
  techAssets: { kind: string; status: string; title?: string; referenceNo?: string }[];
  provenance: { proofBySource: Record<string, number>; actionsByMethod: Record<string, number> };
  /** 기준값을 잠그지 않은 KPI 등 채워야 할 것 */
  gaps: string[];
}

const seoul = (iso: string) => todayISO(new Date(iso));
const inR = (iso: string, r: DateRange) => { const d = seoul(iso); return d >= r.from && d <= r.to; };
const dayIn = (d: string, r: DateRange) => d >= r.from && d <= r.to;
const snapText = (k: { label: string; value: string }[] | null | undefined) => (k ?? []).map((x) => `${x.label} ${x.value}`).join(" · ");

/** 주 구간 만들기 */
function weekRanges(pilotStart: string | null, today: string): { week: number | null; label: string; from: string; to: string; partial: boolean }[] {
  if (pilotStart) {
    const cur = Math.floor(daysBetween(pilotStart, today) / 7);
    const last = Math.min(PACK_WEEKS, cur);
    const out = [];
    for (let k = 0; k <= last; k++) {
      const from = addDaysISO(pilotStart, 7 * k);
      const end = addDaysISO(from, 6);
      out.push({ week: k, label: `Week ${k}`, from, to: end < today ? end : today, partial: end > today });
    }
    return out;
  }
  // Pilot 미지정 — 오늘로 끝나는 7일씩 13칸 (참고)
  return Array.from({ length: PACK_WEEKS + 1 }, (_, i) => {
    const to = addDaysISO(today, -7 * (PACK_WEEKS - i));
    return { week: null, label: i === PACK_WEEKS ? "최근 7일" : `${PACK_WEEKS - i}주 전`, from: addDaysISO(to, -6), to, partial: false };
  });
}

export function buildEvidencePack(s: DataSnapshot, today: string, live: boolean): EvidencePack {
  const pilotStart = s.org.pilotStartedOn ?? null;
  const currentWeek = pilotStart ? Math.floor(daysBetween(pilotStart, today) / 7) : null;
  const started = pilotStart != null && currentWeek != null && currentWeek >= 0;
  const ranges = started || !pilotStart ? weekRanges(started ? pilotStart : null, today) : [];
  const range: DateRange = ranges.length ? { from: ranges[0].from, to: ranges[ranges.length - 1].to } : { from: today, to: today };
  const eventsFrom = s.loadedSince?.customerEvents ? seoul(s.loadedSince.customerEvents) : null;
  const eventsCovered = (r: DateRange) => !eventsFrom || eventsFrom <= r.from;

  const weeks: PackWeek[] = ranges.map((w) => {
    const r = { from: w.from, to: w.to };
    const kpi = Object.fromEntries(MONEY_KPIS.map((d) => { const m = measureKpi(s, d.key, r); return [d.key, { value: m.value, sample: m.sample }]; })) as PackWeek["kpi"];
    const ev = s.actionEvents.filter((e) => inR(e.createdAt, r));
    const covered = eventsCovered(r);
    const ce = covered ? s.customerEvents.filter((e) => inR(e.createdAt, r)) : [];
    return {
      ...w, days: daysBetween(w.from, w.to) + 1, kpi,
      actionsCreated: s.actions.filter((a) => inR(a.createdAt, r)).length,
      actionsStarted: ev.filter((e) => e.toStatus === "IN_PROGRESS").length,
      actionsDone: ev.filter((e) => e.toStatus === "DONE").length,
      actionsDismissed: ev.filter((e) => e.toStatus === "DISMISSED").length,
      proofsRecorded: s.proofEvents.filter((p) => inR(p.createdAt, r)).length,
      proofsConfirmed: s.proofEvents.filter((p) => p.resultConfirmedAt && inR(p.resultConfirmedAt, r)).length,
      salesRows: s.sales.filter((x) => dayIn(x.saleDate, r)).length,
      customerEvents: covered ? ce.length : null,
      finderSessions: covered ? new Set(ce.filter((e) => e.eventType === "finder_complete").map((e) => e.sessionId)).size : null,
    };
  });

  // KPI 비교 구간 — 최근 4주. Pilot이면 Week 0(기준 주)은 빼고 Week 1부터
  let compareRange: DateRange | null = null;
  let compareLabel = "";
  if (pilotStart && started) {
    const cur = Math.min(PACK_WEEKS, currentWeek!);
    if (cur >= 1) {
      const fromWeek = Math.max(1, cur - 3);
      compareRange = { from: addDaysISO(pilotStart, 7 * fromWeek), to: weeks[weeks.length - 1].to };
      compareLabel = fromWeek === cur ? `Week ${cur}` : `Week ${fromWeek}~${cur}`;
    }
  } else if (!pilotStart) {
    compareRange = { from: addDaysISO(today, -27), to: today };
    compareLabel = "최근 28일";
  }
  const kpis: PackKpi[] = MONEY_KPIS.map((def) => {
    const m = compareRange ? measureKpi(s, def.key, compareRange) : { value: null, sample: 0, sampleLabel: "Week 1부터 측정" };
    const baseline = activeBaseline(s.baselines, def.key);
    return { ...def, current: m.value, sample: m.sample, sampleLabel: m.sampleLabel, baseline, change: compareToBaseline(def, m.value, baseline) };
  });

  const inPack = (iso: string) => ranges.length > 0 && inR(iso, range);
  const proofs: PackProof[] = s.proofEvents.filter((p) => inPack(p.createdAt)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((p) => ({
    id: p.id, createdAt: p.createdAt, type: PROOF_TYPE_LABEL[p.eventType] ?? p.eventType, status: p.status,
    trigger: p.trigger, decision: p.decision, action: p.action, result: p.result,
    before: snapText(p.kpiBefore), after: snapText(p.kpiAfter), actor: p.actorName, dataSource: p.dataSource, confirmedAt: p.resultConfirmedAt ?? null,
  }));

  const acts = s.actions.filter((a) => inPack(a.createdAt));
  const evs = s.actionEvents.filter((e) => inPack(e.createdAt));
  const doneIds = new Set(evs.filter((e) => e.toStatus === "DONE").map((e) => e.growthActionId));
  const proofActionIds = new Set(s.proofEvents.map((p) => p.growthActionId).filter(Boolean));

  // 고객 — 묶음 기간 중 불러온 범위만
  const custFrom = eventsFrom && eventsFrom > range.from ? eventsFrom : null;
  const cr: DateRange = { from: custFrom ?? range.from, to: range.to };
  const ce = ranges.length ? s.customerEvents.filter((e) => inR(e.createdAt, cr)) : [];
  const daysBySession = new Map<string, Set<string>>();
  const passportDay = new Map<string, string>();
  for (const e of ce) {
    const d = seoul(e.createdAt);
    (daysBySession.get(e.sessionId) ?? daysBySession.set(e.sessionId, new Set()).get(e.sessionId)!).add(d);
    if (e.eventType === "passport_save") { const prev = passportDay.get(e.sessionId); if (!prev || d < prev) passportDay.set(e.sessionId, d); }
  }
  const concern = new Map<string, number>();
  for (const e of ce) if (e.eventType === "finder_complete") for (const c of (Array.isArray(e.payload?.concerns) ? e.payload!.concerns as unknown[] : [])) if (typeof c === "string") concern.set(c, (concern.get(c) ?? 0) + 1);
  const sessionsOf = (t: string) => new Set(ce.filter((e) => e.eventType === t).map((e) => e.sessionId)).size;

  // 처리 참여자 — 상태를 바꾼 사람(착수·완료)과 Proof를 기록한 사람
  const people = new Map<string, PackPerson>();
  const person = (name: string) => people.get(name) ?? people.set(name, { name, started: 0, done: 0, proofs: 0 }).get(name)!;
  for (const e of evs) { if (e.toStatus === "IN_PROGRESS") person(e.actorName || "-").started++; if (e.toStatus === "DONE") person(e.actorName || "-").done++; }
  for (const p of s.proofEvents.filter((x) => inPack(x.createdAt))) person(p.actorName || "-").proofs++;

  const count = <T,>(list: T[], key: (x: T) => string) => list.reduce<Record<string, number>>((a, x) => { const k = key(x); a[k] = (a[k] ?? 0) + 1; return a; }, {});
  const gaps = [
    !pilotStart && "Pilot 시작일(Week 0) 미지정 — 설정 > 실증 운영에서 지정하면 Week 0~12로 정리됩니다",
    pilotStart && !started && "Pilot 시작 전입니다",
    !s.org.axOwnerName?.trim() && "AX OWNER(실증 책임자) 미지정",
    ...kpis.filter((k) => !k.baseline).map((k) => `${k.key} Baseline 미잠금 — 변화(개선률)를 표시하지 않습니다`),
    proofs.filter((p) => p.status === "RESULT_CONFIRMED").length === 0 && "대표가 결과를 확정한 Proof 없음",
    custFrom && `고객 행동은 ${custFrom}부터만 불러옵니다(최근 60일) — 그 앞 주의 고객 숫자는 비워 둡니다`,
  ].filter(Boolean) as string[];

  return {
    live, orgName: s.org.name, pilotStart, currentWeek, range,
    endOn: pilotStart ? addDaysISO(pilotStart, 7 * PACK_WEEKS + 6) : null,
    weeks, compareRange, compareLabel, kpis, proofs,
    proofCounts: { confirmed: proofs.filter((p) => p.status === "RESULT_CONFIRMED").length, recorded: proofs.filter((p) => p.status === "RECORDED").length, rejected: proofs.filter((p) => p.status === "REJECTED").length },
    operating: {
      actionsCreated: acts.length,
      actionsDone: doneIds.size,
      doneWithProof: [...doneIds].filter((id) => proofActionIds.has(id)).length,
      statusChanges: evs.length,
      salesRows: ranges.length ? s.sales.filter((x) => dayIn(x.saleDate, range)).length : 0,
    },
    customers: {
      loadedFrom: custFrom,
      events: ce.length,
      liveEvents: ce.filter((e) => e.origin === "live").length,
      sessions: daysBySession.size,
      finderSessions: sessionsOf("finder_complete"),
      passportSessions: sessionsOf("passport_save"),
      repeatSessions: [...daysBySession.values()].filter((d) => d.size >= 2).length,
      returnedAfterPassport: [...passportDay.entries()].filter(([sid, d]) => [...(daysBySession.get(sid) ?? [])].some((x) => x > d)).length,
      topConcerns: [...concern.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => ({ concern: c, count: n })),
    },
    people: [...people.values()].sort((a, b) => b.done + b.started + b.proofs - (a.done + a.started + a.proofs)),
    techAssets: s.techAssets.filter((t) => t.status !== "미확인").map((t) => ({ kind: t.kind, status: t.status, title: t.title, referenceNo: t.referenceNo })),
    provenance: { proofBySource: count(proofs, (p) => p.dataSource), actionsByMethod: count(acts, (a) => a.decisionMethod) },
    gaps,
  };
}

/** Live 고객 행동 보충 (PASS 47, D-163) — 묶음 기간이 평소 불러온 고객 행동(최근 60일)보다 앞에서 시작하면, 따로 불러올 시작 시각(ISO).
    필요 없으면 null (Demo · 기간 전체를 이미 불러옴 · Pilot 시작 전) */
export function packEventsFrom(s: DataSnapshot, today: string): string | null {
  const loaded = s.loadedSince?.customerEvents;
  if (!loaded) return null;
  const start = s.org.pilotStartedOn;
  if (start && daysBetween(start, today) < 0) return null;
  const from = start ?? addDaysISO(today, -(7 * PACK_WEEKS + 6));
  if (seoul(loaded) <= from) return null;
  return new Date(`${from}T00:00:00+09:00`).toISOString(); // 한국 자정
}

/** 따로 불러온 고객 행동을 합친 자료 — 같은 행은 한 번만, 불러온 범위도 그 시각으로 */
export function withPackEvents(s: DataSnapshot, events: DataSnapshot["customerEvents"], fromISO: string): DataSnapshot {
  const byId = new Map<string, DataSnapshot["customerEvents"][number]>();
  for (const e of [...events, ...s.customerEvents]) byId.set(e.id, e);
  const merged = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { ...s, customerEvents: merged, loadedSince: s.loadedSince ? { ...s.loadedSince, customerEvents: fromISO } : s.loadedSince };
}

/** 주별 표 CSV */
export function packWeeksCsv(p: EvidencePack): CsvRow[] {
  return p.weeks.map((w) => ({
    주차: w.label, 시작: w.from, 끝: w.to, 일수: w.days, 진행중: w.partial ? "예" : "",
    "COST 대응 리드타임(시간)": w.kpi.COST.value, "COST 표본(승인)": w.kpi.COST.sample,
    "REVENUE Finder→Passport(%)": w.kpi.REVENUE.value, "REVENUE 표본(Finder 세션)": w.kpi.REVENUE.sample,
    "SCALE 완료 Action(건/주)": w.kpi.SCALE.value, "SCALE 표본(완료)": w.kpi.SCALE.sample,
    "Action 생성": w.actionsCreated, "실행 착수": w.actionsStarted, 완료: w.actionsDone, "보류·제외": w.actionsDismissed,
    "Proof 기록": w.proofsRecorded, "Proof 결과 확정": w.proofsConfirmed, "판매 기록 행": w.salesRows,
    "고객 행동": w.customerEvents ?? "불러오지 않음", "Finder 완료 세션": w.finderSessions ?? "불러오지 않음",
  }));
}

/** Proof 목록 CSV */
export function packProofsCsv(p: EvidencePack): CsvRow[] {
  const STATUS: Record<ProofStatus, string> = { RESULT_CONFIRMED: "결과 확정", RECORDED: "측정중", REJECTED: "반려" };
  return p.proofs.map((x) => ({ 기록일: seoul(x.createdAt), 종류: x.type, 상태: STATUS[x.status], 계기: x.trigger, 판단: x.decision, 실행: x.action, 결과: x.result, 전: x.before, 후: x.after, 기록자: x.actor, 출처: x.dataSource, 확정일: x.confirmedAt ? seoul(x.confirmedAt) : "" }));
}
