// 단위 검사 — PASS 47 (D-163): Live 12주 Evidence Pack이 고객 행동 12주치를 따로 불러온다
//   흉내 낸 Supabase(서버 한도 1,000행)로 live-source의 loadCustomerEventsSince를 실제로 돌린다. 브라우저 불필요.
//   node qa/unit47.mjs
import { check, summary } from "./lib.mjs";
import { loadLib } from "./load-ts.mjs";

const P = await loadLib("evidence-pack.ts");
const L = await loadLib("data/live-source.ts");
const TODAY = "2026-12-09";
const base = (over = {}) => ({ org: { name: "t", pilotStartedOn: "2026-10-05" }, products: [], inventory: [], production: [], channels: [], sales: [], b2b: [], exports: [], customers: [], customerEvents: [], actions: [], actionEvents: [], proofEvents: [], techAssets: [], baselines: [], customerAccounts: [], customerPurchases: [], settlements: [], monthlyTargets: [], loadedAt: "", ...over });

// ── 언제 더 불러오나
check("Demo(불러온 범위 정보 없음) — 더 불러오지 않음", P.packEventsFrom(base(), TODAY) === null);
const live = base({ loadedSince: { sales: "2025-11-04", customerEvents: "2026-10-10T15:00:00.000Z" } }); // 한국 10월 11일부터
check("Live · Pilot 10월 5일 시작 — 10월 5일 한국 자정부터 더 불러옴", P.packEventsFrom(live, TODAY) === "2026-10-04T15:00:00.000Z", P.packEventsFrom(live, TODAY));
check("이미 Pilot 시작 전부터 불러왔으면 필요 없음", P.packEventsFrom({ ...live, loadedSince: { ...live.loadedSince, customerEvents: "2026-10-01T00:00:00.000Z" } }, TODAY) === null);
check("Pilot 시작 전이면 필요 없음", P.packEventsFrom({ ...live, org: { name: "t", pilotStartedOn: "2026-12-20" } }, TODAY) === null);
check("Pilot 미지정 — 최근 13주 첫날(오늘 − 90일)부터", P.packEventsFrom({ ...live, org: { name: "t", pilotStartedOn: null } }, TODAY) === "2026-09-09T15:00:00.000Z");

// ── 흉내 낸 Supabase — 조건·정렬·범위를 지키고, 한 번에 최대 1,000행
function fakeSupabase(rows, cap = 1000) {
  const calls = [];
  const sb = {
    from(table) {
      const q = { table, filters: [], orders: [], opts: null };
      const b = {
        select(cols, opts) { q.opts = opts ?? null; return b; },
        eq(c, v) { q.filters.push((r) => r[c] === v); return b; },
        gte(c, v) { q.filters.push((r) => r[c] >= v); return b; },
        order(c) { q.orders.push(c); return b; },
        range(from, to) {
          calls.push({ table, from, to, orders: [...q.orders], count: q.opts?.count ?? null });
          const all = rows.filter((r) => q.filters.every((f) => f(r))).sort((a, b) => q.orders.reduce((x, c) => x || String(a[c]).localeCompare(String(b[c])), 0));
          return Promise.resolve({ data: all.slice(from, Math.min(to + 1, from + cap)), error: null, count: q.opts?.count === "exact" ? all.length : null });
        },
      };
      return b;
    },
  };
  return { sb, calls };
}
const rows = [];
for (let i = 0; i < 2600; i++) {
  const t = new Date(Date.parse("2026-09-01T00:00:00Z") + i * 3_600_000).toISOString();
  rows.push({ id: `e${String(i).padStart(5, "0")}`, organization_id: i % 50 === 0 ? "other" : "org1", session_id: `s${i % 300}`, event_type: i % 3 ? "view_product" : "finder_complete", product_id: null, payload: {}, created_at: t });
}
const { sb, calls } = fakeSupabase(rows);
const src = L.createLiveSource(sb, "org1", "u1");
const from = "2026-09-20T00:00:00.000Z";
const got = await src.loadCustomerEventsSince(from);
const want = rows.filter((r) => r.organization_id === "org1" && r.created_at >= from);
check(`2,000행 넘는 기간 — 모두 받음 (${want.length}행) · 다른 조직 제외 · 중복 없음`, got.length === want.length && new Set(got.map((e) => e.id)).size === got.length && got.every((e) => e.createdAt >= from), `${got.length} / ${want.length}`);
check("나눠 받음 — 3번 · 전체 개수를 물음 · 시각·id 순 정렬", calls.length === 3 && calls.every((c) => c.table === "customer_events" && c.count === "exact" && c.orders.join() === "created_at,id"), JSON.stringify(calls.map((c) => [c.from, c.to])));
check("받은 행을 화면 모양으로 (origin live)", got[0].sessionId && got[0].eventType && got.every((e) => e.origin === "live"));

// ── 합치기 → 묶음
{
  const old = [{ id: "a", sessionId: "x", eventType: "finder_complete", createdAt: "2026-10-06T03:00:00.000Z", origin: "live", payload: {} }];
  const recent = [{ id: "b", sessionId: "y", eventType: "finder_complete", createdAt: "2026-11-20T03:00:00.000Z", origin: "live", payload: {} }];
  const s = { ...live, customerEvents: recent };
  const before = P.buildEvidencePack(s, TODAY, true);
  check("더 불러오기 전 — Week 0 고객 숫자는 '불러오지 않음'", before.weeks[0].customerEvents === null && before.customers.loadedFrom === "2026-10-11");
  const fromISO = P.packEventsFrom(s, TODAY);
  const merged = P.withPackEvents(s, [...old, ...recent], fromISO);
  check("합치기 — 같은 행 한 번만 · 시각 순 · 불러온 범위 갱신", merged.customerEvents.map((e) => e.id).join() === "a,b" && merged.loadedSince.customerEvents === fromISO && merged.loadedSince.sales === "2025-11-04");
  const after = P.buildEvidencePack(merged, TODAY, true);
  check("더 불러온 뒤 — Week 0부터 숫자 · '불러오지 않음' 안내 사라짐", after.weeks[0].customerEvents === 1 && after.weeks[0].finderSessions === 1 && after.customers.loadedFrom === null && !after.gaps.some((g) => /최근 60일/.test(g)), JSON.stringify(after.weeks[0]));
  check("원래 자료는 그대로 (다른 화면에 영향 없음)", s.customerEvents.length === 1 && s.loadedSince.customerEvents === "2026-10-10T15:00:00.000Z");
}

summary("unit47 (Live Evidence Pack 고객 행동 12주 불러오기)");
