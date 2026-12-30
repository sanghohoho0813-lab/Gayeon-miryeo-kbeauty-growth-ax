import type {
  ActionStatus,
  B2BAccount,
  BeautyProfile,
  Channel,
  CustomerEvent,
  CustomerEventType,
  CustomerProfile,
  ExportRecord,
  GrowthAction,
  GrowthActionCandidate,
  KpiBaseline,
  ActionEvent,
  CustomerAccount,
  CustomerPurchase,
  Inventory,
  OrgSettings,
  Product,
  ProductionPlan,
  ProofEvent,
  SalesRecord,
  Settlement,
  TechAsset,
  MonthlyTarget,
  ImportBatch,
  ImportKind,
  Role,
  DemandSignal,
} from "../types";
import type { DataMode } from "../config";

/* UI → Service(DataSource) → DEMO 또는 LIVE.
   화면 코드는 Demo 배열이나 Supabase를 직접 import하지 않는다. */

export interface DataSnapshot {
  org: OrgSettings;
  products: Product[];
  inventory: Inventory[];
  production: ProductionPlan[];
  channels: Channel[];
  sales: SalesRecord[];
  b2b: B2BAccount[];
  exports: ExportRecord[];
  customers: CustomerProfile[];
  customerEvents: CustomerEvent[];
  actions: GrowthAction[];
  actionEvents: ActionEvent[];
  proofEvents: ProofEvent[];
  techAssets: TechAsset[];
  /** 활성 + 이력(superseded) 전체 */
  baselines: KpiBaseline[];
  /** 고객 개인정보 — Live RLS상 OWNER/ADMIN만 (STAFF는 빈 배열) */
  customerAccounts: CustomerAccount[];
  customerPurchases: CustomerPurchase[];
  /** 정산·미수금 — OWNER/ADMIN만 */
  settlements: Settlement[];
  /** 월 매출 목표 — 조회 OWNER/ADMIN, 입력 OWNER (migration 008) */
  monthlyTargets: MonthlyTarget[];
  /** 국가별 수요 — 확정 선주문·문의 (PASS 60, migration 013). Live에서 013 전이면 빈 배열 */
  demandSignals?: DemandSignal[];
  /** 국가별 수요 저장 가능 (Live: migration 013 적용) */
  demandReady?: boolean;
  /** 파일 가져오기 기록 최근 50건 (PASS 28) — Live에서 migration 011 전이면 빈 배열 */
  importBatches?: ImportBatch[];
  /** 가져오기 기록·되돌리기 사용 가능 (Live: migration 011 적용) */
  importLogReady?: boolean;
  /** Demo 전용: 샘플 자료 연습 모드 (Demo 시드 없이 빈 상태에서 샘플 파일로 실제 업무 리허설) */
  practice?: boolean;
  /** 불러온 자료의 시작일 (Live만) — 판매는 최근 약 13개월, 고객 행동은 최근 60일만 불러온다.
      이보다 앞선 기간을 묻는 화면(사업화 자료 '작년', 고객 행동 '총 N건')은 이 범위를 밝힌다 (PASS 43, D-158) */
  loadedSince?: { sales: string; customerEvents: string };
  loadedAt: string;
}

export interface TrackInput {
  sessionId: string;
  eventType: CustomerEventType;
  productId?: string | null;
  payload?: Record<string, unknown>;
}

export interface ActionTransition {
  from: ActionStatus | null;
  to: ActionStatus;
  note?: string;
  actorName: string;
  /** Demo가 기록에 남기는 역할. Live는 보내지 않는다 — 서버가 로그인 계정의 역할로 채운다(위장 불가, migration 012) */
  actorRole?: Role;
}

export interface DataSource {
  mode: DataMode;
  loadAx(): Promise<DataSnapshot>;
  loadPublicProducts(): Promise<Product[]>;
  /** 고객 행동을 이 시각부터 모두 (나눠 받기). Live 전용 — 평소 화면은 최근 60일만 불러오므로, 더 긴 기간이 필요한 화면(12주 Evidence Pack)이 따로 부른다 (PASS 47, D-163).
      Demo는 처음부터 모두 가지고 있어 없음 */
  loadCustomerEventsSince?(fromISO: string): Promise<CustomerEvent[]>;
  subscribe(cb: () => void): () => void;

