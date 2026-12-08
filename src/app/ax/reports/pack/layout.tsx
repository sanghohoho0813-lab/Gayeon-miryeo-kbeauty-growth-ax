import type { Metadata } from "next";

// 화면 제목 (PASS 40, D-145) — 12주 실증 Evidence Pack (PASS 45, D-160)
export const metadata: Metadata = { title: "12주 Evidence Pack" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
