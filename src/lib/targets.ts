import type { MonthlyTarget } from "./types";

/* 월 매출 목표 대비 실적 — 목표는 대표가 입력한 값만 쓴다 (없으면 달성률을 만들지 않는다).
   진행 중인 달은 '경과 일수 비율'과 비교하고, 월말 예상은 지금 속도를 그대로 이어간 단순 추정으로 표시한다.
   경과 일수는 판매가 입력된 마지막 날까지로 센다(asOfDay). */
export interface TargetProgress {
  month: string;
  target: number | null;
  actual: number;
  /** 실적 ÷ 목표 */
  rate: number | null;
  /** 진행 중인 달: 경과일 ÷ 월 일수, 지난 달: 1 */
  elapsed: number;
  /** 진행 중인 달: 실적 ÷ 경과일 × 월 일수 (추정) */
  projected: number | null;
  /** "시작 전": 아직 오지 않은 달에 목표만 있음 */
  status: "목표 없음" | "달성" | "미달" | "진도 앞섬" | "진도 뒤처짐" | "시작 전";
}

export const daysInMonth = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();

/** asOfDay: 판매가 입력된 마지막 날(이번 달 n일 — monthly.samePeriodDay). 주면 진행 중인 달의 경과·월말 예상을 그날 기준으로 계산한다.
    실적은 n일까지인데 오늘(n+1일 이후) 기준 일수로 나누면 진도와 월말 예상이 실제보다 낮게 나온다 (PASS 43, D-155) */
export function targetProgress(month: string, actual: number, targets: MonthlyTarget[], today: string, asOfDay?: number): TargetProgress {
  const t = targets.find((x) => x.month === month)?.revenueTarget ?? null;
  const total = daysInMonth(month);
  const todayDay = Number(today.slice(8, 10));
  // 말일도 진행 중 — 예전에는 말일 아침에 '미달'로 나왔다. 아직 오지 않은 달은 '시작 전' (PASS 43, D-155)
  const inProgress = today.slice(0, 7) === month;
  const future = month > today.slice(0, 7);
  const day = asOfDay != null && asOfDay >= 1 ? Math.min(asOfDay, todayDay) : todayDay;
  const elapsed = inProgress ? day / total : future ? 0 : 1;
  const projected = inProgress && elapsed > 0 ? Math.round(actual / elapsed) : null;
  const rate = t ? actual / t : null;
  const status: TargetProgress["status"] = rate == null ? "목표 없음" : future ? "시작 전" : inProgress ? (rate >= 1 ? "달성" : rate >= elapsed ? "진도 앞섬" : "진도 뒤처짐") : rate >= 1 ? "달성" : "미달";
  return { month, target: t, actual, rate, elapsed, projected, status };
}

/** 입력 검증 — 원 단위 정수, 1원 이상 1조 원 미만 */
export function parseTarget(raw: string): number | null {
  const v = Number(raw.replace(/[,\s원₩]/g, ""));
  return Number.isInteger(v) && v > 0 && v < 1e12 ? v : null;
}
