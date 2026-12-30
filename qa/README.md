# qa — 브라우저 검수 스크립트 (PASS 35부터 저장소에 보관)

PASS 34까지의 검수 스크립트(qa-pass2 ~ qa-pass34, 33종)는 저장소 밖 작업 폴더에 있었고 컨테이너가 바뀌며 사라졌다.
PASS 35부터는 다시 만든 검수를 이 폴더에 두고, 회차마다 `passNN.mjs`를 더한다.

| 파일 | 내용 |
|---|---|
| `lib.mjs` | 공통 — 브라우저 띄우기(튜토리얼 닫힘·한국 시간·테마), 오류 모으기, 가로 넘침, axe 실행, 결과 집계 |
| `sweep.mjs` | 전 화면 회귀 — 모든 주소 × 360·390·768·1440: 응답 200 · 페이지 오류 0 · 콘솔 오류 0 · 가로 넘침 0 |
| `a11y.mjs` | 접근성 회귀 — axe(WCAG 2.1 A·AA): AX 전 화면 × 7테마(1440) + AX·고객·심사 화면 390 |
| `pass35.mjs` | PASS 35 기능 검수 (D-127 ~ D-131) |
| `pass36.mjs` | PASS 36 기능 검수 (D-132 ~ D-135, D-127 보완) |
| `pass37.mjs` | PASS 37 기능 검수 (D-136 ~ D-138) |
| `pass39.mjs` | PASS 39 기능 검수 (D-142 · D-143) |
| `pass40.mjs` | PASS 40 검수 — 화면 제목 · 본문으로 건너뛰기 · 제목 단계 · 랜드마크 · 초점 표시 (D-145) |
| `stability.mjs` | 안정화 검수 (PASS 41·42, D-146 ~ D-152) — 빌드한 날과 다른 날(가짜 시계)에 열기 · 자정 넘김 · 차트·화면 묶음 실패 · 손상된 저장값 · 같은 순간 두 번 누름 · 새 버전 알림 · 이 브라우저의 오류 기록 |
| `run-all.mjs` | 전체 검수 한 번에 (`npm run qa`) — 단위 → 브라우저 검수(동시에 2개) → 성능(혼자). 결과 표와 실패한 줄을 보여 준다 |
| `pass44.mjs` | PASS 44 검수 — 숫자 근거: 근거의 값 = 대시보드 카드의 글 · 내려받은 CSV 합 = 값 · 주소로 바로 열기 · 권한 · 390 · axe (D-159) |
| `pass45.mjs` | PASS 45 검수 — 12주 Evidence Pack: Pilot 시작일을 월요일로 두고 Pack의 주별 숫자 = 주간 리포트의 같은 주 · KPI 비교·Baseline · Proof 목록 · CSV · 인쇄 · 직원 권한 · 390 · axe (D-160) |
| `pass46.mjs` | PASS 46 검수 — 월별 실적 숫자 근거(고른 달: 값 = 카드 · CSV 합 = 값 · 기간 그 달) · 착수 일정 'D-0' 없음·'마감 지남' 칩은 어제 이전만, 표·목록 두 화면 폭 (D-161) |
| `pass48.mjs` | PASS 48 검수 — Evidence Pack 대표 외 처리 비율·처음/최근 4주·주별 열·CSV 합·사람별 역할 + 실제 처리(대표 승인 → 직원 완료)에서 처리 당시 역할 기록 (D-164) |
| `pass49.mjs` | PASS 49 검수 — 12주 계획 판정: Pilot 미지정 · Week 5 기록 → 단계별 판정(두 화면 폭) · Evidence Pack 판정 표 = 실증 화면 · Baseline 알림(대표만) · 대표 개인의존도 실측 (D-165) |
| `pass50.mjs` | PASS 50 검수 — 주간 리포트 '완료' 아래 대표 외·역할 모름 · 보고 모드 '실행·실증'의 12주 판정·대표 외 완료 = Evidence Pack 계산 (D-166) |
| `pass51.mjs` | PASS 51 검수 — 사업화 실적 자료 숫자 근거: 근거 값 = 자료 칸 · CSV 합 = 값 · 이익률 = CSV 비 · 기간 2가지 · axe · 390 (D-167) |
| `pass52.mjs` | PASS 52 검수 — 현장확인 예상 질문 '대표 혼자?'·'12주 어디까지?'의 답 = Evidence Pack 계산 · 처리 참여 CSV = §5 표 (D-168) |
| `pass53.mjs` | PASS 53 검수 — 보고 모드 숫자 슬라이드 '숫자 근거' → 대시보드 근거 서랍에서 그 숫자 펼침 · 닫기 그대로 · 직원 없음 (D-169) |
| `pass55.mjs` | PASS 55 검수 — 12주 판정이 사업화 실적 자료 AX 칸·Evidence Pack §7 한계에도 같은 계산으로 (D-171) |
| `pass56.mjs` | PASS 56 검수 — 주간 리포트 이번 주에만 오늘 기준 12주 판정 (D-172) |
| `pass57.mjs` | PASS 57 검수 — 간편 화면: 상단 막대 3개 · 내 메뉴(역할·고객 화면·설정·새로고침·화면 보기) · 홈 글 양·분석 접기 기억·할 일 행 · 처리 창 결론 먼저·접힘·axe · 390 (D-173 ~ D-175) |
| `pass58.mjs` | PASS 58 검수 — 간편 화면 2: 실증 12주 타임라인 계획 설명 줄 없음·판정 그대로 · DEMO 칩 짧게 · 월별 실적 이익률 공식·'100% 기준' 글 없음, 원가 일부만이면 기준 밝힘 · 두 화면 폭 · axe (D-176) |
| `pass59.mjs` | PASS 59 검수 — 간편 화면 3: 나머지 화면 글 양(PASS 58 때보다 적게) · AI 인사이트 근거 접기 · 채널별 상세 한 줄·axe · 정산 안내 ⓘ · 실증 영어 상태 글 없음 · 공개 전 점검 참고 접기 · 운영 점검 정상 항목 기준 줄 없음 · 내보내기 한 줄 · 백업 접기 · DEMO 안내 짧게 (D-177) |
| `pass60.mjs` | PASS 60 검수 — 국가별 수요 → 생산 판정: 시연 자료 네 가지 판정·착수 마감·납기 불가 글 두 화면 폭 · 추가→생산 추천 · 문의로 고침→보류 · 출고 완료 · 두 번 눌러 지우기 · 다시 열어도 남음 · 직원 보기만 · 빠른 이동 · axe (D-178) |
| `numbers.mjs` | 숫자 대조 (PASS 43, D-154 ~ D-156) — 자료를 바꿔 가며(채널 끄기·막 팔리기 시작한 상품·판매 없는 상품·입력 지연·미래 날짜·이번 달 입력 전) 화면 사이 같은 숫자·라벨대로 센 값인지 |
| `load-ts.mjs` | 단위 검수용 — `src/lib`의 순수 계산 모듈을 그 자리에서 옮겨 불러온다 (가져오기 경로를 따라감) |
| `perf.mjs` | 첫 화면 성능 — 화면별 첫 로드 JS 크기·차트·Supabase 포함 여부·기준선, 휴대폰 조건 FCP·LCP·CLS·TBT (PASS 38, D-139 ~ D-141). `PERF_ONLY=size`면 크기만 |
| `unit35.mjs` | 단위 — 생산 일정 협의 요청 글 계산 (`src/lib/production-request.ts`, 브라우저 불필요) |
| `unit37.mjs` | 단위 — 지난 확인 이후 비교 (`src/lib/since-last.ts`, 브라우저 불필요) |
| `unit39.mjs` | 단위 — Demo 실데이터 백업 상태 (`src/lib/backup-status.ts`, 브라우저 불필요) |
| `unit44.mjs` | 단위 — 숫자 근거(`metric-basis.ts`): 근거 값 = 화면 값 = 원본 행 합을 여러 자료로 (PASS 44, D-159) |
| `unit45.mjs` | 단위 — 12주 Evidence Pack(`evidence-pack.ts`): 주차·주별 KPI·비교 구간·Baseline 변화·Proof·고객·참여·출처·Live 60일·Pilot 미지정·시작 전·12주 지남·CSV (PASS 45, D-160) |
| `unit46.mjs` | 단위 — 착수 마감 '오늘 마감'·월 단위 채널 유예·월별 숫자 근거 + 기록 시각의 한국 날짜(`kstDay`) (PASS 46, D-161 · D-162) |
| `unit47.mjs` | 단위 — Live Evidence Pack 고객 행동 12주 불러오기: 흉내 낸 Supabase(한 번에 1,000행)로 나눠 받기·합치기 (PASS 47, D-163) |
| `unit48.mjs` | 단위 — 처리한 사람의 역할(기록 → 구성원 목록 → Demo 이름 → 확인 불가) · 대표 외 완료 비율 · Live 행 변환 (PASS 48, D-164) |
| `unit49.mjs` | 단위 — 12주 계획 판정(`pilotMilestones`): 충족·늦게 충족·진행 중·미충족·예정 · Baseline 알림 (PASS 49, D-165) |
| `unit60.mjs` | 단위 — 국가별 수요 판정(`country-demand.ts`): 손 계산 기댓값 — 충족·앞선 주문 차감·추천량 올림·납기 불가·보류·문의 순서·출고/취소 제외·나라별 · 백업 읽기/계획/지문 (PASS 60, D-178) |
| `unit51.mjs` | 단위 — 사업화 실적 자료 숫자 근거(`business-basis.ts`): Live·Demo × 기간 3가지로 값 = 자료 = 원본 행 합 (PASS 51, D-167) |
| `unit43.mjs` | 단위 — 핵심 계산을 손으로 계산한 기댓값과 대조: 성장률·신규·판매속도·재고 상태·추천 생산량·채널·KPI·월별·월 목표·사업화 자료·사후 성과·파일 값 읽기·나눠 받기 (PASS 43, D-154 ~ D-158) |
| `unit41.mjs` | 단위 — 다음 자정까지(`date.ts`) · 묶음 오류 판별·한 번만 새로고침(`chunk-error.ts`) · 고객 저장값 정리(`beauty-store.ts`) · 새 버전 판별(`build-version.ts`) · 오류 기록(`error-log.ts`) |

