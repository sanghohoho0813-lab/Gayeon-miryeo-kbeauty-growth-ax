"use client";

import { useMemo, useState } from "react";
import { ChevronRight, Globe2, Pencil, Plus } from "lucide-react";
import { DataCard, StatusBadge, type Tone } from "./Cards";
import { EmptyState } from "./States";
import { Modal } from "./Modal";
import { toast } from "./Toast";
import { useData, useModel } from "@/components/providers/DataProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { can } from "@/lib/permissions";
import { isLive } from "@/lib/config";
import { useBusy } from "@/lib/use-busy";
import { formatDateKR } from "@/lib/date";
import { uuidv4 } from "@/lib/data/source";
import { KIND_LABEL, planCountryDemand, validateDemand, VERDICT_LABEL, type DemandPlan, type DemandRow, type DemandVerdict, type ProductDemand } from "@/lib/country-demand";
import type { DemandSignal } from "@/lib/types";

/* 국가별 수요 → 생산 판단 (PASS 60, D-178)
   토스형: 맨 위 판정 숫자 4개 → 상품마다 결론 한 줄(추천 생산·착수 마감 / 납기 협의 / 보류 이유) → 누르면 나라별 주문과 이유.
   계산은 src/lib/country-demand.ts (생산 착수 일정과 같은 예측 일판매·재고·안전일수·생산 단위). 결정은 사람이 한다. */

export const VERDICT_TONE: Record<DemandVerdict, Tone> = { PRODUCE: "warning", LATE: "danger", HOLD: "neutral", STOCK: "success" };
const ORDER: DemandVerdict[] = ["PRODUCE", "LATE", "HOLD", "STOCK"];
const md = (iso: string | null | undefined) => (iso ? formatDateKR(iso).slice(5) : "-");

export function useDemandPlan(): DemandPlan {
  const m = useModel();
  return useMemo(() => planCountryDemand({
    signals: m.snapshot.demandSignals ?? [],
    products: m.snapshot.products,
    available: (id) => m.metrics.get(id)?.availableStock ?? 0,
    forecastDaily: (id) => m.metrics.get(id)?.forecastDaily ?? 0,
    regular: (id) => { const mm = m.metrics.get(id); return mm && mm.leadTimeDays != null ? { recommendedOrder: mm.recommendedOrder, orderDeadline: mm.orderDeadline } : null; },
    plan: m.planning,
    today: m.today,
  }), [m]);
}

