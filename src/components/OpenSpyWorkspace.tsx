"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CandidateLocation,
  ExifMetadata,
  LocateResult,
  LocateStreamEvent,
  PrivacyReport,
  PublikGateStatus,
  ScanHistoryItem,
  ScanMode,
} from "@/types/openspy";
import { GlobeMap, type GlobeMapHandle } from "@/components/GlobeMap";
import { PublikGate } from "@/components/PublikGate";
import { TopTelemetryBar } from "@/components/TopTelemetryBar";
import { DropConsole } from "@/components/DropConsole";
import { ClueDeductionPanel } from "@/components/ClueDeductionPanel";
import { SpotCardTemplate } from "@/components/SpotCardExporter";
import { SettingsModal } from "@/components/SettingsModal";
import { HistoryDrawer } from "@/components/HistoryDrawer";
import {
  extractExifGps,
  processImageForRecon,
  warmupFaceDetector,
  type ProcessedImagePayload,
} from "@/lib/privacy-pipeline";
import { readSignage } from "@/lib/ocr";
import {
  clearScanHistory,
  deleteScanHistory,
  listScanHistory,
  saveScanHistory,
} from "@/lib/history-db";

const SKIP_ACCOUNT_KEY = "openspy.continueWithoutAccount";

interface OpenSpyWorkspaceProps {
  initialGateStatus: PublikGateStatus;
}

