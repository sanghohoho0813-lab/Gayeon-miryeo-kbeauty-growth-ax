# SETUP — MIRYEO K-Beauty Growth AX

## A. 로컬 실행 (DEMO)
```bash
npm install
npm run dev            # http://localhost:3000  (기본 NEXT_PUBLIC_DATA_MODE=demo)
npm run typecheck && npm run build
```
Demo 모드: Seed + 브라우저 저장소. 설정 > Demo 초기화로 원상복구.

## B. LIVE 전환 — 사용자 직접 작업 (총 10단계)

### [SUPABASE]
1. Supabase Project 생성(또는 기존 Project 확인)
2. **새 프로젝트(권장)**: SQL Editor에 `supabase/setup_all.sql` 전체를 붙여 넣고 Run — 001·002·003·005·006·007·008·009·010·011·012·013을 한 트랜잭션으로 설치 (실패하면 아무것도 바뀌지 않음, 004 Demo seed 제외). 이미 일부를 실행한 프로젝트는 아래처럼 남은 번호만 실행.
   - 개별 실행 순서: `001_base_schema.sql` → `002_indexes.sql` → `003_rls.sql` → **`005_pilot_v2_pass2.sql`** → **`006_event_guard.sql`** → **`007_stage2_customers_settlements.sql`** → **`008_pass10_leadtime_targets.sql`** → **`009_pass15_planning.sql`** → **`010_pass27_channel_input_cycle.sql`** → **`011_pass28_import_batches.sql`** → **`012_pass48_actor_role.sql`**
   - **005는 필수**: Baseline Lock, Action 상태 가드, 고객 이벤트 익명 기록 정책 수정(003만으로는 고객 이벤트가 기록되지 않음), Realtime 등록
   - `004_seed_demo_optional.sql`은 동작 확인용 (실운영 DB에는 선택)
   - **006 권장(고객 화면 공개 전 필수)**: 익명 이벤트 한도·서버 시각 강제
   - **007 필수**: 고객 회원·구매이력·정산·제품 사용기간
   - **008 필수**: 제품별 OEM 생산기간·최소 생산수량, 월 매출 목표(대표만 입력). 없으면 Live 화면이 'migration 008 적용 여부를 확인하세요' 오류를 보여줌 (Demo로 대체하지 않음)
   - **009 필수 (PASS 15)**: 운영 기준값 `organizations.planning`(안전일수·입고 후 일수·생산 단위·사후 성과 기간, 대표만 수정, 범위 CHECK). 없으면 기본값으로 계산하고, 저장할 때 'migration 009 적용 여부를 확인하세요' 오류 — 공개 전 점검(`/ax/system`)이 009 적용 여부를 확인
   - **010 필수 (PASS 27)**: 채널별 판매 입력 주기 `channels.input_cycle`(매일·주 1회·월 1회, 기본 매일 = 지금과 같은 계산). 없어도 '매일' 채널은 저장되지만, 주·월로 바꾸면 'migration 010 적용 여부를 확인하세요' 오류 — 공개 전 점검(`/ax/system`)이 010 적용 여부를 확인
   - **011 필수 (PASS 28)**: 파일 가져오기 기록·되돌리기 `import_batches` + `sales_records/settlements.import_batch_id` + RPC `undo_import`(한 트랜잭션). 없어도 파일 가져오기는 되지만 기록·되돌리기가 꺼지고 데이터 관리에 안내 한 줄 — 공개 전 점검이 011 적용 여부를 확인
   - **012 권장 (PASS 48)**: 처리 당시 역할 `action_events/proof_events.actor_role` — 서버가 로그인 계정의 역할로 채운다(앱이 보내지 않음, 바꿀 수 없음). Evidence Pack의 '대표 외 처리 비율'을 처리 당시 역할로 센다. 없어도 앱은 그대로 동작하고, 역할은 지금 구성원 목록 기준으로 보충 — 공개 전 점검이 '주의'로 표시
   - **013 선택 (PASS 60)**: 국가별 수요 `demand_signals` — 나라별 확정 선주문·문의. 보기 구성원 누구나, 입력 대표·관리자. 없으면 '국가별 수요' 탭이 입력을 막고 안내 (다른 화면은 그대로). DB 검수(verify:db)에는 아직 시나리오 없음 — Live 확인 때 R-44
   - 이미 적용한 번호 이후만 추가 실행하면 됨 (005~013 재실행 안전)
3. Authentication > Users에서 OWNER 계정 생성 (email + password)

