"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import {
  Compass,
  KeyRound,
  LogIn,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import type { PublikGateStatus } from "@/types/openspy";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { claimUrlWithReturn, inAppBrowserName } from "@/lib/signin-navigation";

// https://publikhq.com/embed.js: shows publik's sign-in in a frame over this page.
declare global {
  interface Window {
    Publik?: {
      signIn(options: { embedUrl: string }): Promise<{ signedIn: boolean }>;
    };
  }
}

interface PublikGateProps {
  status: PublikGateStatus;
  onStatusChange: (next: PublikGateStatus) => void;
  onDismiss?: () => void;
  onContinueWithoutAccount?: () => void;
  reason?: string | null;
}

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

  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y(true, dialogRef, onDismiss);

  useEffect(() => {
    setInAppBrowser(inAppBrowserName(navigator.userAgent));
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

  // Sign in with Publik in publik's frame over this page: no tab, no window.
  // When the frame closes, the status route says whether the visitor is in.
  const signInInPage = async (embedUrl: string, fallbackUrl: string) => {
    setWaiting(true);
    setNote("Finish signing in with Publik...");
    const result = await window.Publik!.signIn({ embedUrl }).catch(() => null);
    if (!result) {
      window.location.assign(fallbackUrl);
      return;
    }
    const done = await pollStatusOnce();
    setWaiting(false);
    setNote(
      done
        ? null
        : "You are not signed in yet. Click Sign in with Publik to try again."
    );
  };

  // Coming back from Publik (same-tab return) must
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
      className="openspy-scrim-in fixed inset-0 z-50 flex items-center justify-center bg-[#0c0d0f]/82 px-4 py-8 overflow-y-auto"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Sign in to OpenSpy"
        className="openspy-modal-in openspy-modal relative z-10 w-full max-w-md rounded-[4px] border border-[#2c2f36] p-6"
      >
        <div className="-mx-6 -mt-6 mb-5 h-1.5 openspy-diagonal-rail border-b border-[#2c2f36]" />
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="openspy-flap flex h-8 w-8 items-center justify-center rounded-[2px] text-[#f5b82e]">
              <Compass className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-xs font-semibold tracking-[0.2em] text-[#f2ede0] font-mono">
                OPENSPY
              </h1>
              <p className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#9a9486]">
                PUBLIC SPOT &amp; LANDMARK RECON
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-[2px] border border-[#63c77a]/40 bg-[#63c77a]/10 px-2 py-0.5 text-[10px] font-mono text-[#63c77a]">
              <ShieldCheck className="h-3 w-3" />
              ANTI-DOXXING
            </span>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Close sign-in"
                className="openspy-flap flex h-7 w-7 items-center justify-center rounded-[2px] text-[#9a9486] transition hover:text-[#f2ede0] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {reason && (
          <p className="mb-4 rounded-[3px] border border-[#f5b82e]/40 bg-[#f5b82e]/10 px-3 py-2 text-[11px] leading-relaxed text-[#f2ede0]">
            {reason}
          </p>
        )}

        <div className="rounded-[3px] border border-[#2c2f36] bg-[#0a0b0d] p-4 mb-4">
          <h2 className="text-xs font-mono uppercase tracking-wider text-[#f2ede0] mb-1.5">
            {status.state === "needs_setup"
              ? "AI visual recon is not available"
              : "Sign in with Publik"}
          </h2>
          {status.state === "initializing" ? (
            <p className="text-xs text-[#d6d0c2] leading-relaxed">
              Initializing secure Publik session and verifying install
              credentials...
            </p>
          ) : status.state === "unreachable" ? (
            <p className="text-xs text-[#f5b82e] leading-relaxed">
              {status.message ||
                "publik is not reachable. Check your connection."}
            </p>
          ) : status.state === "needs_setup" ? (
            <div className="space-y-2">
              <p className="text-xs text-[#d6d0c2] leading-relaxed">
                This server cannot offer Sign in with Publik, so AI recon will
                not run. EXIF GPS and on-device sign reading still work with
                no account. You can also add your own API key below.
              </p>
              {status.message && (
                <p className="text-[11px] font-mono leading-relaxed text-[#f5b82e]">
                  {status.message}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#d6d0c2] leading-relaxed">
              EXIF GPS and on-device sign reading work with no account. Sign in
              with Publik to add AI visual clue analysis, free with your
              Publik account.
            </p>
          )}
          {note && (
            <p
              role="status"
              aria-live="polite"
              className="mt-2.5 text-[11px] font-mono text-[#f5b82e]"
            >
              {note}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          {status.state === "initializing" && (
            <button
              type="button"
              disabled
              className="openspy-flap flex w-full items-center justify-center gap-2 rounded-[2px] border-[#f5b82e]/40 px-4 py-2.5 text-xs font-mono uppercase tracking-wider text-[#f5b82e] opacity-85 cursor-not-allowed"
            >
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Preparing Publik sign-in...</span>
            </button>
          )}

          {inAppBrowser && (
            <p className="rounded-[3px] border border-[#f5b82e]/45 bg-[#f5b82e]/10 px-3 py-2 text-[11px] leading-relaxed text-[#f2ede0]">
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
                // Without publik's frame, the link opens publik's page in
                // this tab and comes back through return_to.
                if (!status.embedUrl || !window.Publik?.signIn) {
                  e.currentTarget.href = url;
                  return;
                }
                e.preventDefault();
                void signInInPage(status.embedUrl, url);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-[2px] bg-[#f5b82e] px-4 py-2.5 text-xs font-mono font-semibold uppercase tracking-wider text-[#11100b] transition hover:bg-[#ffc745] cursor-pointer"
            >
              <span>
                {waiting ? "Waiting for Publik sign-in..." : "Sign in with Publik"}
              </span>
              <LogIn className="h-4 w-4" />
            </a>
          )}
          <Script src="https://publikhq.com/embed.js" strategy="afterInteractive" />

          {(status.state === "unreachable" ||
            status.state === "needs_setup" ||
            waiting) && (
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              aria-busy={retrying}
              className="openspy-flap flex w-full items-center justify-center gap-2 rounded-[2px] px-4 py-2 text-xs font-mono text-[#f2ede0] transition hover:border-[#f5b82e]/60 cursor-pointer disabled:opacity-50"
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
            className="openspy-flap flex w-full items-center justify-center gap-2 rounded-[2px] px-4 py-2 text-xs font-mono text-[#9a9486] transition hover:text-[#f2ede0] cursor-pointer"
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
              className="mt-1 w-full rounded-[2px] px-4 py-2 text-xs font-mono text-[#9a9486] transition hover:text-[#f2ede0] cursor-pointer"
            >
              Continue without an account
            </button>
          )}
        </div>

        {showOwnKeyForm && (
          <form
            onSubmit={handleSaveOwnKey}
            className="mt-4 space-y-3 rounded-[3px] border border-[#2c2f36] bg-[#0a0b0d] p-4"
          >
            <div>
              <label className="block text-[10px] font-mono uppercase tracking-wider text-[#9a9486] mb-1">
                API KEY (OVERRIDES SERVER ENV)
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="pk_live_... or provider key"
                className="w-full rounded-[2px] border border-[#2c2f36] bg-[#16181c] px-3 py-2 text-xs font-mono text-[#f2ede0] placeholder:text-[#5c5950] focus:border-[#f5b82e] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase tracking-wider text-[#9a9486] mb-1">
                BASE URL
              </label>
              <input
                type="url"
                value={baseURL}
                onChange={(e) => setBaseURL(e.target.value)}
                className="w-full rounded-[2px] border border-[#2c2f36] bg-[#16181c] px-3 py-2 text-xs font-mono text-[#f2ede0] focus:border-[#f5b82e] focus:outline-none"
              />
            </div>
            {formError && (
              <p className="text-xs text-[#e0563c]">{formError}</p>
            )}
            <button
              type="submit"
              disabled={savingKey}
              className="w-full rounded-[2px] bg-[#ece4d2] px-3 py-2 text-xs font-mono font-semibold uppercase tracking-wider text-[#141413] transition hover:bg-[#f6efe0] cursor-pointer disabled:opacity-50"
            >
              {savingKey ? "Connecting..." : "Save key & enable AI"}
            </button>
          </form>
        )}

        <p className="mt-5 text-[11px] text-[#9a9486] leading-relaxed">
          Built strictly as an anti-gatekeeping travel, landmark &amp; public
          spot finder. Faces are blurred locally in your browser before
          analysis; private residential interiors are refused.
        </p>
      </div>
    </div>
  );
}