## 실행
```bash
npm run build && npx next start -p 3100          # Demo 빌드를 띄운다 (다른 주소면 BASE=…)
# 도구는 저장소 밖에 둔다 (npm install이 지우지 않게)
#   Playwright: 기본 /opt/node-tools/node_modules (다르면 QA_NODE_MODULES=…/node_modules/)
#   axe-core:  작업 폴더에서 npm install axe-core@4.10.2 → AXE_PATH=…/node_modules/axe-core/axe.min.js
AXE_PATH=… npm run qa                             # 아래 전부를 한 번에 (일부만: QA_ONLY=stability,sweep · 빼기: QA_SKIP=perf)
# 하나씩 돌릴 때
node qa/unit35.mjs
node qa/unit37.mjs
node qa/unit39.mjs
node qa/unit41.mjs
node qa/unit43.mjs
node qa/unit44.mjs
node qa/unit45.mjs
node qa/unit46.mjs
node qa/unit47.mjs
node qa/unit48.mjs
node qa/unit49.mjs
node qa/unit51.mjs
node qa/sweep.mjs
AXE_PATH=… node qa/a11y.mjs
AXE_PATH=… node qa/pass35.mjs
AXE_PATH=… node qa/pass36.mjs
AXE_PATH=… node qa/pass37.mjs
AXE_PATH=… node qa/pass39.mjs
AXE_PATH=… node qa/pass40.mjs
AXE_PATH=… node qa/stability.mjs
node qa/numbers.mjs
AXE_PATH=… node qa/pass44.mjs
AXE_PATH=… node qa/pass45.mjs
AXE_PATH=… node qa/pass46.mjs
AXE_PATH=… node qa/pass48.mjs
AXE_PATH=… node qa/pass49.mjs
AXE_PATH=… node qa/pass50.mjs
AXE_PATH=… node qa/pass51.mjs
AXE_PATH=… node qa/pass52.mjs
AXE_PATH=… node qa/pass53.mjs
AXE_PATH=… node qa/pass55.mjs
node qa/pass56.mjs
node qa/perf.mjs
```
- 계산식·기간·라벨을 고치면 `unit43`과 `numbers`를 함께 돌린다. 시연 자료는 12개월이 꽉 차 있어, 새 상품·첫 몇 주·입력 지연에서만 나오는 결함은 시연 화면으로는 안 보인다(D-154).
- 기록 시각('…T…Z')을 날짜로 쓸 때는 앞 10글자를 자르지 말고 `kstDay`를 쓴다 — 자르면 한국 0시~9시 기록이 하루 전이 된다(D-162). 이 결함은 한국 0시 30분에 돈 `pass36`에서만 보였다.
- 화면 점검(`sweep`)은 **빌드한 날에만 돌리면 날짜가 같아서** 날짜 결함을 못 잡는다(D-146). 날짜·시간에 기대는 화면을 고치면 `stability`를 함께 돌린다.
- 모두 Demo 모드(브라우저 저장)에서 돈다. 검수 중 저장한 값은 그 브라우저 문맥에만 남는다.
- Live(Supabase) 흐름은 `supabase/tests/live-e2e/run.sh` (SETUP.md §E).
