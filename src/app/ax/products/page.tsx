"use client";

import { DemandTab } from "@/components/ax/DemandBoard";
import { Suspense, useEffect, useState } from "react";
import { deadlineLabel } from "@/lib/scenario";
import { useBusy } from "@/lib/use-busy";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, Copy, ListChecks, Pencil, Search, X } from "lucide-react";
import { useNarrow } from "@/lib/use-narrow";
import { PageHeader } from "@/components/ax/PageHeader";
import { DataCard, InsightCard, StatusBadge, saleStatusTone, stockStatusTone } from "@/components/ax/Cards";
import { Drawer, Modal } from "@/components/ax/Modal";
import { WeeklyTrend } from "@/components/ax/LazyCharts";
import { AiReadyButton, AI_SPECS } from "@/components/ax/AiReady";
import { DataFreshness } from "@/components/ax/DataFreshness";
import { EmptyState } from "@/components/ax/States";
import { Tabs } from "@/components/ax/Tabs";
import { toast } from "@/components/ax/Toast";
import { ProductVisual } from "@/components/shared/ProductVisual";
import { Fold } from "@/components/ax/InfoTip";
import { CoverBarFor, ScenarioButton } from "@/components/ax/ProductionPlanner";
import { useListView, ViewToggle } from "@/components/ax/ListView";
import { StocktakeDrawer } from "@/components/ax/Stocktake";
import { useData, useModel } from "@/components/providers/DataProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { can } from "@/lib/permissions";
import { coverDaysText, formatKRW, formatPct, formatPrice, growthText, planBasisText, productInsight, saleStatusOf, sum, weeklyUnits, type ProductMetrics } from "@/lib/analytics";
import { formatDateKR } from "@/lib/date";
import { matchesQuery } from "@/lib/search";
import { copyText } from "@/lib/clipboard";
import { isLive } from "@/lib/config";
import { groupByPartner, productionRequestText, UNASSIGNED_PARTNER } from "@/lib/production-request";
import type { Inventory, Product } from "@/lib/types";

