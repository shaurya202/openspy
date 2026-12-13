"use client";

import {
  Compass,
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
    <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between gap-2 px-2.5 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
      {/* Left Board Register: Brand + Recon Mode Split-Flaps */}
      <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
        <div className="openspy-glass openspy-chamfer flex items-center gap-2 border border-[#2c2f36] px-2.5 py-1.5 sm:px-3">
          <button
            type="button"
            onClick={onResetGlobe}
            title="Reset Orbital Globe View"
            aria-label="Reset orbital globe view"
            className="openspy-press openspy-flap flex h-7 w-7 items-center justify-center rounded-[2px] text-[#f5b82e] transition hover:border-[#f5b82e]/60 cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5" />
          </button>
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold tracking-[0.2em] text-[#f2ede0] font-mono">
                OPENSPY
              </span>
              <span className="hidden md:inline-flex items-center gap-1 rounded-[2px] border border-[#63c77a]/35 bg-[#63c77a]/10 px-1.5 py-0.5 text-[10px] font-mono tracking-wider text-[#63c77a]">
                <ShieldCheck className="h-3 w-3" />
                PUBLIC SPOTS
              </span>
            </div>
            <p className="hidden sm:block text-[10px] font-mono uppercase tracking-[0.12em] text-[#9a9486]">
              Departure Board Spot Locator
            </p>
          </div>
        </div>

        {/* Mode Split-Flaps (tucked along the top-left rail instead of centered template pill) */}
        <div className="openspy-glass hidden sm:flex items-center gap-1 rounded-[3px] border border-[#2c2f36] p-1">
          <button
            type="button"
            onClick={() => onModeChange("quick")}
            title="Fast single-pass visual & web check"
            className={`openspy-press flex items-center gap-1.5 rounded-[2px] px-2.5 py-1.5 text-[11px] font-mono tracking-wider transition cursor-pointer ${
              mode === "quick"
                ? "bg-[#f5b82e] text-[#11100b] font-semibold"
                : "openspy-flap text-[#9a9486] hover:text-[#f2ede0]"
            }`}
          >
            <Zap className="h-3 w-3" />
            <span>QUICK</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange("deep")}
            title="Multi-pass deep landmark & OSINT recon"
            className={`openspy-press flex items-center gap-1.5 rounded-[2px] px-2.5 py-1.5 text-[11px] font-mono tracking-wider transition cursor-pointer ${
              mode === "deep"
                ? "bg-[#f5b82e] text-[#11100b] font-semibold"
                : "openspy-flap text-[#9a9486] hover:text-[#f2ede0]"
            }`}
          >
            <Sparkles className="h-3 w-3" />
            <span>DEEP</span>
          </button>
        </div>
      </div>

      {/* Right Register: Account/Usage Flap & History Log */}
      <div className="pointer-events-auto openspy-glass flex items-center gap-1.5 rounded-[3px] border border-[#2c2f36] p-1">
        <button
          type="button"
          onClick={onOpenSettings}
          className="openspy-press openspy-flap flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-[2px] px-2 sm:px-2.5 py-1 text-[11px] font-mono tracking-wider text-[#f2ede0] transition hover:border-[#f5b82e]/50 cursor-pointer"
          title="Publik Account, Usage & API Keys"
          aria-label="Publik account and settings"
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              wallet.connected ? "bg-[#63c77a]" : "bg-[#f5b82e]"
            }`}
          />
          <span>{usageBadgeLabel}</span>
          {wallet.handle && (
            <span className="hidden lg:inline text-[#9a9486]">
              @{wallet.handle}
            </span>
          )}
          <Settings className="h-3 w-3 text-[#9a9486] ml-0.5" />
        </button>

        <button
          type="button"
          onClick={onOpenHistory}
          className="openspy-press openspy-flap relative flex min-h-8 items-center gap-1.5 rounded-[2px] px-2 sm:px-2.5 py-1 text-[11px] font-mono tracking-wider text-[#d6d0c2] transition hover:border-[#f5b82e]/50 hover:text-[#f2ede0] cursor-pointer"
          title="Local Scan History"
          aria-label="Open recon history"
        >
          <History className="h-3 w-3 text-[#9a9486]" />
          <span className="hidden md:inline">LOG</span>
          {historyCount > 0 && (
            <span className="rounded-[2px] bg-[#f5b82e] px-1 text-[10px] font-bold text-[#11100b]">
              {historyCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
