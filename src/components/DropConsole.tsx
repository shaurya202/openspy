"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  EyeOff,
  Film,
  KeyRound,
  Loader2,
  Pause,
  Play,
  ScanSearch,
  SkipBack,
  SkipForward,
  Upload,
  X,
} from "lucide-react";
import type {
  ExifMetadata,
  LocateStreamEvent,
  PrivacyReport,
  ScanMode,
} from "@/types/openspy";

interface DropConsoleProps {
  mode: ScanMode;
  onModeChange: (m: ScanMode) => void;
  previewDataUrl: string | null;
  privacyReport: PrivacyReport | null;
  exifMeta: ExifMetadata | null;
  isScanning: boolean;
  steps: Array<Extract<LocateStreamEvent, { type: "step" }>>;
  paymentRequired: { message: string; top_up_url: string | null } | null;
  errorMsg: string | null;
  onImageSelected: (
    file: File,
    sourceKind: "image" | "clipboard"
  ) => Promise<void>;
  onVideoFrameCaptured: (video: HTMLVideoElement) => Promise<void>;
  onRunAiVisual: () => Promise<void>;
  canRunAi: boolean;
  localMatchSource: "exif" | "deterministic" | null;
  authenticated: boolean;
  aiAvailability: "ready" | "optional" | "unavailable" | "pending";
  aiNotice: string | null;
  onRequestSignIn: () => void;
  onDismissAiNotice: () => void;
  onClearMedia: () => void;
  onCancelScan: () => void;
  onDismissError: () => void;
  onOpenSettings: () => void;
  compactMobile?: boolean;
}

