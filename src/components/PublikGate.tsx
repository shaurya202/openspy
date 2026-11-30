"use client";

import { useEffect, useRef, useState } from "react";
import {
  Compass,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import type { PublikGateStatus } from "@/types/openspy";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import {
  claimUrlWithReturn,
  inAppBrowserName,
  signInTarget,
} from "@/lib/signin-navigation";

interface PublikGateProps {
  status: PublikGateStatus;
  onStatusChange: (next: PublikGateStatus) => void;
  onDismiss?: () => void;
  onContinueWithoutAccount?: () => void;
  reason?: string | null;
}

const POLL_INTERVAL_MS = 3_000;
const POLL_MAX_MS = 10 * 60 * 1000;

export function PublikGate({
  status,
  onStatusChange,
  onDismiss,
  onContinueWithoutAccount,
  reason,
}: PublikGateProps) {
  const [waiting, setWaiting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [showOwnKeyForm, setShowOwnKeyForm] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [baseURL, setBaseURL] = useState("https://publikhq.com/api/v1");
  const [savingKey, setSavingKey] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [inAppBrowser, setInAppBrowser] = useState<string | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollStopAtRef = useRef<number>(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y(true, dialogRef, onDismiss);

  useEffect(() => {
    setInAppBrowser(inAppBrowserName(navigator.userAgent));
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  // Opening the modal can be the first request after a cold start; retry the
  // status GET once so a pending install gets provisioned.
  useEffect(() => {
    if (status.state !== "initializing") return;
    const timer = setTimeout(() => {
      fetch("/api/publik/status", {
        cache: "no-store",
        credentials: "same-origin",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((next: PublikGateStatus | null) => {
          if (next) onStatusChange(next);
        })
        .catch(() => {});
    }, 600);
    return () => clearTimeout(timer);
  }, [status.state, onStatusChange]);

  const pollStatusOnce = async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/publik/status", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) return false;
      const next = (await res.json()) as PublikGateStatus;
      onStatusChange(next);
      return next.authenticated;
    } catch {
      return false;
    }
  };

  const startPolling = () => {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    setWaiting(true);
    setNote("Waiting for you to finish signing in on Publik...");
    pollStopAtRef.current = Date.now() + POLL_MAX_MS;

    const tick = async () => {
      const done = await pollStatusOnce();
      if (done) {
        setWaiting(false);
        return;
      }
      if (Date.now() < pollStopAtRef.current) {
        pollTimerRef.current = setTimeout(tick, POLL_INTERVAL_MS);
      } else {
        setWaiting(false);
        setNote(
          "No sign-in detected after 10 minutes. Click Sign in with publik to try again."
        );
      }
    };

    pollTimerRef.current = setTimeout(tick, POLL_INTERVAL_MS);
  };

  // Coming back from Publik (same-tab return, or a desktop popup) must
  // re-read the cookie. iOS freezes timers while this tab is in the background.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      void pollStatusOnce();
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
    // pollStatusOnce closes over the latest status callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onStatusChange]);

  const handleRetry = async () => {
    setRetrying(true);
    setNote("Checking Publik configuration...");
    const started = Date.now();
    let outcome = "Checked the server.";
    try {
      const res = await fetch("/api/publik/status", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) {
        outcome = `OpenSpy could not re-check configuration (HTTP ${res.status}).`;
      } else {
        const next = (await res.json()) as PublikGateStatus;
        onStatusChange(next);
        if (next.authenticated) {
          outcome = "Publik is connected.";
        } else if (next.state === "sign_in" && next.claimUrl) {
          outcome = "Sign in with Publik is available.";
        } else if (next.state === "needs_setup") {
          outcome = next.message
            ? `Still not configured. ${next.message}`
            : "Still not configured. This server has no Publik app token.";
        } else if (next.state === "unreachable") {
          outcome =
            next.message || "publik is not reachable. Check your connection.";
        } else if (next.state === "initializing") {
          outcome = "Still preparing the Publik session. Try again in a moment.";
        } else {
          outcome = "Checked the server. Sign-in is not available yet.";
        }
      }
    } catch {
      outcome =
        "Could not reach this OpenSpy server. Check your connection and try again.";
    }
    const remaining = 700 - (Date.now() - started);
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining));
    }
    setNote(outcome);
    setRetrying(false);
  };

  const continueWithoutAccount = onContinueWithoutAccount ?? onDismiss;

  const handleSaveOwnKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!apiKey.trim()) {
      setFormError("Enter an API key to continue.");
      return;
    }

    setSavingKey(true);
    try {
      const res = await fetch("/api/publik/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "save_own_key",
          apiKey: apiKey.trim(),
          baseURL: baseURL.trim() || "https://publikhq.com/api/v1",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to save key.");
      } else {
        onStatusChange(json as PublikGateStatus);
      }
    } catch {
      setFormError("Network error while saving key.");
    } finally {
      setSavingKey(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (onDismiss && e.target === e.currentTarget) onDismiss();
      }}
      className="openspy-scrim-in fixed inset-0 z-50 flex items-center justify-center bg-[#04060a]/78 px-4 py-8 overflow-y-auto backdrop-blur-sm"
    >
      {/* Subtle orbital horizon rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute left-1/2 top-[58%] -translate-x-1/2 -translate-y-1/2 w-[1100px] h-[1100px] rounded-full border border-cyan-500/10 bg-[radial-gradient(circle_at_50%_20%,rgba(14,116,144,0.14),transparent_60%)]" />
        <div className="absolute left-1/2 top-[58%] -translate-x-1/2 -translate-y-1/2 w-[780px] h-[780px] rounded-full border border-slate-500/10" />
      </div>

      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Sign in to OpenSpy"
        className="openspy-modal-in openspy-modal relative z-10 w-full max-w-md rounded-2xl border border-slate-700/40 p-7"
      >
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-400/35 bg-cyan-500/10 text-cyan-300">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-wider text-slate-100 font-mono">
                OPENSPY
              </h1>
              <p className="text-[11px] text-slate-400 tracking-wide">
                PUBLIC SPOT &amp; LANDMARK RECON
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-mono text-emerald-300">
              <ShieldCheck className="h-3 w-3" />
              ANTI-DOXXING
            </span>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Close sign-in"
                className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700/60 text-slate-400 transition hover:border-slate-500 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {reason && (
          <p className="mb-4 rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-3 py-2 text-[11px] leading-relaxed text-cyan-100">
            {reason}
          </p>
        )}

        <div className="rounded-xl border border-slate-800 bg-[#070a10]/80 p-4 mb-5">
          <h2 className="text-sm font-medium text-slate-100 mb-1.5">
            {status.state === "needs_setup"
              ? "AI visual recon is not available"
              : "Sign in with Publik"}
          </h2>
          {status.state === "initializing" ? (
            <p className="text-xs text-slate-300 leading-relaxed">
              Initializing secure Publik session and verifying install
              credentials...
            </p>
          ) : status.state === "unreachable" ? (
            <p className="text-xs text-amber-300/90 leading-relaxed">
              {status.message ||
                "publik is not reachable. Check your connection."}
            </p>
          ) : status.state === "needs_setup" ? (
            <div className="space-y-2">
              <p className="text-xs text-slate-300 leading-relaxed">
                This server cannot offer Sign in with Publik, so AI recon will
                not run. EXIF GPS and on-device sign reading still work with
                no account. You can also add your own API key below.
              </p>
              {status.message && (
                <p className="text-[11px] font-mono leading-relaxed text-amber-200/90">
                  {status.message}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-300 leading-relaxed">
              EXIF GPS and on-device sign reading work with no account. Sign in
              with Publik to add AI visual clue analysis — free with your
              Publik account.
            </p>
          )}
          {note && (
            <p
              role="status"
              aria-live="polite"
              className="mt-2.5 text-[11px] font-mono text-cyan-300"
            >
              {note}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          {status.state === "initializing" && (
            <button
              type="button"
              disabled
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-4 py-2.5 text-sm font-medium text-cyan-200 opacity-85 cursor-not-allowed"
            >
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Preparing Publik sign-in...</span>
            </button>
          )}

          {inAppBrowser && (
            <p className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-100">
              Sign-in does not work in the {inAppBrowser} browser. Open this
              page in Safari, then use Sign in with Publik.
            </p>
          )}

          {status.state === "sign_in" && status.claimUrl && (
            <a
              href={status.claimUrl}
              onClick={(e) => {
                if (!status.claimUrl) return;
                const url = claimUrlWithReturn(
                  status.claimUrl,
                  window.location.href
                );
                const target = signInTarget({
                  userAgent: navigator.userAgent,
                  maxTouchPoints: navigator.maxTouchPoints,
                  platform: navigator.platform,
                });
                // Phones follow the link itself. preventDefault + window.open
                // is what iOS Safari blocks, and it also freezes the poll.
                if (target === "same-tab") {
                  e.currentTarget.href = url;
                  return;
                }
                e.preventDefault();
                const popup = window.open(url, "_blank");
                if (!popup) {
                  window.location.assign(url);
                  return;
                }
                try {
                  popup.opener = null;
                } catch {
                  // The opened page can refuse this. The poll still works.
                }
                startPolling();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-[#05070b] transition hover:bg-cyan-300 cursor-pointer"
            >
              <span>
                {waiting ? "Waiting for Publik sign-in..." : "Sign in with Publik"}
              </span>
              <ExternalLink className="h-4 w-4" />
            </a>
          )}

          {(status.state === "unreachable" ||
            status.state === "needs_setup" ||
            waiting) && (
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              aria-busy={retrying}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-4 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`}
              />
              <span>{retrying ? "Checking..." : "Retry"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowOwnKeyForm((v) => !v)}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-800 bg-transparent px-4 py-2 text-xs text-slate-400 transition hover:border-slate-700 hover:text-slate-200 cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>
              {showOwnKeyForm ? "Hide custom key" : "Use my own API key"}
            </span>
          </button>

          {continueWithoutAccount && (
            <button
              type="button"
              onClick={continueWithoutAccount}
              className="mt-1 w-full rounded-lg px-4 py-2 text-xs text-slate-400 transition hover:text-slate-200 cursor-pointer"
            >
              Continue without an account
            </button>
          )}
        </div>

        {showOwnKeyForm && (
          <form
            onSubmit={handleSaveOwnKey}
            className="mt-4 space-y-3 rounded-xl border border-slate-800 bg-[#070a10] p-4"
          >
            <div>
              <label className="block text-[11px] font-mono text-slate-400 mb-1">
                API KEY (OVERRIDES SERVER ENV)
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="pk_live_... or provider key"
                className="w-full rounded-lg border border-slate-700/80 bg-[#0b1018] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono text-slate-400 mb-1">
                BASE URL
              </label>
              <input
                type="url"
                value={baseURL}
                onChange={(e) => setBaseURL(e.target.value)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#0b1018] px-3 py-2 text-xs font-mono text-slate-100 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            {formError && (
              <p className="text-xs text-rose-400">{formError}</p>
            )}
            <button
              type="submit"
              disabled={savingKey}
              className="w-full rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-[#05070b] transition hover:bg-white cursor-pointer disabled:opacity-50"
            >
              {savingKey ? "Connecting..." : "Save key & enable AI"}
            </button>
          </form>
        )}

        <p className="mt-5 text-[11px] text-slate-500 leading-relaxed">
          Built strictly as an anti-gatekeeping travel, landmark &amp; public
          spot finder. Faces are blurred locally in your browser before
          analysis; private residential interiors are refused.
        </p>
      </div>
    </div>
  );
}
