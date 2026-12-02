"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, LogOut, MessageSquare, Home, KeyRound, Building2 } from "lucide-react";
import { apiFetch } from "@/lib/client/api";

export interface PortalNavProps {
  role: string;
  fullName: string;
  flatLabel?: string | null;
}

export function PortalNav({ role, fullName, flatLabel }: PortalNavProps) {
  const router = useRouter();
  const isCommittee = ["ADMIN", "CHAIRMAN", "SECRETARY", "TREASURER"].includes(role);
  const isGuard = role === "GATE_GUARD";

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-950 text-white shadow-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2 font-bold tracking-tight">
            <ShieldCheck className="h-5 w-5 text-amber-400" />
            <span>Ashiana Society</span>
          </Link>
          <span className="hidden rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-amber-300 sm:inline-block">
            {role}
          </span>
          {flatLabel && (
            <span className="hidden text-xs text-slate-300 md:inline-block">{flatLabel}</span>
          )}
        </div>

        <nav className="flex flex-wrap items-center gap-2 text-sm">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <Home className="h-4 w-4" />
            Public
          </Link>
          {!isGuard && (
            <>
              <Link
                href="/resident"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-200 hover:bg-slate-800 hover:text-white"
              >
                <Building2 className="h-4 w-4" />
                Resident Portal
              </Link>
              <Link
                href="/feedback"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-emerald-300 hover:bg-slate-800"
              >
                <MessageSquare className="h-4 w-4" />
                Feedback &amp; WhatsApp
              </Link>
            </>
          )}
          {(isGuard || role === "ADMIN") && (
            <Link
              href="/guard"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-amber-300 hover:bg-slate-800"
            >
              <KeyRound className="h-4 w-4" />
              Gate Terminal
            </Link>
          )}
          {isCommittee && (
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-2.5 py-1.5 font-medium text-amber-300 hover:bg-amber-500/30"
            >
              Committee Admin
            </Link>
          )}
          <span className="hidden border-l border-slate-700 pl-3 text-xs text-slate-400 lg:inline">
            {fullName}
          </span>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </nav>
      </div>
    </header>
  );
}