export function DemandTab() {
  const m = useModel();
  const { role } = useSession();
  const plan = useDemandPlan();
  const canEdit = can(role, "edit_master");
  const ready = m.snapshot.demandReady !== false;
  const [edit, setEdit] = useState<DemandSignal | null>(null);
  const blank = (): DemandSignal => ({ id: uuidv4(), country: "", productId: "", kind: "PREORDER", quantity: 0, dueOn: null, counterparty: null, note: null, status: "OPEN", createdAt: new Date().toISOString() });
  const add = canEdit && ready ? <button type="button" className="btn-primary !min-h-[40px] text-[0.88rem]" onClick={() => setEdit(blank())} data-testid="demand-add"><Plus size={16} aria-hidden /> 수요 추가</button> : null;

  return (
    <div className="space-y-5">
      <DataCard
        title="국가별 수요 → 생산 판단"
        info={<>나라별 <b>확정 선주문</b>과 <b>문의·예상</b>을 상품마다 모아, 납기 때 쓸 수 있는 재고(지금 재고 + 입고 예정 − 그때까지 평소 판매 − 안전 {m.planning.safetyDays}일분)와 맞댑니다. 부족하면 생산기간·최소수량·{m.planning.roundTo}개 단위로 추천하고, 납기까지 생산기간이 모자라면 &lsquo;납기 불가&rsquo;로 협의를 권합니다. 확정 선주문이 문의보다 먼저 재고를 씁니다. 가격·원가·나라별 상품 적합도와 문의의 확정 확률은 아직 계산하지 않습니다.</>}
        action={add}
        testId="demand-board"
      >
        {!ready && <p className="mb-3 rounded-xl px-3 py-2 text-[0.86rem]" style={{ background: "var(--warning-soft)", color: "var(--warning)" }} data-testid="demand-not-ready">Live 데이터베이스에 migration 013을 적용하면 입력할 수 있습니다</p>}
        {plan.rows.length === 0 ? (
          <EmptyState title="아직 입력한 수요가 없습니다" desc="박람회·바이어 문의나 확정된 선주문을 나라별로 넣으면, 재고와 생산 조건으로 판단합니다." action={add ?? undefined} />
        ) : (
          <>
            {/* 판정 숫자 4개 — 주문(줄) 건수 기준. 상품별 판단은 아래 */}
            <ul className="grid grid-cols-4 gap-1.5" data-testid="demand-counts">
              {ORDER.map((v) => (
                <li key={v} className="rounded-2xl px-2 py-2.5 text-center" style={{ background: "var(--surface-muted)" }} data-verdict={v}>
                  <span className="tabular block text-[1.3rem] font-extrabold leading-tight" style={plan.counts[v] && v !== "STOCK" && v !== "HOLD" ? { color: `var(--${VERDICT_TONE[v]})` } : undefined}>{plan.counts[v]}<span className="text-[0.78rem] font-bold">건</span></span>
                  <span className="block text-[0.76rem] font-semibold text-ink-soft">{VERDICT_LABEL[v]}</span>
                </li>
              ))}
            </ul>
            <h3 className="mb-2 mt-5 text-[0.95rem] font-bold">상품별 판단</h3>
            <ul className="space-y-2" data-testid="demand-products">
              {plan.products.map((p) => <ProductItem key={p.product.id} p={p} canEdit={canEdit && ready} onEdit={setEdit} />)}
            </ul>
          </>
        )}
      </DataCard>

      {plan.countries.length > 0 && (
        <DataCard title="나라별" testId="demand-countries">
          <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
            {plan.countries.map((c) => (
              <li key={c.country} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5" data-country={c.country}>
                <span className="flex min-w-0 items-center gap-2">
                  <Globe2 size={16} className="shrink-0 text-ink-soft" aria-hidden />
                  <span className="min-w-0">
                    <span className="block font-semibold">{c.country}</span>
                    <span className="tabular block text-[0.8rem] text-ink-soft">확정 {c.confirmedQty.toLocaleString()}개 · 문의 {c.inquiryQty.toLocaleString()}개 · 상품 {c.productIds.length}종</span>
                  </span>
                </span>
                <span className="flex flex-wrap gap-1">
                  {ORDER.filter((v) => c.counts[v] > 0).map((v) => <StatusBadge key={v} tone={VERDICT_TONE[v]}>{VERDICT_LABEL[v]} {c.counts[v]}</StatusBadge>)}
                </span>
              </li>
            ))}
          </ul>
        </DataCard>
      )}

      {edit && <DemandModal value={edit} isNew={!(m.snapshot.demandSignals ?? []).some((d) => d.id === edit.id)} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** 상품 한 줄 — 결론(추천 생산·착수 마감 / 납기 협의 / 보류) → 누르면 나라별 주문 */
function ProductItem({ p, canEdit, onEdit }: { p: ProductDemand; canEdit: boolean; onEdit: (d: DemandSignal) => void }) {
  const headline =
    p.verdict === "PRODUCE" ? `추천 생산 ${p.recommended.toLocaleString()}개 · ${md(p.startBy)}까지 착수`
    : p.verdict === "LATE" ? `부족 ${p.shortLate.toLocaleString()}개 — 납기 협의`
    : p.verdict === "HOLD" ? (p.rows.find((r) => r.verdict === "HOLD")?.reason.split(" — ")[0] ?? "보류")
    : "재고로 충족";
  const sub = [
    `확정 ${p.confirmedQty.toLocaleString()}개`,
    p.inquiryQty ? `문의 ${p.inquiryQty.toLocaleString()}개` : null,
    p.excess > 0 ? `최소수량·단위로 ${p.excess.toLocaleString()}개 더` : null,
    p.recommendedWithInquiry > p.recommended ? `문의 포함 시 ${p.recommendedWithInquiry.toLocaleString()}개` : null,
  ].filter(Boolean).join(" · ");
  return (
    <li data-demand-product={p.product.id} data-verdict={p.verdict}>
      <details className="group rounded-2xl border px-3.5 py-3" style={{ borderColor: "var(--border)" }}>
        <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1.5"><StatusBadge tone={VERDICT_TONE[p.verdict]}>{VERDICT_LABEL[p.verdict]}</StatusBadge><span className="font-semibold">{p.product.name}</span></span>
            <span className="tabular mt-1 block text-[1rem] font-bold leading-snug" data-testid="demand-headline">{headline}</span>
            <span className="tabular block text-[0.82rem] text-ink-soft">{sub}</span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-ink-soft transition-transform group-open:rotate-90" aria-hidden />
        </summary>
        <div className="mt-3 border-t pt-2" style={{ borderColor: "var(--border)" }}>
          <ul className="space-y-1">
            {p.rows.map((r) => <RowItem key={r.signal.id} r={r} canEdit={canEdit} onEdit={onEdit} />)}
          </ul>
          {p.regular && p.regular.recommendedOrder > 0 && (
            <p className="tabular mt-2 text-[0.8rem] text-ink-soft" data-testid="demand-regular">평소 판매용 추천은 따로 {p.regular.recommendedOrder.toLocaleString()}개 ({md(p.regular.orderDeadline)} 착수 마감 · OEM 생산 탭) — 같이 만들면 합쳐서 발주</p>
          )}
        </div>
      </details>
    </li>
  );
}

function RowItem({ r, canEdit, onEdit }: { r: DemandRow; canEdit: boolean; onEdit: (d: DemandSignal) => void }) {
  const s = r.signal;
  return (
    <li className="flex items-start gap-2 py-1.5" data-demand-row={s.id} data-verdict={r.verdict}>
      <span className="min-w-0 flex-1">
        <span className="tabular block text-[0.9rem] font-semibold">{s.country} · {KIND_LABEL[s.kind]} {s.quantity.toLocaleString()}개 · 납기 {md(s.dueOn)}</span>
        <span className="block text-[0.8rem] text-ink-soft"><span style={{ color: r.verdict === "LATE" ? "var(--danger)" : r.verdict === "PRODUCE" ? "var(--warning)" : undefined }} className="font-semibold">{VERDICT_LABEL[r.verdict]}</span> · {r.reason}{s.counterparty ? ` · ${s.counterparty}` : ""}</span>
      </span>
      {canEdit && <button type="button" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted" aria-label={`${s.country} ${KIND_LABEL[s.kind]} ${s.quantity}개 고치기`} onClick={() => onEdit(s)}><Pencil size={16} aria-hidden /></button>}
    </li>
  );
}

function DemandModal({ value, isNew, onClose }: { value: DemandSignal; isNew: boolean; onClose: () => void }) {
  const m = useModel();
  const { run } = useData();
  const { actorName } = useSession();
  const { busy, once } = useBusy(); // 두 번 누름에 같은 수요가 두 건 생기지 않게
  const [d, setD] = useState<DemandSignal>(value);
  const [askDelete, setAskDelete] = useState(false); // 지우기는 두 번 눌러 확인 (브라우저 확인 창 대신)
  const countries = [...new Set((m.snapshot.demandSignals ?? []).map((x) => x.country))];
  const err = validateDemand({ country: d.country, productId: d.productId, quantity: d.quantity, dueOn: d.dueOn });
  const save = (next: DemandSignal, msg: string) => once(async () => {
    try { await run((src) => src.upsertDemandSignal({ ...next, country: next.country.trim(), counterparty: next.counterparty?.trim() || null, note: next.note?.trim() || null, createdBy: next.createdBy ?? actorName })); toast(msg); onClose(); }
    catch (e) { toast(e instanceof Error ? e.message : "저장하지 못했습니다", "error"); }
  });
  return (
    <Modal open onClose={onClose} title={isNew ? "수요 추가" : "수요 고치기"} maxWidth="max-w-xl">
      <div className="grid gap-3 @xl:grid-cols-2" data-testid="demand-form">
        <div>
          <label className="field-label" htmlFor="dm-country">국가</label>
          <input id="dm-country" list="dm-country-list" className="field" placeholder="예: 중국" value={d.country} onChange={(e) => setD({ ...d, country: e.target.value })} />
          <datalist id="dm-country-list">{countries.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <div>
          <label className="field-label" htmlFor="dm-product">상품</label>
          <select id="dm-product" className="field" value={d.productId} onChange={(e) => setD({ ...d, productId: e.target.value })}>
            <option value="">상품 고르기</option>
            {m.snapshot.products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
          </select>
        </div>
        <fieldset className="@xl:col-span-2">
          <legend className="field-label">구분</legend>
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="구분">
            {(["PREORDER", "INQUIRY"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={d.kind === k} onClick={() => setD({ ...d, kind: k })} className="pressable min-h-[44px] rounded-xl border-2 text-[0.9rem] font-semibold" style={d.kind === k ? { borderColor: "var(--primary)", background: "var(--primary-soft)", color: "var(--primary)" } : { borderColor: "var(--border)" }}>{KIND_LABEL[k]}</button>
            ))}
          </div>
        </fieldset>
        <div><label className="field-label" htmlFor="dm-qty">수량 (개)</label><input id="dm-qty" className="field tabular" inputMode="numeric" value={d.quantity || ""} onChange={(e) => setD({ ...d, quantity: Number(e.target.value.replace(/[^0-9]/g, "")) || 0 })} /></div>
        <div><label className="field-label" htmlFor="dm-due">납기 희망일</label><input id="dm-due" type="date" className="field" value={d.dueOn ?? ""} onChange={(e) => setD({ ...d, dueOn: e.target.value || null })} /></div>
        <div><label className="field-label" htmlFor="dm-cp">거래처 (선택)</label><input id="dm-cp" className="field" maxLength={80} placeholder="예: 바이어 이름" value={d.counterparty ?? ""} onChange={(e) => setD({ ...d, counterparty: e.target.value })} /></div>
        <div><label className="field-label" htmlFor="dm-note">메모 (선택)</label><input id="dm-note" className="field" maxLength={200} placeholder="예: 라이브 방송 선주문" value={d.note ?? ""} onChange={(e) => setD({ ...d, note: e.target.value })} /></div>
      </div>
      {err && d.productId !== "" && <p className="mt-2 text-[0.85rem]" style={{ color: "var(--danger)" }}>{err}</p>}
      {!isLive && <p className="mt-2 text-[0.8rem] text-ink-soft">DEMO — 이 브라우저에만 저장</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {!isNew && (
          <>
            <button type="button" className="btn-ghost mr-auto" disabled={busy} style={askDelete ? { color: "var(--danger)" } : undefined} onClick={() => { if (!askDelete) { setAskDelete(true); return; } once(async () => { try { await run((src) => src.deleteDemandSignal(d.id)); toast("수요를 지웠습니다"); onClose(); } catch (e) { toast(e instanceof Error ? e.message : "지우지 못했습니다", "error"); } }); }} data-testid="demand-delete" title="잘못 넣은 것만 지우세요 — 출고·취소는 옆 버튼으로 표시">{askDelete ? "한 번 더 누르면 지웁니다" : "지우기"}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => save({ ...d, status: "DONE" }, "출고 완료로 표시했습니다 — 계산에서 뺍니다")} data-testid="demand-done">출고 완료</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => save({ ...d, status: "CANCELLED" }, "취소로 표시했습니다 — 계산에서 뺍니다")} data-testid="demand-cancel">취소됨</button>
          </>
        )}
        <button type="button" className="btn-primary" disabled={!!err || busy} onClick={() => save({ ...d, status: "OPEN" }, isNew ? "수요를 추가했습니다" : "수요를 고쳤습니다")} data-testid="demand-save">저장</button>
      </div>
    </Modal>
  );
}
