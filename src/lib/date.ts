/* 날짜 유틸 — 하드코딩 날짜 금지. 모든 기준일은 현재 시각(Asia/Seoul) 기준으로 계산한다. */

export const TIME_ZONE = "Asia/Seoul";

/* 날짜 형식기는 만들 때 비용이 커서(수천 번 호출되면 화면이 수 초 멈춤) 한 번만 만들어 다시 쓴다 (PASS 29, D-091) */
const ISO_DAY = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE });
const KR_DATETIME = new Intl.DateTimeFormat("ko-KR", { timeZone: TIME_ZONE, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

export function todayISO(now: Date = new Date()): string {
  return ISO_DAY.format(now);
}

/** 날짜만 꺼내기 — 'YYYY-MM-DD'는 그대로, 시각이 붙은 기록 시각('…T…Z')은 **한국 날짜**로 (PASS 46, D-162).
    예전에는 앞 10글자를 잘라 UTC 날짜가 됐다. 한국 0시~9시에 저장한 기록이 '어제'로 세어져
    재고 실사 '오늘 확인'이 '1일 전 확인'으로, 가입·확정일이 하루 전 날짜로 보였다 */
export function kstDay(iso: string): string {
  if (iso.length <= 10 || iso[10] !== "T") return iso.slice(0, 10);
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso.slice(0, 10) : ISO_DAY.format(new Date(t));
}

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${kstDay(iso)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysAgoISO(days: number): string {
  return addDaysISO(todayISO(), -days);
}

export function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.parse(`${kstDay(fromISO)}T00:00:00Z`);
  const b = Date.parse(`${kstDay(toISO)}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function formatDateKR(iso?: string | null): string {
  if (!iso) return "-";
  const [y, m, d] = kstDay(iso).split("-");
  return `${y}.${m}.${d}`;
}

export function formatDateTimeKR(iso?: string | null): string {
  if (!iso) return "-";
  return KR_DATETIME.format(new Date(iso));
}

export function relativeKR(iso: string, now: number = Date.now()): string {
  const diff = Math.max(0, now - Date.parse(iso));
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

/** 최근 28일 / 이전 28일 기간 라벨 */
export function periodLabel(today: string = todayISO()): string {
  const t = today;
  return `${formatDateKR(addDaysISO(t, -27))} ~ ${formatDateKR(t)}`;
}

const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000; // 한국은 서머타임이 없다

/** 다음 한국 자정까지 남은 시간(ms) — 켜 둔 화면의 날짜 넘김 (PASS 41, D-147) */
export function msToNextDay(now: number = Date.now()): number {
  return DAY_MS - ((now + KST_OFFSET_MS) % DAY_MS);
}
