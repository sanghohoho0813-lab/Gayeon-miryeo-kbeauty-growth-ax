import type { DemandSignal } from "../types";
import { addDaysISO, todayISO } from "../date";

/* DEMO DATA — 국가별 수요 (PASS 60, D-178). 나라·거래처·수량·납기 모두 시연용이며 실제 주문이 아니다.
   네 가지 판정(재고로 충족·생산 추천·납기 불가·보류)이 모두 보이도록 Demo 상품의 재고·판매 예측에 맞춰 골랐다. */
export function demoDemandSignals(today = todayISO()): DemandSignal[] {
  const at = new Date(Date.parse(`${addDaysISO(today, -3)}T01:00:00Z`)).toISOString();
  const d = (id: string, country: string, productId: string, kind: DemandSignal["kind"], quantity: number, dueIn: number | null, counterparty: string, note: string | null = null): DemandSignal => ({
    id, country, productId, kind, quantity, dueOn: dueIn == null ? null : addDaysISO(today, dueIn), counterparty, note, status: "OPEN", createdAt: at, createdBy: "대표 (Demo)",
  });
  return [
    d("demo-dm-1", "국가 A (Demo)", "p-crm-01", "PREORDER", 800, 20, "바이어 A (Demo)", "라이브 방송 선주문 (Demo)"),
    d("demo-dm-2", "국가 A (Demo)", "p-ess-01", "PREORDER", 1500, 50, "바이어 A (Demo)"),
    d("demo-dm-3", "국가 A (Demo)", "p-ess-01", "INQUIRY", 600, 60, "바이어 C (Demo)", "박람회 상담 (Demo)"),
    d("demo-dm-4", "국가 B (Demo)", "p-amp-50", "PREORDER", 1200, 30, "바이어 B (Demo)"),
    d("demo-dm-5", "국가 B (Demo)", "p-cln-01", "PREORDER", 300, null, "바이어 B (Demo)", "납기 협의 중 (Demo)"),
    d("demo-dm-6", "국가 C (Demo)", "p-crm-01", "INQUIRY", 250, 25, "바이어 D (Demo)"),
  ];
}