### [ENV] (`.env.local` 또는 Vercel Environment Variables)
4. `NEXT_PUBLIC_DATA_MODE=live`
5. `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
6. (선택) 앱 내 구성원 초대를 쓰려면 **서버 전용** `SUPABASE_SERVICE_ROLE_KEY` (NEXT_PUBLIC 금지). 없으면 §C의 SQL로 추가
   - 초대 메일 링크가 돌아올 주소: Supabase Authentication > URL Configuration의 Site URL / Redirect URLs에 배포 주소의 `/login` 추가

### [고객 회원가입 — 개인정보]
6-2. 가연인터내셔널 개인정보 처리방침 확정 후 `NEXT_PUBLIC_PRIVACY_POLICY_URL`(공개 URL), `NEXT_PUBLIC_PRIVACY_VERSION`(예: 2026-10-v1) 설정. **없으면 Live 회원가입이 비활성**(로그인만 가능). 계약 별지 제6호 적용 여부 확정.
6-3. Supabase Authentication > URL Configuration: Redirect URLs에 `/beauty/me`(가입 인증 메일) 추가. 이메일 인증을 켜 두면 인증 후 첫 로그인 때 가입이 완료됩니다.

### [최초 로그인]
7. `/login` 로그인 → "조직 만들기" → 해당 계정이 OWNER가 됨 (`bootstrap_organization` RPC)
8. 생성된 `organizations.id`를 `NEXT_PUBLIC_MIRYEO_ORG_ID`에 설정 (고객 화면 이벤트 기록 대상) → 재배포

### [VERCEL]
> 현재(2026-10-07 확인): Vercel 프로젝트가 이미 연결되어 있음. GitHub 기본 브랜치 = `claude/miryeo-kbeauty-growth-ax-9urrn9`이며 **push마다 Production 자동 배포**. 공개 주소 https://gayeon-miryeo-kbeauty-growth-ax.vercel.app (현재 **DEMO 모드**). 배포별 주소(`…-<hash>-ksh90813.vercel.app`)는 Vercel 로그인 보호가 걸려 있어 외부인은 공개 주소로만 접속.
9. Vercel > Project > Settings > Environment Variables에 위 ENV 반영 후 Redeploy (환경변수는 빌드 시 반영되므로 재배포 필수)
   - (선택) 고객 화면을 검색에 노출하려면 `NEXT_PUBLIC_ALLOW_INDEXING=on` (Live일 때만 적용, Business AX·로그인·API는 항상 검색 제외). 기본은 전체 검색 제외
9-1. 대표 계정으로 **`/ax/system` 공개 전 점검** → "공개 가능 — 문제 없음" 확인 (DB 설치·익명 노출·조직 ID·공개 상품·관리 키를 자동 확인, 조직 ID 복사 버튼 있음). 문제 항목은 화면의 '해결' 안내대로 처리

### [DATA]
> Supabase 연결 전에 Demo 주소에서 실데이터를 넣어 두었다면: Demo 주소의 데이터 관리 > 내보내기 > **백업 파일 받기** → Live 전환 후 대표 계정으로 같은 화면의 **백업 파일 가져오기** (중복 없이 추가만, 고객 개인정보 미포함)
10. 데이터 관리에서 실제 채널 → 상품 1~2개 → 재고 → 판매(1건 또는 `public/samples/sales_template.csv`) 입력, 고객 화면 공개할 상품은 "고객 화면에 공개" 체크

## C. 구성원 추가
- **앱 내 (권장)**: 설정 > 구성원 > 이메일·역할 입력 → 초대 (OWNER, `SUPABASE_SERVICE_ROLE_KEY` 필요). 초대받은 사람은 메일 링크 → 비밀번호 지정 → `/ax`
- **수동 (키 없이)**: Authentication에서 사용자 생성 후 SQL:
```sql
insert into organization_members (organization_id, user_id, role)
values ('<org id>', '<auth user id>', 'STAFF'); -- OWNER / ADMIN / STAFF
```

## D. 첫 주 운영 (Week 0)
> 앱의 **시작 가이드**(`/ax/start`, 대표·관리자)가 아래 순서를 저장된 데이터로 자동 체크합니다.
>
> **먼저 연습하려면** (Supabase 없이, Demo 주소): 시작 가이드 상단 **샘플 자료로 연습하기** → 빈 상태에서 가상 파일 3개(판매 8주·상품 정보·재고·추가 1주)를 내려받아 아래 순서를 그대로 해 봅니다. 연습 자료는 백업·이관에 들어가지 않고, 끝내면 시연 데이터로 돌아갑니다.

1. 설정 > 실증 운영: Pilot 시작일, AX OWNER 지정
2. 실증·Evidence > MONEY KPI 3: KPI별 Baseline 잠금 (실측·자기기록 값만, 측정 방법·기간 기록)
3. 데이터 관리 > 판매 입력·파일: 쇼핑몰/자체 엑셀(.xlsx·.csv) 그대로 업로드 → 열 매핑 확인 → **자료 진단**(기간·규모·합계) 확인 → 파일에만 있는 상품·채널은 그 자리에서 카테고리·판매가·유형 확인 후 등록 → 저장. 상품을 미리 등록하지 않아도 됨
3-1. 데이터 관리 > 상품 > 상품 일괄 등록: SKU + 정가·원가·사용기간·생산기간·최소 생산수량·**현재/안전/입고예정 재고** 열로 한 번에 보완 (있는 칸만 바뀜) → 품질 점검 탭에서 단위·날짜 실수 확인
5. 정책자금·보증·벤처 신청 시: 사업화·현장확인 > 사업화 실적 자료 → 인쇄/PDF + 근거 CSV 첨부. 담당자 면담·현장확인 전날: 같은 화면 '면담·현장확인 대비' 탭의 하루 전 점검·시연 순서
4. 매주: 실증·Evidence > 주간 리포트 → 인쇄 / PDF 저장 (리포트 끝에 **운영 점검 7항목** 포함 — 판매 입력·재고 갱신·데이터 품질 오류·Action 검토·결과 기록·Proof 확정·연체 미수금. 시작 가이드 하단과 같은 판정)
4-1. 대표 보고·회의: 대시보드 **보고 모드** (`/ax/present`) — 데이터에서 자동으로 만든 슬라이드 9장(직원은 매출·이익 제외 6장), ←/→ 넘김, 전체 화면, 인쇄·PDF(슬라이드 1장 = 가로 1쪽)

## E. 검증 도구 (개발자용 — 실제 Supabase DB에는 실행하지 않는다)
- `npm run verify:db` — 로컬 Postgres에 auth stub을 만들고 001~011 + RLS·트리거 169개 시나리오 실행, `setup_all.sql`이 최신인지 확인하고 새 DB에 한 번에 적용해 개별 migration 결과와 스키마가 같은지 비교
- `npm run setup-sql` — migration을 고친 뒤 `supabase/setup_all.sql` 다시 생성 (직접 수정 금지)
- `bash supabase/tests/live-e2e/run.sh` — 로컬 Supabase 호환 스택으로 앱을 **Live 모드로 빌드·실행**하고 브라우저 E2E 실행 (Phase A 9 + B 98 — 공개 전 점검 정상 판정과 RLS 해제 시 노출 탐지, 채널 입력 주기·정산 파일·가져오기 기록·되돌리기·500행 단위 저장 포함)
  - 전제: Postgres 16 실행 중, Supabase Auth 바이너리(`GOTRUE_BIN`, `github.com/supabase/auth`를 Go로 빌드), `npm i --no-save playwright-core@1.56` (설치된 Chromium 1194와 같은 버전), Chromium(`CHROMIUM_PATH`)
  - 구성: `stack.sh`(DB·Auth·게이트웨이·SMTP 수신), `gateway.mjs`(PostgREST 호환 최소 구현 — 검증 전용), `e2e.mjs`(Phase A/B)
  - 끝나면 `.next`가 Live 빌드이므로 `npm run build`로 다시 빌드

## F. 확인 체크
- Live에서 Supabase 오류 시 Error 화면이 떠야 정상 (Demo 숫자로 대체하지 않음)
- STAFF 계정: 채널·B2B·수출 메뉴 숨김 + RLS로 B2B/수출 조회 차단
- 고객 화면 Finder 완료 → `customer_events`에 행 생성 → AX 고객 인사이트 반영

## G. (선택) 대표 브리핑 AI 문장화 켜기 — 고객사 승인 후
외부 AI 사용료는 고객사 부담(계약 제16조). 꺼져 있어도 RULE 브리핑은 그대로 동작합니다.
1. Anthropic Console에서 API 키 발급 (사용 한도 설정 권장)
2. Vercel 환경변수 (서버 전용, NEXT_PUBLIC 금지): `ANTHROPIC_API_KEY`, `AI_BRIEFING_ENABLED=true`
3. 화면 버튼: `NEXT_PUBLIC_AI_BRIEFING=on` → Redeploy (빌드 시 반영)
4. 대표 계정으로 대시보드 > 대표 브리핑 > "AI 문장으로 요약" 1회 실행 → "숫자 검증 통과" 표시 확인
- 보내는 내용: RULE 브리핑 문장만 (원본 판매·고객 데이터·개인정보 없음). 기록에 없는 숫자가 나오면 자동 폐기.
- 사용 권한: 대표·관리자, 서버 인스턴스당 시간당 20회. 끄기: `AI_BRIEFING_ENABLED` 삭제 (즉시 503, 화면은 RULE 요약 유지)
