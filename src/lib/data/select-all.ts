/* 여러 번에 나눠 모두 받기 (PASS 43, D-158)
   Supabase(PostgREST)는 한 번에 돌려주는 행 수에 한도가 있다(프로젝트 기본 1,000행). 한 번만 물으면 그 뒤 행은 오류 없이 잘린다 —
   판매 기록이 1,000행을 넘는 순간부터 매출·판매속도·재고 소진일이 모두 작게 나온다.
   그래서 받은 만큼 건너뛰며 더 없을 때까지 이어 받는다. 서버 한도가 요청한 크기보다 작아도(받은 행 수 < 요청 수) 전체 개수를 알면 계속 받는다. */

export interface PageResult<T> { data: T[] | null; error: { message: string } | null; count?: number | null }

export const PAGE_SIZE = 1000;
/** 안전장치 — 한 표에서 이보다 많이 나눠 받지 않는다 (50만 행) */
const MAX_PAGES = 500;

/**
 * @param page   from~to(포함) 범위의 행을 돌려주는 함수. 정렬이 고정돼 있어야 한다(같은 값이면 id 순).
 *               전체 개수(count)를 함께 주면 정확히 그만큼 받고, 없으면 '요청한 수보다 적게 온 쪽'을 마지막으로 본다.
 * @param key    행의 고유 값 — 받는 사이 행이 늘거나 줄어 범위가 밀려도 같은 행을 두 번 넣지 않는다.
 */
export async function selectAll<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>, key: (row: T) => string, pageSize: number = PAGE_SIZE): Promise<{ data: T[] | null; error: { message: string } | null }> {
  const out: T[] = [];
  const seen = new Set<string>();
  let from = 0;
  for (let i = 0; i < MAX_PAGES; i++) {
    const res = await page(from, from + pageSize - 1);
    if (res.error) return { data: null, error: res.error };
    const rows = res.data ?? [];
    let fresh = 0;
    for (const r of rows) {
      const k = key(r);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(r);
      fresh++;
    }
    from += rows.length;
    if (rows.length === 0 || fresh === 0) break; // 더 없음 (또는 범위를 무시하고 같은 행을 다시 준 서버)
    const total = typeof res.count === "number" && res.count >= 0 ? res.count : null;
    if (total != null ? from >= total : rows.length < pageSize) break;
  }
  return { data: out, error: null };
}