const TABS = [
  { id: "products", label: "상품" },
  { id: "inventory", label: "재고" },
  { id: "production", label: "OEM 생산" },
  { id: "demand", label: "국가별 수요" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function Inner() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (params.get("tab") as TabId) || "products";
  const [selected, setSelected] = useState<Product | null>(null);
  // 빠른 이동(?p=상품ID) → 해당 상품 상세를 바로 연다
  const mm = useModel();
  const pid = params.get("p");
  useEffect(() => {
    const p = pid ? mm.snapshot.products.find((x) => x.id === pid) : undefined;
    if (p) setSelected(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid]);
  const closeDrawer = () => { setSelected(null); if (pid) router.replace(`/ax/products?tab=${tab}`, { scroll: false }); };
  return (
    <div>
      <PageHeader title="상품·재고·생산" description="SKU별 판매·재고·OEM 생산 흐름을 확인하고 재고를 바로 갱신합니다. 신규 입력·CSV는 데이터 관리에서 합니다." actions={<><AiReadyButton spec={AI_SPECS.inventory} /><DataFreshness /></>} />
      <Tabs tabs={TABS} value={tab} onChange={(t) => router.replace(`/ax/products?tab=${t}`, { scroll: false })} />
      {tab === "products" && <ProductsTab onSelect={setSelected} />}
      {tab === "inventory" && <InventoryTab key={params.get("status") ?? ""} initialStatus={params.get("status")} onSelect={setSelected} />}
      {tab === "production" && <ProductionTab />}
      {tab === "demand" && <DemandTab />}
      <ProductDrawer product={selected} onClose={closeDrawer} />
    </div>
  );
}

export default function ProductsPage() {
  return <Suspense><Inner /></Suspense>;
}

/* 상품 목록 — 검색(이름·SKU·초성)·정렬 (PASS 30, D-097). 정렬은 이 브라우저에 기억, 검색어는 화면을 떠나면 지움 */
type SortKey = "default" | "units" | "growth" | "stock" | "margin" | "price" | "cost" | "name";
const SORTS: { key: SortKey; label: string; dir: 1 | -1; fin?: boolean }[] = [
  { key: "default", label: "기본 순서", dir: 1 },
  { key: "units", label: "4주 판매 많은 순", dir: -1 },
  { key: "growth", label: "판매 증가율 높은 순", dir: -1 },
  { key: "stock", label: "재고 적은 순", dir: 1 },
  { key: "margin", label: "마진율 높은 순", dir: -1, fin: true },
  { key: "price", label: "판매가 높은 순", dir: -1 },
  { key: "name", label: "이름 순", dir: 1 },
];
const SORT_KEY = "miryeo-products-sort";

function ProductsTab({ onSelect }: { onSelect: (p: Product) => void }) {
  const m = useModel();
  const { role } = useSession();
  const fin = can(role, "view_financials");
  const [category, setCategory] = useState("전체");
  const [q, setQ] = useState("");
  const [sort, setSortState] = useState<{ key: SortKey; dir: 1 | -1 }>(() => {
    try { const v = JSON.parse(localStorage.getItem(SORT_KEY) ?? "null"); if (v && SORTS.some((x) => x.key === v.key) && (v.dir === 1 || v.dir === -1)) return v; } catch { /* 기본값 */ }
    return { key: "default", dir: 1 };
  });
  const setSort = (v: { key: SortKey; dir: 1 | -1 }) => { setSortState(v); try { localStorage.setItem(SORT_KEY, JSON.stringify(v)); } catch { /* 저장 안 돼도 동작 */ } };
  const narrow = useNarrow();
  const products = m.snapshot.products;
  if (products.length === 0) return <EmptyState title="상품이 없습니다" action={<Link href="/ax/data" className="btn-primary">상품 등록</Link>} />;
  const categories = ["전체", ...Array.from(new Set(products.map((p) => p.category)))];
  const key = sort.key === "margin" && !fin ? "default" : sort.key; // 재무 권한 없으면 마진 정렬 무시
  const val = (p: Product): number | string => {
    const mm = m.metrics.get(p.id)!;
    switch (key) {
      case "units": return mm.recent4wUnits;
      case "growth": return mm.prev4wUnits > 0 ? mm.growthRate : -Infinity; // 이전 판매 없는 신규는 맨 뒤
      case "stock": return mm.currentStock;
      case "margin": return mm.marginRate ?? -Infinity;
      case "price": return p.price;
      case "cost": return p.cost ?? -Infinity;
      case "name": return p.name;
      default: return 0;
    }
  };
  const filtered = products.filter((p) => (category === "전체" || p.category === category) && matchesQuery(q, p.name, p.sku, p.category, p.line));
  const list = key === "default" ? filtered : [...filtered].sort((a, b) => {
    const x = val(a), y = val(b);
    const c = typeof x === "string" ? x.localeCompare(String(y), "ko") : (x as number) - (y as number);
    return c * sort.dir || a.name.localeCompare(b.name, "ko");
  });
  // 표 머리 누르기: 같은 열이면 방향 바꾸기, 다른 열이면 그 열의 기본 방향
  const header = (k: SortKey, label: string) => {
    const active = key === k;
    const def = SORTS.find((x) => x.key === k)?.dir ?? (k === "cost" ? -1 : 1);
    return (
      <th className="py-1.5 pr-2 font-semibold" aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button type="button" className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 -mx-2 hover:bg-surface-muted hover:text-ink" style={active ? { color: "var(--text-primary)" } : undefined} onClick={() => setSort(active ? { key: k, dir: sort.dir === 1 ? -1 : 1 } : { key: k, dir: def })} data-sort={k}>
          {label}
          {active ? (sort.dir === 1 ? <ArrowUp size={13} aria-hidden /> : <ArrowDown size={13} aria-hidden />) : <ArrowUpDown size={13} className="opacity-40" aria-hidden />}
        </button>
      </th>
    );
  };
  // 이전 4주 판매가 없으면 성장률 대신 '신규' — 숫자를 만들지 않는다 (D-154)
  const growth = (mm: ProductMetrics) => <b className="font-semibold" style={{ color: mm.newSales || mm.prev4wUnits <= 0 ? "var(--text-secondary)" : mm.growthRate >= 0 ? "var(--success)" : "var(--danger)" }}>{growthText(mm)}</b>;
  const demo = (p: Product) => p.isDemo && <span className="badge !px-1.5 !py-0 align-middle text-[0.68rem]" style={{ background: "var(--warning-soft)", color: "var(--warning)" }}>DEMO</span>;
  const filteredOut = q || category !== "전체";
  return (
    <DataCard title={<>상품 목록 <span className="tabular text-ink-soft">({filteredOut ? `${list.length} / ${products.length}` : products.length})</span></>}>
      <div className="mb-3 flex flex-col gap-2 @xl:flex-row @xl:items-center" data-testid="product-toolbar">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">상품 검색</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" aria-hidden />
          <input type="search" className="field !min-h-[42px] !pl-9 !pr-9" placeholder="이름·상품코드 검색 (초성 가능: ㅇㅍ)" value={q} onChange={(e) => setQ(e.target.value)} data-testid="product-search" enterKeyHint="search" />
          {q && <button type="button" className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted" onClick={() => setQ("")} aria-label="검색어 지우기"><X size={15} aria-hidden /></button>}
        </label>
        <div className="flex gap-2">
          <select className="field !min-h-[42px] min-w-0 flex-1 @xl:!w-auto @xl:flex-none" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="카테고리">
            {categories.map((c) => <option key={c} value={c}>{c === "전체" ? "카테고리 전체" : c}</option>)}
          </select>
          <select className="field !min-h-[42px] min-w-0 flex-1 @xl:!w-auto @xl:flex-none" value={SORTS.some((x) => x.key === key) ? key : "default"} onChange={(e) => { const s2 = SORTS.find((x) => x.key === e.target.value)!; setSort({ key: s2.key, dir: s2.dir }); }} aria-label="정렬" data-testid="product-sort">
            {SORTS.filter((x) => !x.fin || fin).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </div>
      </div>
      {list.length === 0 ? (
        <div className="rounded-xl bg-surface-muted px-4 py-6 text-center text-[0.92rem]" data-testid="product-empty-search">
          <p className="font-semibold">{q ? <>&lsquo;{q}&rsquo;에 맞는 상품이 없습니다</> : "이 카테고리에 상품이 없습니다"}</p>
          <button type="button" className="btn-secondary mt-3 !min-h-[40px] text-[0.86rem]" onClick={() => { setQ(""); setCategory("전체"); }}>검색·카테고리 지우기</button>
        </div>
      ) : narrow ? (
        // 모바일: 표 대신 상품 카드 (PASS 13) → 판매가는 이름 줄 오른쪽(쇼핑 목록처럼), 숫자는 두 줄(마진·재고 / 4주 판매·상태), 공개는 기본이라 비공개만 표시 (PASS 30)
        <ul className="space-y-2" data-testid="product-cards">
          {list.map((p) => {
            const mm = m.metrics.get(p.id)!;
            return (
              <li key={p.id}>
                <button onClick={() => onSelect(p)} className="row-hover flex w-full items-start gap-2.5 rounded-xl border p-3 text-left" style={{ borderColor: "var(--border)" }} data-product-card={p.sku}>
                  <span className="h-14 w-11 shrink-0 rounded-lg bg-surface-muted p-1" aria-hidden><ProductVisual category={p.category} variant={p.id.length} productId={p.id} className="h-full" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 leading-snug"><span className="font-semibold">{p.name}</span> {demo(p)}</span>
                      <span className="tabular shrink-0 text-[0.9rem] font-bold">{formatPrice(p.price)}</span>
                    </span>
                    <span className="block truncate text-[0.78rem] text-ink-soft">{p.sku} · {p.category}</span>
                    <span className="tabular mt-1 block text-[0.82rem]">
                      {fin && <><span className="text-ink-soft">마진 </span>{mm.marginRate != null ? `${Math.round(mm.marginRate * 100)}%` : "-"}<span className="text-ink-soft"> · </span></>}<span className="text-ink-soft">재고 </span>{mm.currentStock.toLocaleString()}
                    </span>
                    <span className="tabular mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.82rem]">
                      <span><span className="text-ink-soft">4주 판매 </span>{mm.recent4wUnits.toLocaleString()} {growth(mm)}</span>
                      <StatusBadge tone={saleStatusTone(saleStatusOf(mm))}>{saleStatusOf(mm)}</StatusBadge>
                      {!p.isPublished && <StatusBadge tone="neutral">비공개</StatusBadge>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
      <div tabIndex={0} className="table-scroll">
        <table className="text-[0.93rem]">
          <thead>
            <tr className="border-b text-left text-[0.82rem] text-ink-soft" style={{ borderColor: "var(--border)" }}>
              {header("name", "제품")}<th className="py-2.5 pr-4 font-semibold">카테고리</th>{header("price", "판매가")}
              {fin && <>{header("cost", "원가")}{header("margin", "마진율")}</>}
              {header("stock", "재고")}{header("units", "4주 판매")}<th className="py-2.5 pr-4 font-semibold">상태</th><th className="py-2.5 font-semibold">고객 노출</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const mm = m.metrics.get(p.id)!;
              return (
                <tr key={p.id} className="row-hover cursor-pointer border-b" style={{ borderColor: "var(--border)" }} onClick={() => onSelect(p)}>
                  <td className="py-3 pr-4">
                    <div className="flex items-center gap-3">
                      <div className="h-11 w-9 shrink-0 rounded-lg bg-surface-muted p-1"><ProductVisual category={p.category} variant={p.id.length} productId={p.id} className="h-full" /></div>
                      {/* 키보드로도 상세를 열 수 있게 이름을 버튼으로 (행 클릭은 마우스용 — PASS 30) */}
                      <div><button type="button" className="text-left font-semibold hover:underline" onClick={(e) => { e.stopPropagation(); onSelect(p); }}>{p.name}</button> {demo(p)}<div className="text-[0.78rem] text-ink-soft">{p.sku}</div></div>
                    </div>
                  </td>
                  <td className="py-3 pr-4">{p.category}</td>
                  <td className="tabular py-3 pr-4">{formatPrice(p.price)}</td>
                  {fin && <><td className="tabular py-3 pr-4 text-ink-soft">{p.cost != null ? formatPrice(p.cost) : "미입력"}</td><td className="tabular py-3 pr-4 font-semibold">{mm.marginRate != null ? `${Math.round(mm.marginRate * 100)}%` : "-"}</td></>}
                  <td className="tabular py-3 pr-4">{mm.currentStock.toLocaleString()}</td>
                  <td className="tabular py-3 pr-4">{mm.recent4wUnits.toLocaleString()} {growth(mm)}</td>
                  <td className="py-3 pr-4"><StatusBadge tone={saleStatusTone(saleStatusOf(mm))}>{saleStatusOf(mm)}</StatusBadge></td>
                  <td className="py-3">{p.isPublished ? <StatusBadge tone="success">공개</StatusBadge> : <StatusBadge tone="neutral">비공개</StatusBadge>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
    </DataCard>
  );
}

/* 재고 정렬 (PASS 31, D-100) — 기본은 소진 빠른 순(지금까지와 같음), 이 브라우저에 기억 */
type InvSort = "days" | "deadline" | "order" | "stock" | "name";
const INV_SORTS: { key: InvSort; label: string }[] = [
  { key: "days", label: "소진 빠른 순" },
  { key: "deadline", label: "착수 마감 빠른 순" },
  { key: "order", label: "추천 생산량 많은 순" },
  { key: "stock", label: "재고 많은 순" },
  { key: "name", label: "이름 순" },
];
const INV_SORT_KEY = "miryeo-inventory-sort";

/** 재고가 버티는 기간 막대 — 0~90일 눈금(넘으면 꽉 참), 색은 재고 상태와 같음. 숫자는 옆 글자로 읽힘 */
function DaysGauge({ mm }: { mm: ProductMetrics }) {
  if (!Number.isFinite(mm.daysOfStock)) return null;
  const pct = Math.max(3, Math.min(100, (mm.daysOfStock / 90) * 100));
  const color = mm.stockStatus === "품절위험" ? "var(--danger)" : mm.stockStatus === "부족주의" ? "var(--warning)" : mm.stockStatus === "과잉" ? "var(--chart-2, var(--chart-1))" : "var(--success)";
  return (
    <span className="mt-1 block h-1.5 w-full max-w-[7.5rem] overflow-hidden rounded-full bg-surface-muted" aria-hidden data-days-gauge>
      <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </span>
  );
}

/* ?status= 로 걸러진 채 열기 (PASS 32, D-108) — 대시보드 '재고 위험 SKU'·브리핑에서 '위험'(품절위험+부족주의)으로 연결.
   '위험'은 칩에 없는 묶음이라 맨 앞에 지울 수 있는 칩으로 보여 줌 (정산 연령 칩과 같은 방식) */
const RISK = "위험";
const INV_STATUSES = ["전체", "품절위험", "부족주의", "안정", "과잉", "판매 없음", "데이터 없음"];
function InventoryTab({ onSelect, initialStatus }: { onSelect: (p: Product) => void; initialStatus?: string | null }) {
  const m = useModel();
  const { run } = useData();
  const saving = useBusy(); // 두 번 누름에 같은 저장이 두 번 실행되지 않게 (D-150)
  const { role } = useSession();
  const [status, setStatus] = useState(() => (initialStatus && (initialStatus === RISK || INV_STATUSES.includes(initialStatus)) ? initialStatus : "전체"));
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<InvSort>(() => { try { const v = localStorage.getItem(INV_SORT_KEY) as InvSort | null; return v && INV_SORTS.some((x) => x.key === v) ? v : "days"; } catch { return "days"; } });
  const [edit, setEdit] = useState<{ product: Product; inv: Inventory } | null>(null);
  const statuses = INV_STATUSES;
  const all = m.snapshot.products.map((p) => ({ p, mm: m.metrics.get(p.id)!, inv: m.snapshot.inventory.find((i) => i.productId === p.id) }));
  const isStatus = (st: string, r: (typeof all)[number]) => st === "전체" || (st === RISK ? r.mm.stockStatus === "품절위험" || r.mm.stockStatus === "부족주의" : r.mm.stockStatus === st);
  const countOf = (st: string) => all.filter((r) => isStatus(st, r)).length;
  const key = (r: (typeof all)[number]): number | string => {
    switch (sort) {
      case "deadline": return r.mm.daysToDeadline ?? Infinity; // 생산기간 미입력은 맨 뒤
      case "order": return -r.mm.recommendedOrder;
      case "stock": return -(r.inv?.currentStock ?? -1);
      case "name": return r.p.name;
      default: return r.mm.daysOfStock;
    }
  };
  const rows = all
    .filter((r) => isStatus(status, r) && matchesQuery(q, r.p.name, r.p.sku, r.p.category, r.p.line))
    .sort((a, b) => { const x = key(a), y = key(b); return (typeof x === "string" ? x.localeCompare(String(y), "ko") : (x as number) - (y as number)) || a.p.name.localeCompare(b.p.name, "ko"); });
  const canEdit = can(role, "edit_operational");
  const narrow = useNarrow();
  const openEdit = (p: Product, inv?: Inventory) => setEdit({ product: p, inv: inv ?? { productId: p.id, currentStock: 0, safetyStock: 0, incomingStock: 0 } });
  // 모바일 간단히 보기 (PASS 36, D-132) · 재고 한 번에 입력 (D-133, 주간 점검 '재고 갱신'에서 ?stocktake=1로 바로 열림)
  const [view, setView] = useListView("miryeo-inventory-view");
  const [openSku, setOpenSku] = useState<string | null>(null);
  const router = useRouter();
  const params = useSearchParams();
  const [stocktake, setStocktake] = useState(() => params.get("stocktake") === "1" && canEdit);
  const closeStocktake = () => { setStocktake(false); if (params.get("stocktake")) router.replace("/ax/products?tab=inventory", { scroll: false }); };
  const detail = ({ p, mm, inv }: (typeof rows)[number]) => (
    <>
      <dl className="tabular mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[0.88rem]">
        <div><dt className="text-[0.76rem] text-ink-soft">현재 재고</dt><dd className="font-semibold">{inv ? `${inv.currentStock.toLocaleString()}개` : "미입력"}</dd></div>
        <div><dt className="text-[0.76rem] text-ink-soft">예상 소진</dt><dd className="font-semibold">{Number.isFinite(mm.daysOfStock) && inv ? `약 ${Math.round(mm.daysOfStock)}일` : "-"}</dd>{inv && <DaysGauge mm={mm} />}</div>
        <div><dt className="text-[0.76rem] text-ink-soft">일 판매속도</dt><dd>{mm.dailyVelocity.toFixed(1)}개/일</dd></div>
        <div><dt className="text-[0.76rem] text-ink-soft">입고 예정</dt><dd>{inv?.incomingStock ? `${inv.incomingStock.toLocaleString()}개` : "-"}</dd></div>
        <div data-deadline={p.sku}><dt className="text-[0.76rem] text-ink-soft">생산 착수</dt><dd><DeadlineBadge mm={mm} /></dd></div>
        <div><dt className="text-[0.76rem] text-ink-soft">추천 생산량</dt><dd className="font-semibold">{mm.recommendedOrder > 0 ? `${mm.recommendedOrder.toLocaleString()}개` : "불필요"}</dd></div>
      </dl>
      {canEdit && <button className="btn-secondary mt-2.5 !min-h-[40px] w-full text-[0.86rem]" onClick={() => openEdit(p, inv)} aria-label={`${p.name} 재고 수정`}><Pencil size={15} aria-hidden /> 재고 수정</button>}
    </>
  );

  return (
    <>
      <DataCard title={<>재고 현황 <span className="tabular text-ink-soft">({rows.length === all.length ? all.length : `${rows.length} / ${all.length}`})</span></>}
        action={canEdit ? <button type="button" className="btn-secondary !min-h-[40px] text-[0.86rem]" onClick={() => setStocktake(true)} data-testid="stocktake-open"><ListChecks size={16} aria-hidden /> 한 번에 입력</button> : undefined}>
        {/* 상태 칩 한 줄 + 개수 (PASS 31) — 좁은 화면은 옆으로 넘김, 0개는 숫자 없이 흐리게 */}
        <div className="chip-rail relative -mx-4 mb-2.5 flex gap-1.5 overflow-x-auto px-4 pb-0.5 @md:mx-0 @md:flex-wrap @md:px-0" role="group" aria-label="재고 상태 필터" data-testid="inventory-status">
          {status === RISK && (
            <button type="button" onClick={() => setStatus("전체")} className="pressable relative inline-flex min-h-[38px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[0.84rem] font-semibold" style={{ background: "var(--primary)", color: "#fff", borderColor: "var(--primary)" }} data-testid="inventory-risk-chip" aria-label={`품절위험·부족주의 ${countOf(RISK)} — 누르면 전체 보기`}>
              품절위험·부족주의 <span className="tabular rounded-full px-1.5 text-[0.76rem]" style={{ background: "#fff", color: "var(--primary)" }}>{countOf(RISK)}</span> <X size={14} aria-hidden />
            </button>
          )}
          {statuses.map((st) => {
            const on = status === st;
            const n = countOf(st);
            return (
              <button key={st} onClick={() => setStatus(st)} aria-pressed={on} data-inv-status={st} className="pressable relative inline-flex min-h-[38px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[0.84rem] font-semibold" style={on ? { background: "var(--primary)", color: "#fff", borderColor: "var(--primary)" } : { borderColor: "var(--border)", color: "var(--text-secondary)" }}>
                {st}
                {n > 0 || on ? <span className="tabular rounded-full px-1.5 text-[0.76rem]" style={on ? { background: "#fff", color: "var(--primary)" } : { background: "var(--surface-muted)" }}>{n}</span> : <span className="sr-only">0개</span>}
              </button>
            );
          })}
        </div>
        <div className="mb-3 flex gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">재고 검색</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" aria-hidden />
            <input type="search" className="field !min-h-[42px] !pl-9 !pr-9" placeholder="이름·코드 검색" value={q} onChange={(e) => setQ(e.target.value)} data-testid="inventory-search" enterKeyHint="search" />
            {q && <button type="button" className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted" onClick={() => setQ("")} aria-label="검색어 지우기"><X size={15} aria-hidden /></button>}
          </label>
          <select className="field !min-h-[42px] !w-auto min-w-0 max-w-[44%] @md:max-w-none" value={sort} onChange={(e) => { const v = e.target.value as InvSort; setSort(v); try { localStorage.setItem(INV_SORT_KEY, v); } catch { /* 저장 안 돼도 동작 */ } }} aria-label="재고 정렬" data-testid="inventory-sort">
            {INV_SORTS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </div>
        {rows.length === 0 ? (
          <div className="rounded-xl bg-surface-muted px-4 py-6 text-center text-[0.92rem]" data-testid="inventory-empty">
            <p className="font-semibold">{q ? <>&lsquo;{q}&rsquo;에 맞는 상품이 없습니다</> : status === RISK ? "품절위험·부족주의 상품이 없습니다" : `'${status}' 상품이 없습니다`}</p>
            <button type="button" className="btn-secondary mt-3 !min-h-[40px] text-[0.86rem]" onClick={() => { setQ(""); setStatus("전체"); }}>검색·상태 지우기</button>
          </div>
        ) : narrow ? (
          <>
          <div className="mb-2 flex items-center justify-between gap-2" data-testid="inventory-view">
            <span className="tabular text-[0.8rem] text-ink-soft">{rows.length}개 상품 · {INV_SORTS.find((x) => x.key === sort)?.label}</span>
            <ViewToggle view={view} onChange={(v) => { setView(v); setOpenSku(null); }} />
          </div>
          <ul className={view === "compact" ? "space-y-1.5" : "space-y-2.5"} data-testid="inventory-cards" data-view={view}>
            {rows.map((r) => {
              const { p, mm, inv } = r;
              const expanded = view === "full" || openSku === p.sku;
              const panelId = `inv-${p.sku}`;
              return (
              <li key={p.id} className={`rounded-xl border ${view === "compact" ? "" : "p-3"}`} style={{ borderColor: expanded && view === "compact" ? "var(--primary)" : "var(--border)" }} data-inv-card={p.sku} data-expanded={expanded ? "" : undefined}>
                {view === "compact" ? (
                  <button type="button" onClick={() => setOpenSku(expanded ? null : p.sku)} aria-expanded={expanded} aria-controls={panelId} className="row-hover flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left" data-testid="inventory-row">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold leading-snug">{p.name}</span>
                      <span className="tabular block text-[0.78rem] text-ink-soft">
                        <span className="whitespace-nowrap">{inv ? `재고 ${inv.currentStock.toLocaleString()}개` : "재고 미입력"}</span>
                        {inv && Number.isFinite(mm.daysOfStock) && <>{" "}<span className="whitespace-nowrap">· 약 {Math.round(mm.daysOfStock)}일</span></>}
                        {inv?.incomingStock ? <>{" "}<span className="whitespace-nowrap">· 입고 예정 {inv.incomingStock.toLocaleString()}개</span></> : null}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <StatusBadge tone={stockStatusTone(mm.stockStatus)}>{mm.stockStatus}</StatusBadge>
                      <ChevronDown size={16} aria-hidden className="text-ink-soft transition-transform" style={{ transform: expanded ? "rotate(180deg)" : undefined }} />
                    </span>
                  </button>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <button onClick={() => onSelect(p)} className="min-w-0 text-left"><span className="block font-semibold leading-snug">{p.name}</span><span className="block text-[0.78rem] text-ink-soft">{p.sku}</span></button>
                    <StatusBadge tone={stockStatusTone(mm.stockStatus)}>{mm.stockStatus}</StatusBadge>
                  </div>
                )}
                {expanded && (
                  <div id={panelId} className={view === "compact" ? "border-t px-3 pb-3 pt-1" : ""} style={view === "compact" ? { borderColor: "var(--border)" } : undefined} data-testid="inventory-detail">
                    {view === "compact" && <button type="button" onClick={() => onSelect(p)} className="mt-1.5 inline-flex min-h-[32px] items-center text-[0.8rem] font-semibold underline-offset-2 hover:underline" style={{ color: "var(--primary)" }}>{p.sku} · 상품 상세</button>}
                    {detail(r)}
                  </div>
                )}
              </li>
              );
            })}
          </ul>
          </>
        ) : (
        <div tabIndex={0} className="table-scroll">
          <table className="text-[0.93rem]">
            <thead>
              <tr className="border-b text-left text-[0.82rem] text-ink-soft" style={{ borderColor: "var(--border)" }}>
                <th className="py-2.5 pr-4 font-semibold">제품</th><th className="py-2.5 pr-4 font-semibold">현재 재고</th><th className="py-2.5 pr-4 font-semibold">일 판매속도</th><th className="py-2.5 pr-4 font-semibold">예상 소진일</th><th className="py-2.5 pr-4 font-semibold">입고 예정</th><th className="py-2.5 pr-4 font-semibold">생산 착수</th><th className="py-2.5 pr-4 font-semibold">추천 발주/생산량</th><th className="py-2.5 pr-4 font-semibold">상태</th><th className="py-2.5 font-semibold">수정</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, mm, inv }) => (
                <tr key={p.id} className="row-hover border-b" style={{ borderColor: "var(--border)" }}>
                  <td className="py-3 pr-4"><button type="button" className="text-left font-semibold hover:underline" onClick={() => onSelect(p)}>{p.name}</button><div className="text-[0.78rem] text-ink-soft">{p.sku}</div></td>
                  <td className="tabular py-3 pr-4">{inv ? `${inv.currentStock.toLocaleString()}개` : "미입력"}</td>
                  <td className="tabular py-3 pr-4">{mm.dailyVelocity.toFixed(1)}개/일</td>
                  <td className="tabular py-3 pr-4 font-semibold">{Number.isFinite(mm.daysOfStock) && inv ? `약 ${Math.round(mm.daysOfStock)}일` : "-"}{inv && <DaysGauge mm={mm} />}</td>
                  <td className="tabular py-3 pr-4 text-ink-soft">{inv?.incomingStock ? `${inv.incomingStock.toLocaleString()}개 (${formatDateKR(inv.incomingDate)})` : "-"}</td>
                  <td className="py-3 pr-4" data-deadline={p.sku}><DeadlineBadge mm={mm} /></td>
                  <td className="tabular py-3 pr-4 font-semibold">{mm.recommendedOrder > 0 ? `${mm.recommendedOrder.toLocaleString()}개` : "불필요"}<div className="text-[0.72rem] font-normal text-ink-soft">{planBasisText(mm.planBasis, m.planning.coverDays)}</div></td>
                  <td className="py-3 pr-4"><StatusBadge tone={stockStatusTone(mm.stockStatus)}>{mm.stockStatus}</StatusBadge></td>
                  <td className="py-3">
                    {canEdit && (
                      <button className="btn-ghost !min-h-[38px] !px-2.5 text-[0.85rem]" onClick={() => openEdit(p, inv)} aria-label={`${p.name} 재고 수정`}>
                        <Pencil size={15} aria-hidden /> 수정
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
        <Fold summary="계산 방식" className="mt-2" testId="inventory-formula"><p className="text-[0.8rem] text-ink-soft">
          생산기간 입력 상품: 추천 생산량 = 예측 일판매 × (생산기간 + 안전 {m.planning.safetyDays}일 + 입고 후 {m.planning.coverDays}일) − (현재 + 입고 예정), 최소 생산수량 이상·{m.planning.roundTo}개 단위 · 착수 마감 = 가용 재고가 생산기간 + 안전일수보다 먼저 바닥나기 전 날.
          미입력 상품: {coverDaysText(m.planning.coverDays)} 예상 판매 − 현재 − 입고 예정({m.planning.roundTo}개 단위 올림). 예측 일판매 = 최근 4주 판매속도 × 추세 보정. (RULE, 사람 승인 필요)
        </p></Fold>
      </DataCard>
      {canEdit && stocktake && <StocktakeDrawer open onClose={closeStocktake} />}
      {edit && (
        <InventoryEditModal key={edit.product.id} product={edit.product} inv={edit.inv} onClose={() => setEdit(null)} onSave={(next) => void saving.once(async () => {
          try { await run((s) => s.upsertInventory(next)); toast("재고를 저장했습니다"); setEdit(null); } catch (e) { toast(e instanceof Error ? e.message : "저장 실패", "error"); }
        })} />
      )}
    </>
  );
}

function InventoryEditModal({ product, inv, onClose, onSave }: { product: Product; inv: Inventory; onClose: () => void; onSave: (i: Inventory) => void }) {
  const [v, setV] = useState({ currentStock: String(inv.currentStock), safetyStock: String(inv.safetyStock), incomingStock: String(inv.incomingStock), incomingDate: inv.incomingDate ?? "" });
  const nums = [v.currentStock, v.safetyStock, v.incomingStock].map(Number);
  const valid = nums.every((n) => Number.isInteger(n) && n >= 0);
  return (
    <Modal open onClose={onClose} title={`재고 수정 — ${product.name}`}>
      <div className="grid gap-3 @md:grid-cols-2">
        {([["currentStock", "현재 재고"], ["safetyStock", "안전 재고"], ["incomingStock", "입고 예정 수량"]] as const).map(([k, l]) => (
          <div key={k}><label className="field-label" htmlFor={k}>{l}</label><input id={k} className="field tabular" inputMode="numeric" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div>
        ))}
        <div><label className="field-label" htmlFor="inc-date">입고 예정일</label><input id="inc-date" type="date" className="field" value={v.incomingDate} onChange={(e) => setV({ ...v, incomingDate: e.target.value })} /></div>
      </div>
      {!valid && <p className="mt-2 text-[0.85rem]" style={{ color: "var(--danger)" }}>0 이상의 정수를 입력하세요.</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-secondary" onClick={onClose}>취소</button>
        <button className="btn-primary" disabled={!valid} onClick={() => onSave({ productId: product.id, currentStock: nums[0], safetyStock: nums[1], incomingStock: nums[2], incomingDate: v.incomingDate || null })}>저장</button>
      </div>
    </Modal>
  );
}

/** 생산 착수 마감 배지 — 생산기간이 있는 상품만 */
function DeadlineBadge({ mm }: { mm: ProductMetrics }) {
  if (mm.leadTimeDays == null) return <span className="text-[0.8rem] text-ink-soft">생산기간 미입력</span>;
  if (mm.daysToDeadline == null || !mm.orderDeadline) return <span className="text-[0.8rem] text-ink-soft">판매·재고 부족으로 계산 불가</span>;
  const d = mm.daysToDeadline;
  return (
    <span className="whitespace-nowrap">
      <StatusBadge tone={d <= 0 ? "danger" : d <= 14 ? "warning" : "neutral"}>{deadlineLabel(d)}</StatusBadge>
      <span className="ml-1 block text-[0.72rem] text-ink-soft tabular">{formatDateKR(mm.orderDeadline)}</span>
    </span>
  );
}

/* 생산 착수 일정 — OEM 생산기간을 반영한 마감일 순 (계약 별지 제1호 ②) */
/* 마감 구간 (PASS 33, D-115) — 지남(0일 이하) · 14일 이내 · 여유. 알림 '생산 착수 마감'은 ?due= 로 걸러 열림 */
type DueBucket = "all" | "passed" | "soon" | "later";
// '마감 지남'은 어제 이전, 오늘 마감은 '14일 이내'에 넣는다 (PASS 46, D-161)
const DUE_LABEL: Record<Exclude<DueBucket, "all">, string> = { passed: "마감 지남", soon: "14일 이내", later: "여유" };
const dueOf = (d: number): Exclude<DueBucket, "all"> => (d < 0 ? "passed" : d <= 14 ? "soon" : "later");
const SCHEDULE_VIEW_KEY = "miryeo-schedule-view";
function ProductionSchedule() {
  const m = useModel();
  const dueParam = useSearchParams().get("due");
  const [due, setDue] = useState<DueBucket>(() => (dueParam === "passed" || dueParam === "soon" || dueParam === "later" ? dueParam : "all"));
  const all = m.snapshot.products
    .map((p) => ({ p, mm: m.metrics.get(p.id)!, active: m.snapshot.production.filter((x) => x.productId === p.id && (x.status === "생산중" || x.status === "입고예정" || x.status === "계획")) }))
    .filter((x) => x.mm && x.mm.leadTimeDays != null && x.mm.daysToDeadline != null)
    .sort((a, b) => a.mm.daysToDeadline! - b.mm.daysToDeadline!);
  const rows = due === "all" ? all : all.filter((x) => dueOf(x.mm.daysToDeadline!) === due);
  const countDue = (b: Exclude<DueBucket, "all">) => all.filter((x) => dueOf(x.mm.daysToDeadline!) === b).length;
  // 14일 안에 착수해야 하는(지남 포함) 상품의 추천 생산량 합 — 진행 중인 생산이 있는 상품은 제외(이미 대응 중)
  const urgent = all.filter((x) => x.mm.daysToDeadline! <= 14 && x.mm.recommendedOrder > 0 && !x.active.some((a) => a.status !== "계획"));
  const urgentUnits = urgent.reduce((a, x) => a + x.mm.recommendedOrder, 0);
  const missing = m.snapshot.products.filter((p) => p.leadTimeDays == null);
  const narrow = useNarrow();
  // OEM 업체별 '생산 일정 협의 요청 글' 복사 (PASS 35, D-128) — 보내는 것은 사람이 한다
  const groups = groupByPartner(urgent.map((x) => ({ product: x.p, daysToDeadline: x.mm.daysToDeadline!, orderDeadline: x.mm.orderDeadline!, recommendedOrder: x.mm.recommendedOrder, leadTimeDays: x.mm.leadTimeDays! })), m.snapshot.production);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => { if (!copied) return; const t = window.setTimeout(() => setCopied(null), 2500); return () => window.clearTimeout(t); }, [copied]);
  const copyRequest = async (partner: string) => {
    const g = groups.find((x) => x.partner === partner);
    const text = g && productionRequestText(partner, g.items, m.today, { orgName: m.snapshot.org.name, demo: !isLive });
    if (!text) return;
    if (await copyText(text)) { setCopied(partner); toast("생산 일정 협의 요청 글을 복사했습니다 — 메신저·메일에 붙여 넣으세요"); }
    else toast("복사하지 못했습니다 — 브라우저가 복사를 막았습니다", "error");
  };
  // 모바일 '간단히 보기' (PASS 35, D-127) — 한 줄 요약을 누르면 그 상품만 펼친다. 고른 보기는 이 브라우저에 기억
  const [view, setView] = useListView(SCHEDULE_VIEW_KEY);
  const [openSku, setOpenSku] = useState<string | null>(null);
  const activeText = (active: typeof rows[number]["active"], mm: ProductMetrics) => (
    <>
      {active.length ? active.map((x) => `${x.status} ${x.quantity.toLocaleString()}개`).join(", ") : <span className="text-ink-soft">없음</span>}
      {active.some((x) => x.status !== "계획") && (mm.daysToDeadline ?? 1) <= 0 && <span className="block text-[0.74rem]" style={{ color: "var(--warning)" }}>진행 중 수량이 재고의 '입고 예정'에 들어갔는지 확인</span>}
    </>
  );
  return (
    <DataCard title="생산 착수 일정" className="mb-6"
      info={<>OEM 생산기간을 반영한 생산 시작 마감일입니다. 가용 재고(현재 + 입고 예정)가 버티는 기간이 생산기간 + 안전 {m.planning.safetyDays}일보다 짧아지기 전에 생산을 시작해야 품절 없이 입고됩니다. 마감이 가까운 순서이고, 막대는 두 기간을 같은 출발선(오늘)에서 비교한 것입니다. &lsquo;조건 바꿔 보기&rsquo;로 판매속도·추가 입고·생산기간을 바꿔 다시 계산해 볼 수 있습니다(저장 안 함).</>}
      action={<div className="flex flex-wrap items-center gap-2"><Link href="/ax/settings#planning" className="btn-ghost !min-h-[40px] !px-2.5 text-[0.84rem]" data-testid="planning-link" title={`안전 ${m.planning.safetyDays}일 · 입고 후 ${m.planning.coverDays}일 · ${m.planning.roundTo}개 단위`}>기준값</Link><Link href="/ax/data?tab=products" className="btn-secondary !min-h-[40px] text-[0.86rem]">생산기간 입력</Link></div>}>
      {all.length > 0 && (
        <div className="mb-3" data-testid="schedule-summary">
          <div className="chip-rail relative -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 @md:mx-0 @md:flex-wrap @md:px-0" role="group" aria-label="착수 마감 필터">
            {(["all", "passed", "soon", "later"] as const).map((b) => {
              const on = due === b;
              const n = b === "all" ? all.length : countDue(b);
              const tone = b === "passed" ? "var(--danger)" : b === "soon" ? "var(--warning)" : undefined;
              return (
                <button key={b} type="button" onClick={() => setDue(b)} aria-pressed={on} data-due={b} className="pressable relative inline-flex min-h-[38px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[0.84rem] font-semibold"
                  style={on ? { background: "var(--primary)", color: "#fff", borderColor: "var(--primary)" } : { borderColor: "var(--border)", color: "var(--text-secondary)" }}>
                  {!on && tone && n > 0 && <span className="h-2 w-2 rounded-full" style={{ background: tone }} aria-hidden />}
                  {b === "all" ? "전체" : DUE_LABEL[b]}
                  {n > 0 || on ? <span className="tabular rounded-full px-1.5 text-[0.76rem]" style={on ? { background: "#fff", color: "var(--primary)" } : { background: "var(--surface-muted)" }}>{n}</span> : <span className="sr-only">0개</span>}
                </button>
              );
            })}
          </div>
          {urgent.length > 0 && <p className="tabular mt-2 text-[0.9rem]" data-testid="schedule-urgent" title="진행 중인 생산이 있는 상품은 빼고 셉니다">14일 안에 착수할 상품 <b>{urgent.length}개</b> · 추천 합계 <b>{urgentUnits.toLocaleString()}개</b></p>}
          {groups.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="request-copy-row">
              <span className="text-[0.8rem] text-ink-soft">협의 요청 글 복사</span>
              {groups.map((g) => {
                const done = copied === g.partner;
                return (
                  <button key={g.partner} type="button" onClick={() => void copyRequest(g.partner)} className="btn-secondary !min-h-[36px] !px-2.5 text-[0.82rem]" aria-label={`${g.partner} 생산 일정 협의 요청 글 ${done ? "복사됨" : "복사"} (${g.items.length}개 상품)`} title="생산 일정 협의 요청 글 복사 (메신저·메일용, 발주서 아님)" data-testid="request-copy" data-partner={g.partner}>
                    {done ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                    <span className="max-w-[12rem] truncate">{done ? "복사됨" : g.partner === UNASSIGNED_PARTNER ? "업체 미지정" : g.partner}</span>
                    {!done && <span className="tabular rounded-full px-1.5 text-[0.74rem]" style={{ background: "var(--surface-muted)" }}>{g.items.length}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {narrow && rows.length > 0 && (
            <div className="mt-2.5 flex items-center justify-between gap-2" data-testid="schedule-view">
              <span className="text-[0.8rem] text-ink-soft tabular">{rows.length}개 상품 · 마감 순</span>
              <ViewToggle view={view} onChange={(v) => { setView(v); setOpenSku(null); }} />
            </div>
          )}
        </div>
      )}
      {all.length === 0 ? <EmptyState title="생산기간이 입력된 상품이 없습니다" desc="상품별 OEM 생산기간(발주→입고 일수)을 입력하면 착수 마감일과 추천 생산량을 계산합니다." /> : rows.length === 0 ? (
        <div className="rounded-xl bg-surface-muted px-4 py-6 text-center text-[0.92rem]" data-testid="schedule-empty"><p className="font-semibold">&lsquo;{due === "all" ? "전체" : DUE_LABEL[due]}&rsquo; 상품이 없습니다</p><button type="button" className="btn-secondary mt-3 !min-h-[40px] text-[0.86rem]" onClick={() => setDue("all")}>전체 보기</button></div>
      ) : narrow ? (
        <ul className={view === "compact" ? "space-y-1.5" : "space-y-2.5"} data-testid="production-schedule" data-view={view}>
          {rows.map(({ p, mm, active }) => {
            const expanded = view === "full" || openSku === p.sku;
            const panelId = `sched-${p.sku}`;
            const units = mm.recommendedOrder > 0 ? `추천 ${mm.recommendedOrder.toLocaleString()}개` : "생산 불필요";
            return (
            <li key={p.id} className={`rounded-xl border ${view === "compact" ? "" : "p-3"}`} style={{ borderColor: expanded && view === "compact" ? "var(--primary)" : "var(--border)" }} data-schedule={p.sku} data-expanded={expanded ? "" : undefined}>
              {view === "compact" ? (
                <button type="button" onClick={() => setOpenSku(expanded ? null : p.sku)} aria-expanded={expanded} aria-controls={panelId} className="row-hover flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left" data-testid="schedule-row">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold leading-snug">{p.name}</span>
                    {/* 둘째 줄은 말줄임 대신 묶음 단위로 줄바꿈 (PASS 36 — 390에서 '생산중 1,000개'가 '…'로 잘렸음) */}
                    <span className="tabular block text-[0.78rem] text-ink-soft"><span className="whitespace-nowrap">{units}</span>{active.length ? <>{" "}<span className="whitespace-nowrap">· {active[0].status} {active[0].quantity.toLocaleString()}개</span></> : null}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <DeadlineBadge mm={mm} />
                    <ChevronDown size={16} aria-hidden className="text-ink-soft transition-transform" style={{ transform: expanded ? "rotate(180deg)" : undefined }} />
                  </span>
                </button>
              ) : (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0"><span className="block font-semibold leading-snug">{p.name}</span><span className="block text-[0.76rem] text-ink-soft">{p.sku}</span></span>
                <DeadlineBadge mm={mm} />
              </div>
              )}
              {expanded && (
              <div id={panelId} className={view === "compact" ? "border-t px-3 pb-3 pt-2.5" : ""} style={view === "compact" ? { borderColor: "var(--border)" } : undefined} data-testid="schedule-detail">
              {view === "compact" && <span className="block text-[0.76rem] text-ink-soft">{p.sku}</span>}
              <div className="mt-2"><CoverBarFor product={p} compact /></div>
              <dl className="tabular mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-[0.88rem]">
                <div><dt className="text-[0.76rem] text-ink-soft">추천 생산량</dt><dd className="font-semibold">{mm.recommendedOrder > 0 ? `${mm.recommendedOrder.toLocaleString()}개` : "불필요"}</dd></div>
                <div><dt className="text-[0.76rem] text-ink-soft">가용 재고</dt><dd>{mm.availableStock.toLocaleString()}개 · 약 {Math.round(mm.availableStock / mm.forecastDaily)}일분</dd></div>
                <div><dt className="text-[0.76rem] text-ink-soft">생산기간 · 최소수량</dt><dd>{mm.leadTimeDays}일{p.moq ? ` · ${p.moq.toLocaleString()}개` : ""}</dd></div>
                <div><dt className="text-[0.76rem] text-ink-soft">예측 일판매</dt><dd>{mm.forecastDaily.toFixed(1)}개</dd></div>
              </dl>
              <div className="mt-2 text-[0.84rem]"><span className="text-[0.76rem] text-ink-soft">진행 중 생산 </span>{activeText(active, mm)}</div>
              <ScenarioButton product={p} className="mt-2.5 w-full" />
              </div>
              )}
            </li>
            );
          })}
        </ul>
      ) : (
        <div tabIndex={0} className="table-scroll">
          <table className="text-[0.92rem]" data-testid="production-schedule">
            <thead>
              <tr className="border-b text-left text-[0.82rem] text-ink-soft" style={{ borderColor: "var(--border)" }}>
                <th className="py-2.5 pr-4 font-semibold">제품</th><th className="py-2.5 pr-4 font-semibold">착수 마감</th><th className="py-2.5 pr-4 font-semibold"><span className="sr-only">두 기간 비교: </span>재고 vs 생산+안전</th><th className="py-2.5 pr-4 font-semibold">생산기간 · 최소수량</th><th className="py-2.5 pr-4 font-semibold">가용 재고 · 일판매</th><th className="py-2.5 pr-4 font-semibold">추천 생산량</th><th className="py-2.5 font-semibold">진행 중 생산</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, mm, active }) => (
                <tr key={p.id} className="border-b" style={{ borderColor: "var(--border)" }} data-schedule={p.sku}>
                  <td className="py-3 pr-4"><div className="whitespace-nowrap font-semibold">{p.name}</div><div className="text-[0.76rem] text-ink-soft">{p.sku}</div></td>
                  <td className="py-3 pr-4"><DeadlineBadge mm={mm} /></td>
                  <td className="py-3 pr-4"><CoverBarFor product={p} compact /><ScenarioButton product={p} variant="link" /></td>
                  <td className="tabular py-3 pr-4">{mm.leadTimeDays}일{p.moq ? ` · ${p.moq.toLocaleString()}개` : ""}</td>
                  <td className="tabular py-3 pr-4 whitespace-nowrap">{mm.availableStock.toLocaleString()}개 <span className="text-[0.76rem] text-ink-soft">약 {Math.round(mm.availableStock / mm.forecastDaily)}일분</span><div className="text-[0.76rem] text-ink-soft">일 {mm.forecastDaily.toFixed(1)}개</div></td>
                  <td className="tabular py-3 pr-4 font-semibold">{mm.recommendedOrder > 0 ? `${mm.recommendedOrder.toLocaleString()}개` : "불필요"}</td>
                  <td className="py-3 text-[0.84rem]">{activeText(active, mm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Fold summary="입력·계산 안내" className="mt-2" testId="schedule-notes"><p className="text-[0.8rem] text-ink-soft">진행 중인 생산 수량은 재고 화면의 '입고 예정'에 입력해야 계산에 반영됩니다. 생산중·입고예정 계획이 있는 상품은 '생산 착수' Action을 만들지 않습니다. 착수 마감 = 재고가 버티는 기간 − (생산기간 + 안전 {m.planning.safetyDays}일), 소수점 버림.</p></Fold>
      {missing.length > 0 && <p className="mt-2 text-[0.84rem]" data-testid="leadtime-missing">생산기간 미입력 {missing.length}개: {missing.slice(0, 6).map((p) => p.name).join(", ")}{missing.length > 6 ? " 외" : ""} — 입력 전에는 6주 예측으로만 추천합니다.</p>}
    </DataCard>
  );
}

function ProductionTab() {
  const m = useModel();
  const plans = m.snapshot.production;
  const tone = (s: string) => (s === "생산중" ? "info" : s === "입고예정" ? "warning" : s === "완료" ? "success" : "neutral") as "info";
  const narrow = useNarrow();
  return (
    <>
    <ProductionSchedule />
    <DataCard title="OEM 생산 현황" action={<Link href="/ax/data?tab=production" className="btn-secondary !min-h-[40px] text-[0.86rem]">생산 계획 입력</Link>}>
      {plans.length === 0 ? <EmptyState title="생산 계획이 없습니다" /> : narrow ? (
        <ul className="space-y-2.5" data-testid="production-cards">
          {plans.map((pr) => {
            const p = m.productById.get(pr.productId);
            const mm = p ? m.metrics.get(p.id) : undefined;
            return (
              <li key={pr.id} className="rounded-xl border p-3" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug">{p?.name ?? "-"}</span><StatusBadge tone={tone(pr.status)}>{pr.status}</StatusBadge></div>
                <div className="mt-0.5 text-[0.8rem] text-ink-soft">{pr.partner}</div>
                <dl className="tabular mt-2 grid grid-cols-3 gap-x-2 text-[0.86rem]">
                  <div><dt className="text-[0.74rem] text-ink-soft">수량</dt><dd>{pr.quantity.toLocaleString()}개</dd></div>
                  <div><dt className="text-[0.74rem] text-ink-soft">최근 생산</dt><dd>{formatDateKR(pr.lastProducedAt)}</dd></div>
                  <div><dt className="text-[0.74rem] text-ink-soft">입고 예정</dt><dd>{formatDateKR(pr.expectedArrival)}</dd></div>
                </dl>
                {mm && <div className="mt-2"><StatusBadge tone={stockStatusTone(mm.stockStatus)}>재고 {mm.stockStatus}</StatusBadge></div>}
              </li>
            );
          })}
        </ul>
      ) : (
        <div tabIndex={0} className="table-scroll">
          <table className="text-[0.93rem]">
            <thead>
              <tr className="border-b text-left text-[0.82rem] text-ink-soft" style={{ borderColor: "var(--border)" }}>
                <th className="py-2.5 pr-4 font-semibold">제품</th><th className="py-2.5 pr-4 font-semibold">OEM/ODM</th><th className="py-2.5 pr-4 font-semibold">최근 생산일</th><th className="py-2.5 pr-4 font-semibold">수량</th><th className="py-2.5 pr-4 font-semibold">입고 예정</th><th className="py-2.5 pr-4 font-semibold">상태</th><th className="py-2.5 font-semibold">재고 신호</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((pr) => {
                const p = m.productById.get(pr.productId);
                const mm = p ? m.metrics.get(p.id) : undefined;
                return (
                  <tr key={pr.id} className="row-hover border-b" style={{ borderColor: "var(--border)" }}>
                    <td className="py-3 pr-4 font-semibold">{p?.name ?? "-"}</td>
                    <td className="py-3 pr-4">{pr.partner}</td>
                    <td className="tabular py-3 pr-4">{formatDateKR(pr.lastProducedAt)}</td>
                    <td className="tabular py-3 pr-4">{pr.quantity.toLocaleString()}개</td>
                    <td className="tabular py-3 pr-4">{formatDateKR(pr.expectedArrival)}</td>
                    <td className="py-3 pr-4"><StatusBadge tone={tone(pr.status)}>{pr.status}</StatusBadge></td>
                    <td className="py-3">{mm ? <StatusBadge tone={stockStatusTone(mm.stockStatus)}>{mm.stockStatus}</StatusBadge> : "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </DataCard>
    </>
  );
}

function ProductDrawer({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const m = useModel();
  const { role } = useSession();
  if (!product) return <Drawer open={false} onClose={onClose}>{null}</Drawer>;
  const mm = m.metrics.get(product.id)!;
  const insight = productInsight(mm);
  const fin = can(role, "view_financials");
  // 판매 기록이 4주보다 짧으면 일 평균은 그 기간으로 나눈 값 — 왜 그런지 적어 둔다 (PASS 43, D-154)
  const shortNote = mm.historyDays > 0 && mm.historyDays < 28 ? ` (판매 ${mm.historyDays}일째 · ${Math.max(7, mm.historyDays)}일 기준)` : "";
  // 위 '판매 추세 (8주)'와 같은 8주·같은 기준일로 센다 — 예전에는 날짜 조건이 없어 전체 기간 합이 '최근 8주'로 나왔다 (PASS 43, D-155)
  const byChannel = m.snapshot.channels.map((c) => ({ c, units: sum(weeklyUnits(m.snapshot.sales, (s) => s.productId === product.id && s.channelId === c.id, m.asOfFor)) })).filter((x) => x.units > 0).sort((a, b) => b.units - a.units);
  const interest = m.customer.productInterest.find((p) => p.productId === product.id);
  return (
    <Drawer open onClose={onClose} title={product.name}>
      <div className="flex items-start gap-5">
        <div className="h-32 w-24 shrink-0 rounded-2xl bg-surface-muted p-3"><ProductVisual category={product.category} variant={product.id.length} productId={product.id} className="h-full" /></div>
        <div className="space-y-1.5 text-[0.93rem]">
          <div className="flex flex-wrap gap-1.5"><StatusBadge tone={saleStatusTone(saleStatusOf(mm))}>{saleStatusOf(mm)}</StatusBadge>{product.isDemo && <StatusBadge tone="warning">DEMO</StatusBadge>}</div>
          <div className="text-ink-soft">{product.sku} · {product.category}{product.line ? ` · ${product.line}` : ""}</div>
          <div className="tabular text-[1.2rem] font-bold">{formatPrice(product.price)}</div>
          {fin && <div className="text-ink-soft">원가 {product.cost != null ? formatPrice(product.cost) : "미입력"} · 마진 {mm.marginRate != null ? `${Math.round(mm.marginRate * 100)}%` : "-"}</div>}
        </div>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        {[
          ["최근 4주 판매", `${mm.recent4wUnits.toLocaleString()}개`, mm.newSales ? (mm.prev4wUnits > 0 ? `신규 — 판매 기록 ${mm.historyDays}일째 (8주부터 비교)` : "신규 — 이전 4주 판매 없음") : mm.prev4wUnits > 0 ? formatPct(mm.growthRate) + " vs 이전 4주" : "이전 4주 판매 없음"],
          fin ? ["최근 4주 매출", formatKRW(mm.recent4wRevenue), `일 평균 ${mm.dailyVelocity.toFixed(1)}개${shortNote}`] : ["일 평균 판매", `${mm.dailyVelocity.toFixed(1)}개`, shortNote.trim()],
          ["현재 재고", `${mm.currentStock.toLocaleString()}개`, `추천 ${mm.recommendedOrder.toLocaleString()}개 (${planBasisText(mm.planBasis, m.planning.coverDays)})`],
          ["OEM 생산기간", product.leadTimeDays ? `${product.leadTimeDays}일` : "미입력", product.moq ? `최소 생산 ${product.moq.toLocaleString()}개` : ""],
          ["생산 착수 마감", mm.orderDeadline ? deadlineLabel(mm.daysToDeadline) : "-", mm.orderDeadline ? formatDateKR(mm.orderDeadline) : product.leadTimeDays ? "판매·재고 부족" : "생산기간 입력 필요"],
          ["고객 관심 (7일)", interest ? `${interest.recentScore}점` : "-", interest?.growth != null ? formatPct(interest.growth) : ""],
        ].map(([l, v, s]) => (
          <div key={l} className="rounded-xl border p-3.5" style={{ borderColor: "var(--border)" }}>
            <div className="text-[0.8rem] text-ink-soft">{l}</div>
            <div className="tabular mt-0.5 text-[1.2rem] font-bold">{v}</div>
            <div className="text-[0.8rem] text-ink-soft">{s}</div>
          </div>
        ))}
      </div>
      {product.leadTimeDays != null && (
        <div className="mt-5 rounded-xl border p-3.5" style={{ borderColor: "var(--border)" }} data-testid="drawer-production">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2"><h3 className="text-[1rem] font-bold">생산 판단</h3><ScenarioButton product={product} /></div>
          <CoverBarFor product={product} />
        </div>
      )}
      <h3 className="mt-6 text-[1rem] font-bold">판매 추세 (8주)</h3>
      <div className="mt-2"><WeeklyTrend weekly={mm.weekly} height={180} /></div>
      <h3 className="mt-5 text-[1rem] font-bold">채널별 판매 (최근 8주)</h3>
      <ul className="mt-2 space-y-2" data-testid="drawer-by-channel" data-total={byChannel.reduce((a, x) => a + x.units, 0)}>
        {byChannel.length === 0 && <li className="text-[0.9rem] text-ink-soft">판매 데이터 없음</li>}
        {byChannel.map(({ c, units }) => <li key={c.id} className="flex justify-between rounded-xl bg-surface-muted px-4 py-2.5 text-[0.92rem]"><span>{c.name}</span><span className="tabular font-semibold">{units.toLocaleString()}개</span></li>)}
      </ul>
      <div className="mt-5"><InsightCard title="AI Product Insight" summary={insight.summary} evidence={insight.evidence} compact /></div>
    </Drawer>
  );
}