export function DropConsole({
  mode,
  onModeChange,
  previewDataUrl,
  privacyReport,
  exifMeta,
  isScanning,
  steps,
  paymentRequired,
  errorMsg,
  onImageSelected,
  onVideoFrameCaptured,
  onRunAiVisual,
  canRunAi,
  localMatchSource,
  authenticated,
  aiAvailability,
  aiNotice,
  onRequestSignIn,
  onDismissAiNotice,
  onClearMedia,
  onCancelScan,
  onDismissError,
  onOpenSettings,
  compactMobile = false,
}: DropConsoleProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoTime, setVideoTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Global Cmd/Ctrl+V paste listener
  useEffect(() => {
    const handlePaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            setVideoUrl(null);
            await onImageSelected(blob, "clipboard");
            return;
          }
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [onImageSelected]);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const handleFile = async (file: File) => {
    setDropError(null);
    if (file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(file.name)) {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      const url = URL.createObjectURL(file);
      setVideoUrl(url);
      setVideoTime(0);
      setIsPlaying(false);
      return;
    }
    if (file.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|avif)$/i.test(file.name)) {
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
        setVideoUrl(null);
      }
      await onImageSelected(file, "image");
      return;
    }
    setDropError(
      `Unsupported file "${file.name}". Drop a JPEG, PNG, WebP, HEIC, or MP4/MOV/WebM clip.`
    );
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await handleFile(file);
  };

  const stepFrame = (deltaSeconds: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    setIsPlaying(false);
    const next = Math.max(0, Math.min(v.duration || 0, v.currentTime + deltaSeconds));
    v.currentTime = next;
    setVideoTime(next);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  const lockVideoFrame = async () => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    setIsPlaying(false);
    await onVideoFrameCaptured(v);
  };

  return (
    <aside className="pointer-events-auto flex flex-col gap-3 w-full md:w-[22.25rem] md:max-w-[calc(100vw-1.5rem)] md:max-h-[calc(100vh-5.5rem)] md:overflow-y-auto openspy-scroll md:openspy-scroll-fade md:openspy-glass md:rounded-2xl md:border md:border-slate-700/40 px-3.5 pt-1 pb-3 md:p-4">
      {/* Compact mobile summary strip when a result is already displayed */}
      {compactMobile && previewDataUrl && (
        <div className="flex md:hidden items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewDataUrl}
              alt="Active recon frame"
              className="h-10 w-10 shrink-0 rounded-lg object-cover border border-slate-700/60"
            />
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-100 truncate">
                Active Recon Frame
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {privacyReport?.facesBlurred
                  ? `${privacyReport.facesDetected} face(s) blurred`
                  : "Sanitized locally"}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="openspy-press rounded-lg border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-[11px] font-mono text-slate-200 hover:border-cyan-400/60 cursor-pointer"
            >
              NEW
            </button>
            <button
              type="button"
              onClick={() => {
                setVideoUrl(null);
                onClearMedia();
              }}
              aria-label="Clear media"
              className="openspy-press flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900/80 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {aiAvailability === "unavailable" && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs leading-relaxed text-amber-100"
        >
          AI visual recon is not available on this server. A photo can still
          be located from EXIF GPS or on-device sign reading. Sign in with
          Publik will appear here after the server is given its Publik app
          token.
        </div>
      )}

      {aiAvailability === "optional" && (
        <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-2.5 text-xs leading-relaxed text-cyan-50">
          <p>
            EXIF GPS and on-device sign reading work with no account. Sign in
            with Publik before you upload if you want AI visual recon.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="openspy-press mt-2 inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-[11px] font-semibold text-[#05070b] hover:bg-cyan-300 cursor-pointer"
          >
            Sign in with Publik
          </button>
        </div>
      )}

      {aiAvailability === "pending" && !authenticated && (
        <div
          role="status"
          className="rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-2.5 text-xs leading-relaxed text-slate-300"
        >
          Checking whether Sign in with Publik is available. EXIF GPS and
          on-device sign reading work either way.
        </div>
      )}

      {aiNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-2 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-2.5 text-xs leading-relaxed text-cyan-50"
        >
          <div className="space-y-2">
            <p>{aiNotice}</p>
            {aiAvailability === "optional" && (
              <button
                type="button"
                onClick={onRequestSignIn}
                className="openspy-press inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-[11px] font-semibold text-[#05070b] hover:bg-cyan-300 cursor-pointer"
              >
                Sign in with Publik
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onDismissAiNotice}
            aria-label="Dismiss AI notice"
            className="openspy-press flex h-7 w-7 shrink-0 items-center justify-center rounded text-cyan-200 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className={compactMobile ? "hidden md:flex md:flex-col md:gap-3" : "flex flex-col gap-3"}>
      {/* Mobile Quick/Deep switcher */}
      <div className="flex sm:hidden items-center rounded-lg border border-slate-800 bg-[#06080c] p-1">
        <button
          type="button"
          onClick={() => onModeChange("quick")}
          className={`openspy-press flex-1 rounded py-1.5 text-[11px] font-mono cursor-pointer ${
            mode === "quick"
              ? "bg-cyan-400/15 text-cyan-300"
              : "text-slate-400"
          }`}
        >
          QUICK RECON
        </button>
        <button
          type="button"
          onClick={() => onModeChange("deep")}
          className={`openspy-press flex-1 rounded py-1.5 text-[11px] font-mono cursor-pointer ${
            mode === "deep"
              ? "bg-amber-400/15 text-amber-300"
              : "text-slate-400"
          }`}
        >
          DEEP RECON
        </button>
      </div>

      {/* Dropzone when no active video or preview */}
      {!previewDataUrl && !videoUrl && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`openspy-press group relative flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 md:py-7 text-center transition cursor-pointer ${
            dragActive
              ? "border-cyan-400 bg-cyan-500/10"
              : "border-slate-700/70 hover:border-cyan-400/50 hover:bg-cyan-500/[0.04]"
          }`}
        >
          <div className="mb-2.5 md:mb-3 flex h-10 w-10 md:h-11 md:w-11 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300 transition group-hover:scale-105">
            <Upload className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-slate-100">
            Drop screenshot, photo, or clip
          </p>
          <p className="mt-1 text-xs text-slate-400 leading-relaxed">
            Pinpoint any café, beach, street, or travel spot. EXIF &amp;
            on-device sign reading need no account.
          </p>
          <div className="mt-4 hidden sm:flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-mono text-slate-400">
            <span className="inline-flex items-center gap-1 rounded border border-slate-700/70 bg-slate-900/80 px-2 py-0.5">
              <ClipboardPaste className="h-3 w-3 text-cyan-300" />
              ⌘V / Ctrl+V
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-slate-700/70 bg-slate-900/80 px-2 py-0.5">
              <Film className="h-3 w-3 text-amber-300" />
              .MP4 / .MOV
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-slate-700/70 bg-slate-900/80 px-2 py-0.5">
              <EyeOff className="h-3 w-3 text-emerald-300" />
              AUTO FACE BLUR
            </span>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/mp4,video/quicktime,video/webm"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) await handleFile(f);
          e.target.value = "";
        }}
      />

      {/* Video Frame Scrubber */}
      {videoUrl && (
        <div className="space-y-2.5 rounded-xl border border-slate-700/50 bg-[#06090f] p-3">
          <div className="flex items-center justify-between text-[11px] font-mono text-amber-300">
            <span className="flex items-center gap-1.5">
              <Film className="h-3.5 w-3.5" />
              VIDEO FRAME SCRUBBER
            </span>
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(videoUrl);
                setVideoUrl(null);
              }}
              className="text-slate-400 hover:text-white cursor-pointer"
              title="Close video"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <video
            ref={videoRef}
            src={videoUrl}
            playsInline
            muted
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setVideoDuration(v.duration || 0);
            }}
            onTimeUpdate={(e) => {
              setVideoTime(e.currentTarget.currentTime);
            }}
            className="w-full max-h-52 rounded-lg bg-black object-contain"
          />
          <input
            type="range"
            min={0}
            max={Math.max(0.1, videoDuration)}
            step={0.04}
            value={videoTime}
            onChange={(e) => {
              const t = Number(e.target.value);
              setVideoTime(t);
              if (videoRef.current) videoRef.current.currentTime = t;
            }}
            className="w-full accent-cyan-400 cursor-pointer"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => stepFrame(-0.1)}
                className="rounded border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                title="Back 0.1s"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className="rounded border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                title={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => stepFrame(0.1)}
                className="rounded border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                title="Forward 0.1s"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
              <span className="ml-1 text-[10px] font-mono text-slate-400">
                {videoTime.toFixed(2)}s
              </span>
            </div>
            <button
              type="button"
              onClick={lockVideoFrame}
              disabled={isScanning}
              className="flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-[#05070b] transition hover:bg-cyan-300 cursor-pointer disabled:opacity-50"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Scan Frame</span>
            </button>
          </div>
        </div>
      )}

      {/* Processed Image Preview & Privacy Telemetry */}
      {previewDataUrl && (
        <div className="space-y-2.5">
          <div className="relative overflow-hidden rounded-xl border border-slate-700/50 bg-[#05070b]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewDataUrl}
              alt="Scrubbed recon frame"
              className="w-full max-h-48 object-cover"
            />
            <div className="absolute right-2 top-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="openspy-press rounded-md bg-[#090d14]/88 border border-slate-600/50 px-2.5 py-1.5 text-[11px] font-mono text-slate-200 hover:border-cyan-400/60 cursor-pointer"
              >
                NEW
              </button>
              <button
                type="button"
                onClick={() => {
                  setVideoUrl(null);
                  onClearMedia();
                }}
                aria-label="Clear media"
                className="openspy-press flex h-7 w-7 items-center justify-center rounded-md bg-[#090d14]/88 border border-slate-600/50 text-slate-300 hover:text-white cursor-pointer"
                title="Clear"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {isScanning && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#05070b]/60 backdrop-blur-[2px]">
                <div className="flex items-center gap-2 rounded-lg border border-cyan-400/40 bg-[#090d14]/95 px-3 py-1.5 text-xs font-mono text-cyan-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>RECON IN PROGRESS</span>
                </div>
                <button
                  type="button"
                  onClick={onCancelScan}
                  className="openspy-press rounded-md border border-slate-600/60 bg-[#090d14]/90 px-3 py-1.5 text-[11px] font-mono text-slate-200 hover:border-rose-400/60 hover:text-rose-200 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          {/* Local Privacy Pipeline Badges */}
          {privacyReport && (
            <div className="flex flex-wrap gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-mono ${
                  privacyReport.facesBlurred
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-slate-700/70 bg-slate-900/70 text-slate-300"
                }`}
              >
                <EyeOff className="h-3 w-3" />
                {privacyReport.facesBlurred
                  ? `Faces auto-blurred locally (${privacyReport.facesDetected})`
                  : privacyReport.faceDetectorAvailable
                    ? "Local privacy check · 0 faces"
                    : "Local privacy sanitizer ready"}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-700/70 bg-slate-900/70 px-2 py-0.5 text-[11px] font-mono text-slate-300">
                {Math.round(privacyReport.payloadBytes / 1024)} KB JPEG
              </span>
            </div>
          )}

          {/* Zero-cost local match: EXIF GPS or on-device sign reading */}
          {localMatchSource && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-emerald-300">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {localMatchSource === "exif"
                    ? "EXIF GPS DETECTED · ZERO API COST"
                    : "SIGN MATCH · ZERO API COST"}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                {localMatchSource === "exif"
                  ? `Exact coordinates extracted directly from photo metadata in your browser.${
                      exifMeta?.cameraModel ? ` (${exifMeta.cameraModel})` : ""
                    }`
                  : "On-device sign reading matched this photo to a real OpenStreetMap place. The image never left your browser for this result."}
              </p>
              {canRunAi && (
                <button
                  type="button"
                  onClick={onRunAiVisual}
                  disabled={isScanning || aiAvailability === "unavailable"}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-400/40 bg-[#090d14]/80 px-3 py-1.5 text-[11px] font-mono text-emerald-200 transition hover:bg-emerald-500/15 cursor-pointer disabled:opacity-50"
                >
                  <ScanSearch className="h-3.5 w-3.5" />
                  <span>
                    {authenticated
                      ? "Run AI visual recon for more clues"
                      : aiAvailability === "unavailable"
                        ? "AI visual recon is not available"
                        : "Sign in for AI visual recon"}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Live Streaming Recon Telemetry */}
      {steps.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-[#06090f]/90 p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono text-cyan-300 tracking-wider">
            <span>LIVE RECON TELEMETRY</span>
            {isScanning && <Loader2 className="h-3 w-3 animate-spin" />}
          </div>
          <div className="space-y-1.5 max-h-44 overflow-y-auto openspy-scroll pr-1">
            {steps.map((s, idx) => (
              <div
                key={`${s.step}-${idx}`}
                className="rounded-lg border border-slate-800/80 bg-[#0b1018]/90 px-2.5 py-1.5"
              >
                <div className="text-[11px] font-mono text-cyan-300">
                  {s.step}
                </div>
                {s.detail && (
                  <div className="text-xs text-slate-300 leading-snug mt-0.5">
                    {s.detail}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* HTTP 402 Compliance Banner: ONLY error.message + error.top_up_url */}
      {paymentRequired && (
        <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 p-3.5 space-y-2.5">
          <div className="flex items-start gap-2 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
            <p className="leading-relaxed">{paymentRequired.message}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {paymentRequired.top_up_url && (
              <a
                href={paymentRequired.top_up_url}
                target="_blank"
                rel="noopener noreferrer"
                className="openspy-press inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-[#05070b] transition hover:bg-amber-300"
              >
                <span>Get a plan / Top up</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              className="openspy-press inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090d14] px-3 py-1.5 text-xs text-slate-200 hover:border-slate-500 cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Use my own key</span>
            </button>
          </div>
        </div>
      )}

      {/* Generic Error / Drop Validation Banner */}
      {(errorMsg || dropError) && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 leading-relaxed">
          <span>{errorMsg || dropError}</span>
          <button
            type="button"
            onClick={() => {
              setDropError(null);
              if (errorMsg) onDismissError();
            }}
            aria-label="Dismiss error"
            className="openspy-press flex h-7 w-7 shrink-0 items-center justify-center rounded text-rose-300 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      </div>
    </aside>
  );
}