  upsertProduct(p: Product): Promise<void>;
  upsertInventory(i: Inventory): Promise<void>;
  upsertChannel(c: Channel): Promise<void>;
  upsertProduction(p: ProductionPlan): Promise<void>;
  upsertB2B(b: B2BAccount): Promise<void>;
  /** batchId: 파일 가져오기 기록(되돌리기용) · onProgress: 나눠 저장할 때 진행 (Live 500행 단위) */
  addSales(rows: Omit<SalesRecord, "id">[], opts?: { batchId?: string | null; onProgress?: (done: number, total: number) => void }): Promise<number>;
  /** 파일 가져오기 기록 만들기 — 기록을 쓸 수 없으면(Live migration 011 전) null, 가져오기는 그대로 진행 */
  createImportBatch(b: { kind: ImportKind; fileName: string; rowCount: number; actorName?: string }): Promise<string | null>;
  /** 그 파일로 들어온 판매·정산만 한 번에 삭제 (대표·관리자, Live: 한 트랜잭션 RPC undo_import) */
  undoImport(batchId: string): Promise<{ sales: number; settlements: number }>;
  /** 판매 행 삭제 — 대표·관리자 (DB 정책 sales_delete). 데이터 품질 점검의 잘못 들어온 행 정리용 */
  deleteSales(ids: string[]): Promise<number>;
  /** 판매 1건 고치기 — 날짜·수량·매출만 (PASS 33, D-114). 대표·관리자 (DB 정책 sales_modify) */
  updateSale(id: string, patch: Pick<SalesRecord, "saleDate" | "units" | "revenue">): Promise<void>;

  createActions(c: GrowthActionCandidate[]): Promise<void>;
  updateAction(id: string, patch: Partial<GrowthAction>, t: ActionTransition): Promise<void>;
  createProof(p: Omit<ProofEvent, "id" | "createdAt">): Promise<void>;
  updateProof(id: string, patch: Partial<ProofEvent>): Promise<void>;
  setProductFeatured(productId: string, until: string | null): Promise<void>;

  upsertTechAsset(t: TechAsset): Promise<void>;
  updateOrg(patch: Partial<OrgSettings>): Promise<void>;
  lockBaseline(b: Omit<KpiBaseline, "id" | "lockedAt" | "supersededAt">): Promise<void>;
  upsertSettlement(s: Settlement): Promise<void>;
  upsertMonthlyTarget(t: MonthlyTarget): Promise<void>;
  /** 국가별 수요 추가·고치기·출고/취소 표시 (PASS 60) — 대표·관리자 (DB 정책 demand_modify) */
  upsertDemandSignal(d: DemandSignal): Promise<void>;
  /** 잘못 넣은 수요 지우기 — 대표·관리자 */
  deleteDemandSignal(id: string): Promise<void>;
  deleteMonthlyTarget(month: string): Promise<void>;
  /** 운영자가 고객 구매를 기록 (source=STAFF) */
  addStaffPurchase(p: Omit<CustomerPurchase, "id" | "createdAt" | "source">): Promise<void>;

  trackEvent(e: TrackInput): Promise<void>;
  saveBeautyResult(sessionId: string, profile: BeautyProfile, productIds: string[], reasons: Record<string, string>, customerUserId?: string | null): Promise<void>;

  /** Demo 전용 — Live에서는 호출 불가 */
  reset(): Promise<void>;
}

/** DB uuid 컬럼용 v4 UUID (비보안 컨텍스트에서도 동작) */
export function uuidv4(): string {
  const c = globalThis.crypto;
  if (c && "randomUUID" in c) {
    try { return c.randomUUID(); } catch { /* insecure context */ }
  }
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function newId(prefix = "id"): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    try {
      return crypto.randomUUID();
    } catch {
      /* insecure context */
    }
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
