"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, LogOut, Menu, MonitorSmartphone, RefreshCw, Settings, X } from "lucide-react";
import { NavList } from "./Sidebar";
import { OPEN_DRAWER_EVENT } from "./MobileBottomNav";
import { QuickJump, QuickJumpButton } from "./QuickJump";
import { NotificationCenter } from "./NotificationCenter";
import { Layer } from "./Modal";
import { DeviceSwitch } from "@/components/device/DeviceView";
import { useSession } from "@/components/providers/SessionProvider";
import { useData } from "@/components/providers/DataProvider";
import { ROLE_LABEL } from "@/lib/permissions";
import { isLive } from "@/lib/config";
import { formatDateTimeKR } from "@/lib/date";
import type { Role } from "@/lib/types";

function useClickOutside<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return ref;
}

export function RoleMenu({ inline = false }: { inline?: boolean }) {
  const { role, roleReady, setDemoRole, userEmail, signOut } = useSession();
  const roleLabel = roleReady ? ROLE_LABEL[role] : "확인 중";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(open, () => setOpen(false));
  const roles: Role[] = ["OWNER", "ADMIN", "STAFF"];

  if (inline && !isLive) {
    return (
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Demo 역할">
        {roles.map((r) => (
          <button key={r} role="radio" aria-checked={role === r} onClick={() => setDemoRole(r)} className="pressable min-h-[44px] rounded-xl border-2 text-[0.9rem] font-semibold" style={role === r ? { borderColor: "var(--primary)", background: "var(--primary-soft)", color: "var(--primary)" } : { borderColor: "var(--border)" }}>
            {ROLE_LABEL[r]}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="relative" ref={ref}>
      {/* PASS 57 (D-173): 상단 막대는 검색·알림·이 버튼만 — 역할·화면 보기·새로고침·고객 화면·설정은 이 메뉴 안으로 */}
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="pressable flex min-h-[44px] items-center gap-2 rounded-xl px-1.5 hover:bg-surface-muted" data-tour="role" data-testid="profile-menu">
        <span className="flex h-9 w-9 items-center justify-center rounded-full text-[0.85rem] font-bold text-white" style={{ background: "var(--primary)" }} aria-hidden>
          {roleLabel.slice(0, 1)}
        </span>
        <span className="sr-only @4xl:hidden">내 메뉴: {roleLabel}</span>
        <span className="hidden text-[0.88rem] font-semibold @4xl:block">{roleLabel}{isLive ? "" : " (Demo)"}</span>
        <ChevronDown size={15} className="hidden text-ink-soft @md:block" aria-hidden />
      </button>
      {open && (
        <div className="ax-card modal-in absolute right-0 top-[52px] z-40 w-[17.5rem] p-2" style={{ boxShadow: "var(--shadow-card-hover)" }}>
          {!isLive ? (
            <div className="p-1.5">
              <div className="px-1 pb-1.5 text-[0.78rem] font-semibold text-ink-soft">역할 바꿔 보기 (Demo)</div>
              <div className="grid grid-cols-3 gap-1">
                {roles.map((r) => (
                  <button key={r} onClick={() => { setDemoRole(r); setOpen(false); }} aria-pressed={role === r} className="pressable min-h-[40px] rounded-lg text-[0.88rem] font-semibold" style={role === r ? { background: "var(--primary)", color: "#fff" } : { background: "var(--surface-muted)" }}>
                    {ROLE_LABEL[r]}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="px-2.5 py-2 text-[0.85rem]"><div className="truncate font-semibold">{userEmail}</div><div className="text-ink-soft">{roleReady ? ROLE_LABEL[role] : "역할 확인 중"}</div></div>
          )}
          <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
          <MenuTools close={() => setOpen(false)} />
          {isLive && (
            <button onClick={async () => { await signOut(); router.replace("/login"); }} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-2.5 text-[0.92rem] hover:bg-surface-muted" style={{ color: "var(--danger)" }}>
              <LogOut size={17} aria-hidden /> 로그아웃
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 내 메뉴 안의 도구 — 자주 쓰지 않아 상단 막대에서 뺀 것 (PASS 57) */
function MenuTools({ close }: { close: () => void }) {
  const { model, refresh } = useData();
  const [spinning, setSpinning] = useState(false);
  const row = "flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[0.92rem] font-medium hover:bg-surface-muted";
  return (
    <>
      <Link href="/beauty" onClick={close} className={row} data-tour="surface"><MonitorSmartphone size={17} className="text-ink-soft" aria-hidden /><span className="flex-1">고객 화면 보기</span><ChevronRight size={15} className="text-ink-soft" aria-hidden /></Link>
      <Link href="/ax/settings" onClick={close} className={row}><Settings size={17} className="text-ink-soft" aria-hidden /><span className="flex-1">설정 · 화면 색</span><ChevronRight size={15} className="text-ink-soft" aria-hidden /></Link>
      <button
        className={row}
        title={model ? `마지막 불러오기 ${formatDateTimeKR(model.snapshot.loadedAt)}` : undefined}
        onClick={async () => { setSpinning(true); await refresh(); setTimeout(() => setSpinning(false), 400); }}
      >
        <RefreshCw size={17} className={`text-ink-soft ${spinning ? "animate-spin" : ""}`} aria-hidden /><span className="flex-1">데이터 새로고침</span>
      </button>
      <DeviceSwitchRow />
    </>
  );
}

/** PC에서만: 모바일·나눠 보기 미리보기 (DeviceSwitch는 쓸 수 없는 화면에서 스스로 숨는다) */
function DeviceSwitchRow() {
  return (
    <div className="hidden px-2.5 pb-1.5 pt-1 lg:block">
      <div className="pb-1 text-[0.78rem] font-semibold text-ink-soft">화면 보기</div>
      <DeviceSwitch labelClass="inline" />
    </div>
  );
}

export function UtilityHeader() {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => setDrawerOpen(false), [pathname]);
  useEffect(() => {
    const open = () => setDrawerOpen(true);
    window.addEventListener(OPEN_DRAWER_EVENT, open);
    return () => window.removeEventListener(OPEN_DRAWER_EVENT, open);
  }, []);

  /* PASS 57 (D-173): 토스처럼 간단히 — 왼쪽 로고(모바일)·DEMO 표시, 오른쪽 검색·알림·내 메뉴. 시계·분석 기준은 홈 핵심 숫자 머리줄로 */
  return (
    <header data-print="hide" className="@container sticky top-0 z-20 bg-bg/90 backdrop-blur">
      <div className="flex h-[60px] items-center gap-1.5 px-4 lg:px-8">
        <button className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-muted lg:hidden" aria-label="메뉴 열기" onClick={() => setDrawerOpen(true)}>
          <Menu size={22} />
        </button>
        <Link href="/ax" className="font-display text-[1.1rem] font-bold lg:hidden">MIRYEO</Link>
        <span className="badge ml-1 hidden !px-2 !py-0.5 !text-[0.72rem] @md:inline-flex" style={isLive ? { background: "var(--success-soft)", color: "var(--success)" } : { background: "var(--warning-soft)", color: "var(--warning)" }}>
          {isLive ? "LIVE" : "DEMO"}
        </span>

        <div className="flex-1" />

        <QuickJumpButton />
        <NotificationCenter />
        <RoleMenu />
      </div>

      <QuickJump />
      {/* ☰ 전체 메뉴는 body 바로 아래(portal)에 그린다 — 헤더가 @container(컨테이너 쿼리)라서 안에 두면
          fixed 위치의 기준이 화면이 아니라 헤더(높이 64px)가 되어 메뉴가 헤더 띠 안에 갇히고 본문에 가려졌다 (2026-10-19 사용자 신고) */}
      {drawerOpen && (
        <Layer>
        <div className="fixed inset-0 z-[55] lg:hidden" role="dialog" aria-modal="true" aria-label="전체 메뉴">
          <button className="route-fade absolute inset-0 bg-black/45" aria-label="메뉴 닫기" tabIndex={-1} onClick={() => setDrawerOpen(false)} />
          <div className="route-fade absolute inset-y-0 left-0 w-[300px] max-w-[86vw] overflow-y-auto p-5" style={{ background: "var(--sidebar-bg)" }}>
            <div className="mb-4 flex items-center justify-between">
              {/* PC 사이드바 로고와 같은 모양 (M 표시 + MIRYEO / BUSINESS AX) */}
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-[10px] font-display text-[1.1rem] font-bold" style={{ background: "var(--wordmark)", color: "var(--sidebar-bg)" }} aria-hidden>M</span>
                <span>
                  <span className="block font-display text-[1.2rem] font-bold leading-none tracking-[0.06em]" style={{ color: "var(--sidebar-active-text)" }}>MIRYEO</span>
                  <span className="mt-1 block text-[0.66rem] font-bold uppercase leading-none tracking-[0.2em]" style={{ color: "var(--wordmark)" }}>Business AX</span>
                </span>
              </div>
              <button onClick={() => setDrawerOpen(false)} aria-label="닫기" className="flex h-11 w-11 items-center justify-center rounded-lg" style={{ color: "var(--sidebar-text)" }}>
                <X size={22} />
              </button>
            </div>
            <NavList onNavigate={() => setDrawerOpen(false)} />
            <Link href="/beauty" className="mt-2 flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 font-semibold" style={{ background: "var(--sidebar-active-bg)", color: "var(--sidebar-active-text)" }}>
              <MonitorSmartphone size={18} aria-hidden /> 고객 화면 보기
            </Link>
          </div>
        </div>
        </Layer>
      )}
    </header>
  );
}