export function OpenSpyWorkspace({ initialGateStatus }: OpenSpyWorkspaceProps) {
  const [gateStatus, setGateStatus] =
    useState<PublikGateStatus>(initialGateStatus);
  const [mode, setMode] = useState<ScanMode>("quick");
  const [selectedModel, setSelectedModel] = useState<string | null>(
    initialGateStatus.wallet.customModel ?? null
  );

  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [thumbDataUrl, setThumbDataUrl] = useState<string | null>(null);
  const [processedBase64, setProcessedBase64] = useState<string | null>(null);
  const [privacyReport, setPrivacyReport] = useState<PrivacyReport | null>(
    null
  );
  const [exifMeta, setExifMeta] = useState<ExifMetadata | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [steps, setSteps] = useState<
    Array<Extract<LocateStreamEvent, { type: "step" }>>
  >([]);
  const [result, setResult] = useState<LocateResult | null>(null);
  const [activeCandidateRank, setActiveCandidateRank] = useState<number | null>(
    null
  );
  const [paymentRequired, setPaymentRequired] = useState<{
    message: string;
    top_up_url: string | null;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [gateOpen, setGateOpen] = useState(false);
  const [gateDismissed, setGateDismissed] = useState(false);
  const [gateReason, setGateReason] = useState<string | null>(null);
  const [accountSkipped, setAccountSkipped] = useState(false);
  const [gateMounted, setGateMounted] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const [historyItems, setHistoryItems] = useState<ScanHistoryItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportingCard, setExportingCard] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [mapSnapshot, setMapSnapshot] = useState<string | null>(null);
  const [sheetDetent, setSheetDetent] = useState<"peek" | "half" | "full">(
    "half"
  );
  const [sheetDragDy, setSheetDragDy] = useState(0);
  const [sheetDragging, setSheetDragging] = useState(false);

  const globeRef = useRef<GlobeMapHandle | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const sheetDragRef = useRef<{
    startY: number;
    lastY: number;
    lastT: number;
    vy: number;
    moved: boolean;
  } | null>(null);
  const initFetchedRef = useRef(false);
  const scanAbortRef = useRef<AbortController | null>(null);
  const ocrTextRef = useRef<string | null>(null);
  const scanTokenRef = useRef(0);

  // Persist initial provisioned cookie (guarded against StrictMode double-fire) & load IndexedDB history
  useEffect(() => {
    if (!initFetchedRef.current) {
      initFetchedRef.current = true;
      fetch("/api/publik/status", {
        cache: "no-store",
        credentials: "same-origin",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((next: PublikGateStatus | null) => {
          if (next) setGateStatus(next);
        })
        .catch(() => {});
    }

    listScanHistory().then(setHistoryItems).catch(() => {});

    try {
      setAccountSkipped(window.localStorage.getItem(SKIP_ACCOUNT_KEY) === "1");
    } catch {
      setAccountSkipped(false);
    }
    setGateMounted(true);

    const refreshSession = () => {
      if (document.visibilityState === "hidden") return;
      fetch("/api/publik/status", {
        cache: "no-store",
        credentials: "same-origin",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((next: PublikGateStatus | null) => {
          if (next) setGateStatus(next);
        })
        .catch(() => {});
    };
    window.addEventListener("pageshow", refreshSession);
    document.addEventListener("visibilitychange", refreshSession);
    return () => {
      window.removeEventListener("pageshow", refreshSession);
      document.removeEventListener("visibilitychange", refreshSession);
    };
  }, []);

  // Warm up local MediaPipe FaceDetector shortly after load without starving WebGL rAF
  useEffect(() => {
    const timer = setTimeout(() => {
      warmupFaceDetector();
    }, 250);
    return () => clearTimeout(timer);
  }, []);

  // Close the sign-in modal as soon as a session lands
  useEffect(() => {
    if (gateStatus.authenticated) setGateOpen(false);
  }, [gateStatus.authenticated]);

  // Active session telemetry heartbeat every 30 minutes while authenticated
  useEffect(() => {
    if (!gateStatus.authenticated) return;
    void fetch("/api/publik/telemetry", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ open: true }),
    }).catch(() => {});

    const timer = setInterval(() => {
      void fetch("/api/publik/telemetry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ open: false }),
      }).catch(() => {});
    }, 30 * 60 * 1000);

    return () => clearInterval(timer);
  }, [gateStatus.authenticated]);

  const persistResultToHistory = useCallback(
    async (res: LocateResult, thumbnail: string) => {
      if (res.status === "refused_private") return;
      const item: ScanHistoryItem = {
        id: res.id,
        createdAt: res.createdAt,
        thumbnailDataUrl: thumbnail,
        result: res,
      };
      await saveScanHistory(item);
      const updated = await listScanHistory();
      setHistoryItems(updated);
    },
    []
  );

  const abortActiveScan = useCallback(() => {
    scanTokenRef.current += 1;
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
  }, []);

  const requestSignIn = useCallback((reason?: string) => {
    setGateReason(reason ?? null);
    setGateOpen(true);
  }, []);

  const rememberSkipAccount = useCallback(() => {
    try {
      window.localStorage.setItem(SKIP_ACCOUNT_KEY, "1");
    } catch {
      // Storage can throw in private mode. The in-memory flag still covers this visit.
    }
    setAccountSkipped(true);
    setGateDismissed(true);
    setGateOpen(false);
  }, []);

  const aiAvailability = gateStatus.authenticated
    ? "ready"
    : gateStatus.state === "needs_setup"
      ? "unavailable"
      : gateStatus.state === "sign_in"
        ? "optional"
        : "pending";

  const applyResult = useCallback(
    (res: LocateResult, thumbnail: string) => {
      setResult(res);
      if (
        res.confidence_tier === "regional_candidates" &&
        res.candidates.length > 0
      ) {
        setActiveCandidateRank(res.candidates[0]!.rank);
      } else {
        setActiveCandidateRank(null);
      }
      globeRef.current?.flyToResult(res);
      void persistResultToHistory(res, thumbnail);
    },
    [persistResultToHistory]
  );

  const runAiLocate = useCallback(
    async (base64: string, thumbnail: string, overrideMode?: ScanMode) => {
      if (!gateStatus.authenticated) {
        if (gateStatus.state === "needs_setup") {
          setAiNotice(
            "AI visual recon is not available on this server. EXIF GPS and on-device sign reading are the only locators."
          );
          return;
        }
        requestSignIn(
          "AI visual recon needs a free Publik account or your own API key. EXIF and on-device sign reading stay free."
        );
        return;
      }

      abortActiveScan();
      const controller = new AbortController();
      scanAbortRef.current = controller;

      setIsScanning(true);
      setSheetDetent("half");
      setErrorMsg(null);
      setExportError(null);
      setPaymentRequired(null);
      setSteps([
        {
          type: "step",
          step: "Privacy Sanitizer",
          detail:
            "Payload verified (<350 KB JPEG). Dispatching to Publik Vision...",
        },
      ]);

      try {
        const res = await fetch("/api/locate", {
          method: "POST",
          signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType: "image/jpeg",
            mode: overrideMode ?? mode,
            modelOverride: selectedModel,
            ocrText: ocrTextRef.current,
          }),
        });

        if (res.status === 401) {
          requestSignIn(
            "AI visual recon needs a free Publik account or your own API key."
          );
          return;
        }

        if (res.status === 402) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: { message?: string; top_up_url?: string | null };
          };
          setPaymentRequired({
            message:
              body.error?.message || "Insufficient Publik API allowance.",
            top_up_url: body.error?.top_up_url ?? null,
          });
          setIsScanning(false);
          return;
        }

        if (!res.ok || !res.body) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          throw new Error(
            body.error?.message || `Geolocation request failed (${res.status}).`
          );
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          if (controller.signal.aborted) break;
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const evt = JSON.parse(trimmed) as LocateStreamEvent;

            if (evt.type === "step") {
              setSteps((prev) => [...prev, evt]);
            } else if (evt.type === "payment_required") {
              setPaymentRequired({
                message: evt.message,
                top_up_url: evt.top_up_url,
              });
            } else if (evt.type === "error") {
              setErrorMsg(evt.message);
            } else if (evt.type === "result") {
              applyResult(evt.result, thumbnail);
            }
          }
        }

        if (!controller.signal.aborted) {
          // Refresh wallet usage percentage after completion
          fetch("/api/publik/status", {
            cache: "no-store",
            credentials: "same-origin",
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((next: PublikGateStatus | null) => {
              if (next) setGateStatus(next);
            })
            .catch(() => {});
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to complete recon."
        );
      } finally {
        if (scanAbortRef.current === controller) {
          scanAbortRef.current = null;
          setIsScanning(false);
        }
      }
    },
    [
      abortActiveScan,
      applyResult,
      gateStatus.authenticated,
      gateStatus.state,
      mode,
      requestSignIn,
      selectedModel,
    ]
  );

  const analyzeProcessedImage = useCallback(
    async (processed: ProcessedImagePayload) => {
      const token = scanTokenRef.current;
      setIsScanning(true);
      setSteps((prev) => [
        ...prev,
        {
          type: "step",
          step: "On-device Sign Reading",
          detail:
            "Running OCR in your browser — the image stays on this device.",
        },
      ]);

      try {
        const reading = await readSignage(processed.dataUrl);
        if (scanTokenRef.current !== token) return;

        ocrTextRef.current = reading?.text ?? null;

        if (!reading?.text) {
          setSteps((prev) => [
            ...prev,
            {
              type: "step",
              step: "No readable signage",
              detail: "No usable sign text found on device.",
            },
          ]);
          if (!gateStatus.authenticated) {
            setAiNotice(
              gateStatus.state === "needs_setup"
                ? "No sign text was found, and AI visual recon is not available on this server."
                : "No sign text was found locally. Sign in with Publik to run AI visual recon."
            );
            return;
          }
          await runAiLocate(processed.base64, processed.thumbnailDataUrl);
          return;
        }

        const firstLine = reading.text
          .split(/\r?\n/)
          .find((line) => line.trim())
          ?.trim();
        setSteps((prev) => [
          ...prev,
          {
            type: "step",
            step: "OpenStreetMap Grounding",
            detail: `Matching on-device text${
              firstLine ? ` "${firstLine.slice(0, 48)}"` : ""
            } to real OSM places...`,
          },
        ]);

        const groundRes = await fetch("/api/ground", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: reading.text, mode }),
        });
        if (scanTokenRef.current !== token) return;

        const grounded = groundRes.ok
          ? ((await groundRes.json()) as { result: LocateResult | null }).result
          : null;

        if (grounded) {
          setSteps((prev) => [
            ...prev,
            {
              type: "step",
              step: "Deterministic OSM Lock",
              detail: `${grounded.spot_name} · zero AI cost. AI recon is optional.`,
            },
          ]);
          applyResult(grounded, processed.thumbnailDataUrl);
          return;
        }

        setSteps((prev) => [
          ...prev,
          {
            type: "step",
            step: "No confident local match",
            detail:
              "Sign text did not resolve to a specific OpenStreetMap place.",
          },
        ]);

        if (!gateStatus.authenticated) {
          setAiNotice(
            gateStatus.state === "needs_setup"
              ? "Local clues were not enough, and AI visual recon is not available on this server."
              : "Local clues were not enough for a pin. Sign in with Publik to run AI visual recon."
          );
          return;
        }
        await runAiLocate(processed.base64, processed.thumbnailDataUrl);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Local analysis failed."
        );
      } finally {
        setIsScanning(false);
      }
    },
    [applyResult, gateStatus.authenticated, gateStatus.state, mode, runAiLocate]
  );

  const handleImageSelected = useCallback(
    async (file: File, sourceKind: "image" | "clipboard") => {
      abortActiveScan();
      ocrTextRef.current = null;
      setIsScanning(false);
      setSheetDetent("half");
      setErrorMsg(null);
      setAiNotice(null);
      setPaymentRequired(null);
      setResult(null);
      setSteps([
        {
          type: "step",
          step: "Local Pipeline",
          detail: "Checking EXIF GPS & running local MediaPipe face privacy blur...",
        },
      ]);

      try {
        const [exif, processed] = await Promise.all([
          extractExifGps(file),
          processImageForRecon(file, sourceKind),
        ]);

        setPreviewDataUrl(processed.dataUrl);
        setThumbDataUrl(processed.thumbnailDataUrl);
        setProcessedBase64(processed.base64);
        setPrivacyReport(processed.privacy);
        setExifMeta(exif);

        if (exif.hasGps && exif.lat !== undefined && exif.lng !== undefined) {
          // Zero-cost instant globe flight from EXIF GPS!
          setSteps([
            {
              type: "step",
              step: "EXIF GPS Lock",
              detail: `Found embedded GPS (${exif.lat.toFixed(5)}, ${exif.lng.toFixed(5)}). Flying to target at zero API cost.`,
            },
          ]);

          const rev = await fetch(
            `/api/reverse-geocode?lat=${exif.lat}&lng=${exif.lng}`
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);

          const exifResult: LocateResult = {
            id: crypto.randomUUID(),
            createdAt: Date.now(),
            source: "exif",
            mode,
            status: "located",
            confidence_tier: "verified_pin",
            spot_name: rev?.spot_name || "EXIF GPS Coordinate",
            city: rev?.city || "",
            region: rev?.region || "",
            country: rev?.country || "",
            lat: exif.lat,
            lng: exif.lng,
            radius_meters: 25,
            scene_summary:
              "Location verified instantaneously via client-side EXIF GPS metadata.",
            deduction_summary: `Exact coordinates extracted directly from image EXIF metadata in your browser at zero AI cost.${
              exif.cameraMake || exif.cameraModel
                ? ` Captured with ${[exif.cameraMake, exif.cameraModel]
                    .filter(Boolean)
                    .join(" ")}.`
                : ""
            }`,
            clues: [
              {
                category: "EXIF Telemetry",
                observation: `Embedded GPS ${exif.lat.toFixed(5)}, ${exif.lng.toFixed(5)}`,
                geographic_signal: "Exact camera sensor geolocation lock",
                confidence: "high",
              },
            ],
            candidates: [],
            search_sources: [],
            osm_verified: Boolean(rev?.spot_name),
            model_used: "client-exif",
            exif,
          };

          applyResult(exifResult, processed.thumbnailDataUrl);
          return;
        }

        await analyzeProcessedImage(processed);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not process this image locally."
        );
      }
    },
    [abortActiveScan, analyzeProcessedImage, applyResult, mode]
  );

  const handleVideoFrameCaptured = useCallback(
    async (video: HTMLVideoElement) => {
      abortActiveScan();
      ocrTextRef.current = null;
      setIsScanning(false);
      setSheetDetent("half");
      setErrorMsg(null);
      setAiNotice(null);
      setPaymentRequired(null);
      setResult(null);
      setExifMeta({ hasGps: false });

      try {
        const processed = await processImageForRecon(video, "video_frame");
        setPreviewDataUrl(processed.dataUrl);
        setThumbDataUrl(processed.thumbnailDataUrl);
        setProcessedBase64(processed.base64);
        setPrivacyReport(processed.privacy);
        await analyzeProcessedImage(processed);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not capture and sanitize video frame."
        );
      }
    },
    [abortActiveScan, analyzeProcessedImage]
  );

  const handleRunAiVisual = useCallback(async () => {
    if (!processedBase64 || !thumbDataUrl) return;
    await runAiLocate(processedBase64, thumbDataUrl);
  }, [processedBase64, runAiLocate, thumbDataUrl]);

  const handleSelectCandidate = useCallback((cand: CandidateLocation) => {
    setActiveCandidateRank(cand.rank);
    globeRef.current?.flyToCandidate(cand);
  }, []);

  const handleSelectHistory = useCallback(
    (item: ScanHistoryItem) => {
      abortActiveScan();
      setIsScanning(false);
      setSheetDetent("half");
      ocrTextRef.current = null;
      setPreviewDataUrl(item.thumbnailDataUrl);
      setThumbDataUrl(item.thumbnailDataUrl);
      setProcessedBase64(null);
      setPrivacyReport(null);
      setExifMeta(item.result.exif ?? null);
      setSteps([]);
      setErrorMsg(null);
      setPaymentRequired(null);
      setResult(item.result);
      if (
        item.result.confidence_tier === "regional_candidates" &&
        item.result.candidates.length > 0
      ) {
        setActiveCandidateRank(item.result.candidates[0]!.rank);
      } else {
        setActiveCandidateRank(null);
      }
      globeRef.current?.flyToResult(item.result);
    },
    [abortActiveScan]
  );

  const handleExportSpotCard = useCallback(async () => {
    if (!result) return;
    setExportingCard(true);
    setExportError(null);
    try {
      const snap = globeRef.current?.captureSnapshot() ?? null;
      setMapSnapshot(snap);

      // Allow React one animation frame to render the updated map snapshot into SpotCardTemplate
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => setTimeout(r, 80));

      if (!cardRef.current) return;
      const html2canvas = (await import("html2canvas-pro")).default;
      const canvas = await html2canvas(cardRef.current, {
        backgroundColor: "#06080c",
        scale: 2,
        useCORS: true,
      });

      const link = document.createElement("a");
      const slug = (result.spot_name || "openspy-spot")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");
      link.download = `openspy-${slug || "spot"}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch {
      setExportError("Could not export 9:16 Spot Card image.");
    } finally {
      setExportingCard(false);
    }
  }, [result]);

  const handleClearMedia = () => {
    abortActiveScan();
    ocrTextRef.current = null;
    setIsScanning(false);
    setSheetDetent("half");
    setPreviewDataUrl(null);
    setThumbDataUrl(null);
    setProcessedBase64(null);
    setPrivacyReport(null);
    setExifMeta(null);
    setSteps([]);
    setResult(null);
    setActiveCandidateRank(null);
    setPaymentRequired(null);
    setErrorMsg(null);
    setAiNotice(null);
    setExportError(null);
    globeRef.current?.resetOrbitalView();
  };

  const handleOpenSettings = useCallback(() => {
    if (!gateStatus.authenticated) {
      requestSignIn(
        "Sign in to manage Publik usage or add your own API key. Local EXIF and sign reading need no account."
      );
      return;
    }
    setSettingsOpen(true);
  }, [gateStatus.authenticated, requestSignIn]);

  const localMatchSource =
    result?.source === "exif" || result?.source === "deterministic"
      ? result.source
      : null;

  if (!gateMounted) {
    return (
      <main className="relative h-screen w-screen overflow-hidden bg-[#04060a]" />
    );
  }

  if (!gateStatus.authenticated && !accountSkipped && !gateDismissed) {
    return (
      <main className="relative h-screen w-screen overflow-hidden bg-[#04060a]">
        <PublikGate
          status={gateStatus}
          onStatusChange={setGateStatus}
          onDismiss={() => setGateDismissed(true)}
          onContinueWithoutAccount={rememberSkipAccount}
          reason={gateReason}
        />
      </main>
    );
  }

  const hasSheetContent = Boolean(result || isScanning || previewDataUrl);
  const mobileSheetHeight = !hasSheetContent
    ? "auto"
    : sheetDetent === "peek"
      ? "7.5rem"
      : sheetDetent === "full"
        ? "84dvh"
        : "52dvh";

  const handleSheetPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    sheetDragRef.current = {
      startY: e.clientY,
      lastY: e.clientY,
      lastT: now,
      vy: 0,
      moved: false,
    };
    setSheetDragging(true);
  };

  const handleSheetPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = sheetDragRef.current;
    if (!state) return;
    const now = performance.now();
    const dt = Math.max(1, now - state.lastT);
    state.vy = ((e.clientY - state.lastY) / dt) * 1000;
    state.lastY = e.clientY;
    state.lastT = now;

    const dy = e.clientY - state.startY;
    if (Math.abs(dy) > 6) state.moved = true;
    // Rubber-band when pulling past full/peek bounds
    setSheetDragDy(dy < -160 ? -160 + (dy + 160) * 0.25 : dy > 160 ? 160 + (dy - 160) * 0.25 : dy);
  };

  const handleSheetPointerUp = () => {
    const state = sheetDragRef.current;
    if (!state) return;
    sheetDragRef.current = null;
    setSheetDragging(false);

    if (!state.moved) {
      setSheetDetent((prev) =>
        prev === "peek" ? "half" : prev === "half" ? "full" : "half"
      );
      setSheetDragDy(0);
      return;
    }

    // Apple momentum projection: (v / 1000) * d / (1 - d) with d = 0.99
    const projectedDy = sheetDragDy + (state.vy / 1000) * (0.99 / 0.01);
    if (projectedDy < -90) {
      setSheetDetent((prev) => (prev === "peek" ? "half" : "full"));
    } else if (projectedDy > 90) {
      setSheetDetent((prev) => (prev === "full" ? "half" : "peek"));
    }
    setSheetDragDy(0);
  };

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#04060a]">
      {/* Full-bleed 3D Satellite Globe */}
      <GlobeMap
        ref={globeRef}
        result={result}
        activeCandidateRank={activeCandidateRank}
        onSelectCandidate={handleSelectCandidate}
        isScanning={isScanning}
      />

      {/* Top Tactical HUD */}
      <TopTelemetryBar
        mode={mode}
        onModeChange={setMode}
        wallet={gateStatus.wallet}
        authenticated={gateStatus.authenticated}
        historyCount={historyItems.length}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenSettings={handleOpenSettings}
        onResetGlobe={() => globeRef.current?.resetOrbitalView()}
      />

      {/* Floating Panels Layer (Desktop side-by-side; Mobile bottom sheet) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 md:top-[4.625rem] md:bottom-4 z-20 flex flex-col md:flex-row items-stretch md:items-start justify-end md:justify-between gap-0 md:gap-3 md:px-5">
        <div
          style={
            hasSheetContent
              ? {
                  height:
                    sheetDragDy !== 0
                      ? `calc(${mobileSheetHeight} - ${sheetDragDy}px)`
                      : mobileSheetHeight,
                  transition: sheetDragging
                    ? "none"
                    : "height 260ms cubic-bezier(0.22, 1, 0.36, 1)",
                }
              : undefined
          }
          className="pointer-events-auto flex flex-col w-full max-h-[86dvh] openspy-glass rounded-t-2xl border-t border-x border-slate-700/45 overflow-hidden md:contents"
        >
          {/* Mobile Sheet Drag Handle */}
          <button
            type="button"
            onPointerDown={handleSheetPointerDown}
            onPointerMove={handleSheetPointerMove}
            onPointerUp={handleSheetPointerUp}
            onPointerCancel={handleSheetPointerUp}
            aria-label="Resize panel"
            className="flex md:hidden w-full shrink-0 items-center justify-center py-2.5 touch-none cursor-grab active:cursor-grabbing"
          >
            <span className="h-1 w-9 rounded-full bg-slate-500/60" />
          </button>

          <div className="flex-1 overflow-y-auto overscroll-contain openspy-scroll md:contents">
            <DropConsole
              mode={mode}
              onModeChange={setMode}
              previewDataUrl={previewDataUrl}
              privacyReport={privacyReport}
              exifMeta={exifMeta}
              isScanning={isScanning}
              steps={steps}
              paymentRequired={paymentRequired}
              errorMsg={errorMsg}
              onImageSelected={handleImageSelected}
              onVideoFrameCaptured={handleVideoFrameCaptured}
              onRunAiVisual={handleRunAiVisual}
              canRunAi={Boolean(processedBase64 && thumbDataUrl)}
              localMatchSource={localMatchSource}
              authenticated={gateStatus.authenticated}
              aiAvailability={aiAvailability}
              aiNotice={aiNotice}
              onRequestSignIn={() =>
                requestSignIn(
                  "Sign in with Publik to run AI visual recon. EXIF and on-device sign reading stay free."
                )
              }
              onDismissAiNotice={() => setAiNotice(null)}
              onClearMedia={handleClearMedia}
              onCancelScan={() => {
                abortActiveScan();
                setIsScanning(false);
              }}
              onDismissError={() => setErrorMsg(null)}
              onOpenSettings={handleOpenSettings}
              compactMobile={Boolean(result && !isScanning)}
            />

            {result && (
              <ClueDeductionPanel
                result={result}
                activeCandidateRank={activeCandidateRank}
                onSelectCandidate={handleSelectCandidate}
                onExportCard={handleExportSpotCard}
                exportingCard={exportingCard}
                exportError={exportError}
                onDismissExportError={() => setExportError(null)}
                canRerunDeep={Boolean(
                  processedBase64 &&
                    thumbDataUrl &&
                    mode === "quick" &&
                    !isScanning &&
                    result.status === "located"
                )}
                onRerunDeep={() => {
                  if (!processedBase64 || !thumbDataUrl) return;
                  setMode("deep");
                  void runAiLocate(processedBase64, thumbDataUrl, "deep");
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Offscreen 9:16 Spot Card Template for PNG Export */}
      <SpotCardTemplate
        cardRef={cardRef}
        result={result}
        activeCandidateRank={activeCandidateRank}
        photoDataUrl={previewDataUrl}
        mapSnapshotDataUrl={mapSnapshot}
      />

      {/* History Drawer (IndexedDB) */}
      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        items={historyItems}
        onSelect={handleSelectHistory}
        onDelete={async (id) => {
          await deleteScanHistory(id);
          setHistoryItems(await listScanHistory());
        }}
        onClearAll={async () => {
          await clearScanHistory();
          setHistoryItems([]);
        }}
      />

      {/* Settings & Wallet Usage Modal */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        wallet={gateStatus.wallet}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
        onStatusUpdate={setGateStatus}
      />

      {/* On-demand Publik sign-in / own-key modal */}
      {gateOpen && (
        <PublikGate
          status={gateStatus}
          onStatusChange={setGateStatus}
          onDismiss={() => setGateOpen(false)}
          onContinueWithoutAccount={rememberSkipAccount}
          reason={gateReason}
        />
      )}
    </main>
  );
}
