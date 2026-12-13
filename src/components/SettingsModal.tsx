"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogOut,
  RefreshCw,
  Shield,
  X,
} from "lucide-react";
import type {
  PublikGateStatus,
  PublikModelInfo,
  PublikWalletSummary,
} from "@/types/openspy";
import { useDialogA11y } from "@/lib/use-dialog-a11y";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  wallet: PublikWalletSummary;
  selectedModel: string | null;
  onSelectModel: (model: string | null) => void;
  onStatusUpdate: (status: PublikGateStatus) => void;
}

export function SettingsModal({
  open,
  onClose,
  wallet,
  selectedModel,
  onSelectModel,
  onStatusUpdate,
}: SettingsModalProps) {
  const [apiKey, setApiKey] = useState("");
  const [baseURL, setBaseURL] = useState(
    wallet.customBaseUrl || "https://publikhq.com/api/v1"
  );
  const [models, setModels] = useState<PublikModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [showCustomKeyForm, setShowCustomKeyForm] = useState(wallet.hasCustomKey);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y(open, dialogRef, onClose);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSavedNotice(null);
    setShowCustomKeyForm(wallet.hasCustomKey);
    setBaseURL(wallet.customBaseUrl || "https://publikhq.com/api/v1");
    setLoadingModels(true);
    fetch("/api/publik/models", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: { models?: PublikModelInfo[] }) => {
        if (Array.isArray(data.models)) {
          setModels(data.models);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingModels(false));
  }, [open, wallet.customBaseUrl, wallet.hasCustomKey]);

  if (!open) return null;

  const refreshWallet = async () => {
    try {
      const res = await fetch("/api/publik/status", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (res.ok) {
        const next = (await res.json()) as PublikGateStatus;
        onStatusUpdate(next);
      }
    } catch {
      // Ignore
    }
  };

  const handleSaveCustomKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(null);
    if (!apiKey.trim()) {
      setError("Enter a custom API key to override.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/publik/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "save_own_key",
          apiKey: apiKey.trim(),
          baseURL: baseURL.trim() || "https://publikhq.com/api/v1",
          modelOverride: selectedModel,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message || "Failed to save API key.");
      } else {
        onStatusUpdate(json as PublikGateStatus);
        setApiKey("");
        setSavedNotice("Custom API key saved in secure HttpOnly cookie.");
      }
    } catch {
      setError("Network error while saving settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleClearCustomKey = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/publik/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "clear_own_key" }),
      });
      if (res.ok) {
        const json = (await res.json()) as PublikGateStatus;
        onStatusUpdate(json);
        setSavedNotice("Reverted to Publik session credentials.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTelemetry = async (enabled: boolean) => {
    setError(null);
    try {
      const res = await fetch("/api/publik/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "set_telemetry",
          telemetryEnabled: enabled,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as PublikGateStatus;
        onStatusUpdate(json);
        setSavedNotice(enabled ? "Usage count enabled." : "Usage count disabled.");
      } else {
        setError("Could not update usage count preference.");
      }
    } catch {
      setError("Network error while updating preference.");
    }
  };

  const handleSignOut = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/publik/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "sign_out" }),
      });
      if (res.ok) {
        const json = (await res.json()) as PublikGateStatus;
        onStatusUpdate(json);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const usagePercent =
    typeof wallet.used_percent === "number"
      ? wallet.used_percent
      : typeof wallet.prepaid_remaining_percent === "number"
        ? 100 - wallet.prepaid_remaining_percent
        : null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="openspy-scrim-in fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Publik Account and Recon Settings"
        className="openspy-modal-in openspy-modal w-full max-w-lg max-h-[90vh] overflow-y-auto openspy-scroll rounded-[4px] border border-[#2c2f36] p-6 space-y-5"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xs font-mono uppercase tracking-[0.16em] text-[#f2ede0]">
              Publik Account &amp; Recon Settings
            </h2>
            <p className="text-[11px] text-[#9a9486] mt-0.5">
              Per-visitor credentials are stored safely in HttpOnly cookies.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="openspy-flap rounded-[2px] p-1.5 text-[#9a9486] hover:text-[#f2ede0] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Publik Wallet Usage Share (NO dollar/cent amounts) */}
        <div className="rounded-[3px] border border-[#2c2f36] bg-[#0a0b0d] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#f5b82e]">
              PUBLIK USAGE SHARE
            </span>
            <button
              type="button"
              onClick={refreshWallet}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-[#9a9486] hover:text-[#f2ede0] cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[#9a9486] text-[10px] font-mono uppercase tracking-wider">
                ACCOUNT
              </div>
              <div className="text-[#f2ede0] font-medium mt-0.5">
                {wallet.handle
                  ? `@${wallet.handle}`
                  : wallet.hasCustomKey
                    ? "Custom Key Active"
                    : "Publik Session"}
              </div>
            </div>
            <div>
              <div className="text-[#9a9486] text-[10px] font-mono uppercase tracking-wider">PLAN</div>
              <div className="text-[#f2ede0] font-medium mt-0.5">
                {wallet.planLabel ||
                  (wallet.planKind === "pack" ? "Prepaid Pack" : "Standard")}
              </div>
            </div>
          </div>

          {typeof wallet.used_percent === "number" && (
            <div>
              <div className="flex justify-between text-[11px] font-mono text-[#d6d0c2] mb-1">
                <span>Monthly / Trial Used</span>
                <span>{wallet.used_percent.toFixed(1)}%</span>
              </div>
              <div className="h-2 w-full rounded-[1px] bg-[#1b1d22] overflow-hidden">
                <div
                  className="h-full bg-[#f5b82e]"
                  style={{ width: `${Math.min(100, wallet.used_percent)}%` }}
                />
              </div>
            </div>
          )}

          {typeof wallet.prepaid_remaining_percent === "number" && (
            <div>
              <div className="flex justify-between text-[11px] font-mono text-[#d6d0c2] mb-1">
                <span>Prepaid Remaining</span>
                <span>{wallet.prepaid_remaining_percent}%</span>
              </div>
              <div className="h-2 w-full rounded-[1px] bg-[#1b1d22] overflow-hidden">
                <div
                  className="h-full bg-[#63c77a]"
                  style={{
                    width: `${Math.min(100, wallet.prepaid_remaining_percent)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {usagePercent === null && (
            <p className="text-[11px] text-[#9a9486]">
              Usage percentage will appear here when linked to an active Publik
              plan or prepaid pack.
            </p>
          )}

          {wallet.ai_providers.length > 0 && (
            <div className="text-[10px] text-[#9a9486]">
              AI providers via Publik:{" "}
              <span className="text-[#d6d0c2]">
                {wallet.ai_providers.join(", ")}
              </span>
            </div>
          )}

          {wallet.top_up_url && (
            <a
              href={wallet.top_up_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-[#f5b82e] hover:text-[#ffc745]"
            >
              <span>Manage Publik Wallet &amp; Plan</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        {/* Model Selection (Tiers + GET /api/v1/models for Publik, text input for custom providers) */}
        <div className="rounded-[3px] border border-[#2c2f36] bg-[#0a0b0d] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#d6d0c2]">
              VISION MODEL OVERRIDE
            </label>
            {loadingModels && baseURL.toLowerCase().includes("publikhq.com") && (
              <span className="text-[10px] font-mono text-[#9a9486]">
                Loading /models...
              </span>
            )}
          </div>
          {baseURL.toLowerCase().includes("publikhq.com") ? (
            <>
              <select
                value={selectedModel || ""}
                onChange={(e) => onSelectModel(e.target.value || null)}
                className="w-full rounded-[2px] border border-[#2c2f36] bg-[#16181c] px-3 py-2 text-xs font-mono text-[#f2ede0] focus:border-[#f5b82e] focus:outline-none"
              >
                <option value="">
                  Auto by Recon Mode (publik-balanced / publik-smart)
                </option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} {m.isTier ? "(Publik Tier)" : ""}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-[#9a9486]">
                Uses Publik tiers (publik-fast, publik-balanced, publik-smart)
                or exact vendor/model IDs returned by GET /api/v1/models.
              </p>
            </>
          ) : (
            <>
              <input
                type="text"
                value={selectedModel || ""}
                onChange={(e) => onSelectModel(e.target.value || null)}
                placeholder="e.g. gpt-4o, gemini-2.5-pro, qwen2.5-vl"
                className="w-full rounded-[2px] border border-[#2c2f36] bg-[#16181c] px-3 py-2 text-xs font-mono text-[#f2ede0] placeholder:text-[#5c5950] focus:border-[#f5b82e] focus:outline-none"
              />
              <p className="text-[10px] text-[#9a9486]">
                Enter any vision-capable model ID supported by your custom
                OpenAI-compatible endpoint.
              </p>
            </>
          )}
        </div>

        {/* Custom API Key Override (Progressive Disclosure) */}
        <div className="rounded-[3px] border border-[#2c2f36] bg-[#0a0b0d] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowCustomKeyForm((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#d6d0c2] hover:text-[#f5b82e] cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#f5b82e]" />
              <span>USE MY OWN API KEY</span>
              <span className="text-[#9a9486]">
                {showCustomKeyForm ? "▾" : "▸"}
              </span>
            </button>
            {wallet.hasCustomKey && (
              <button
                type="button"
                onClick={handleClearCustomKey}
                disabled={saving}
                className="text-[11px] font-mono text-[#f5b82e] hover:text-[#ffc745] cursor-pointer"
              >
                Clear Custom Key
              </button>
            )}
          </div>

          {showCustomKeyForm && (
            <form onSubmit={handleSaveCustomKey} className="space-y-3 pt-1">
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  wallet.hasCustomKey
                    ? "Custom key active (enter new key to replace)"
                    : "pk_live_... or OpenAI-compatible key"
                }
                className="w-full rounded-[2px] border border-[#2c2f36] bg-[#16181c] px-3 py-2 text-xs font-mono text-[#f2ede0] placeholder:text-[#5c5950] focus:border-[#f5b82e] focus:outline-none"
              />

              <input
                type="url"
                value={baseURL}
                onChange={(e) => setBaseURL(e.target.value)}
                placeholder="https://publikhq.com/api/v1"
                className="w-full rounded-[2px] border border-[#2c2f36] bg-[#16181c] px-3 py-2 text-xs font-mono text-[#f2ede0] placeholder:text-[#5c5950] focus:border-[#f5b82e] focus:outline-none"
              />

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-[2px] bg-[#f5b82e] px-3 py-2 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#11100b] transition hover:bg-[#ffc745] cursor-pointer disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Custom Key"}
              </button>
            </form>
          )}

          {error && <p className="text-xs text-[#e0563c]">{error}</p>}
          {savedNotice && (
            <p className="flex items-center gap-1.5 text-xs text-[#63c77a]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savedNotice}
            </p>
          )}
        </div>

        {/* Telemetry & Sign Out */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-xs text-[#d6d0c2] cursor-pointer">
            <input
              type="checkbox"
              checked={wallet.telemetryEnabled}
              onChange={(e) => handleToggleTelemetry(e.target.checked)}
              className="accent-[#f5b82e]"
            />
            <Shield className="h-3.5 w-3.5 text-[#9a9486]" />
            <span>Anonymous Publik usage count</span>
          </label>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#e0563c]/45 bg-[#e0563c]/10 px-3 py-1.5 text-xs font-mono text-[#e0563c] hover:bg-[#e0563c]/20 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Disconnect</span>
          </button>
        </div>
      </div>
    </div>
  );
}
