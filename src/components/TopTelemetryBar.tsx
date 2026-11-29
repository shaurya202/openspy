"use client";

import {
  Compass,
  Globe2,
  History,
  Settings,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import type { PublikWalletSummary, ScanMode } from "@/types/openspy";

interface TopTelemetryBarProps {
  mode: ScanMode;
  onModeChange: (mode: ScanMode) => void;
  wallet: PublikWalletSummary;
  authenticated: boolean;
  historyCount: number;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onResetGlobe: () => void;
}

export function TopTelemetryBar({
  mode,
  onModeChange,
  wallet,
  authenticated,
  historyCount,
  onOpenHistory,
  onOpenSettings,
  onResetGlobe,
}: TopTelemetryBarProps) {
  const usageBadgeLabel = (() => {
    if (!authenticated) return "SIGN IN";
    if (wallet.hasCustomKey && !wallet.handle && wallet.used_percent === null) {
      return "CUSTOM KEY";
    }
    if (typeof wallet.used_percent === "number") {
      return `USED ${wallet.used_percent.toFixed(1)}%`;
    }
    if (typeof wallet.prepaid_remaining_percent === "number") {
      return `PREPAID ${wallet.prepaid_remaining_percent}%`;
    }
    if (typeof wallet.remaining_percent === "number") {
      return `PLAN ${wallet.remaining_percent.toFixed(1)}% LEFT`;
    }
    return wallet.connected ? "PUBLIK LINKED" : "OFFLINE";
  })();

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-3 px-3 py-3 sm:px-5">
      {/* Brand & Anti-Gatekeeping Mission */}
      <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-slate-700/40 bg-[#090d14]/86 px-3 py-2 backdrop-blur-xl shadow-lg">
        <button
          type="button"
          onClick={onResetGlobe}
          title="Reset Orbital Globe View"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/35 bg-cyan-500/10 text-cyan-300 transition hover:bg-cyan-500/20 cursor-pointer"
        >
          <Compass className="h-4 w-4" />
        </button>
        <div className="leading-tight">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold tracking-[0.16em] text-slate-100 font-mono">
              OPENSPY
            </span>
            <span className="hidden md:inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-mono text-emerald-300">
              <ShieldCheck className="h-2.5 w-2.5" />
              PUBLIC SPOTS ONLY
            </span>
          </div>
          <p className="hidden sm:block text-[11px] text-slate-400">
            Anti-Gatekeeping Travel &amp; Landmark Recon
          </p>
        </div>
      </div>

      {/* Center: Quick Recon vs Deep Recon */}
      <div className="pointer-events-auto hidden sm:flex items-center rounded-xl border border-slate-700/40 bg-[#090d14]/86 p-1 backdrop-blur-xl shadow-lg">
        <button
          type="button"
          onClick={() => onModeChange("quick")}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-mono transition cursor-pointer ${
            mode === "quick"
              ? "bg-cyan-400/15 text-cyan-300 border border-cyan-400/35"
              : "text-slate-400 hover:text-slate-200 border border-transparent"
          }`}
        >
          <Zap className="h-3.5 w-3.5" />
          <span>QUICK RECON</span>
        </button>
        <button
          type="button"
          onClick={() => onModeChange("deep")}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-mono transition cursor-pointer ${
            mode === "deep"
              ? "bg-amber-400/15 text-amber-300 border border-amber-400/35"
              : "text-slate-400 hover:text-slate-200 border border-transparent"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>DEEP RECON</span>
        </button>
      </div>

      {/* Right: Usage Share Badge, History, Settings */}
      <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-slate-700/40 bg-[#090d14]/86 px-2.5 py-1.5 backdrop-blur-xl shadow-lg">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700/60 bg-slate-900/70 px-2.5 py-1.5 text-[11px] font-mono text-slate-200 transition hover:border-cyan-400/40 cursor-pointer"
          title="AI Account & Usage"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              wallet.connected ? "bg-emerald-400" : "bg-amber-400"
            }`}
          />
          <span>{usageBadgeLabel}</span>
          {wallet.handle && (
            <span className="hidden lg:inline text-slate-400">
              @{wallet.handle}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenHistory}
          className="relative flex items-center gap-1.5 rounded-lg border border-slate-700/60 bg-slate-900/70 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white cursor-pointer"
          title="Local Scan History (IndexedDB)"
        >
          <History className="h-3.5 w-3.5" />
          <span className="hidden md:inline text-[11px] font-mono">
            HISTORY
          </span>
          {historyCount > 0 && (
            <span className="rounded bg-cyan-500/20 px-1 text-[10px] font-mono text-cyan-300">
              {historyCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onResetGlobe}
          className="sm:hidden flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/60 bg-slate-900/70 text-slate-300 cursor-pointer"
          title="Reset Globe"
        >
          <Globe2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/60 bg-slate-900/70 text-slate-300 transition hover:border-slate-500 hover:text-white cursor-pointer"
          title="Settings & API Keys"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
