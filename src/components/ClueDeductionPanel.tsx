"use client";

import { useState } from "react";
import {
  Check,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Globe,
  MapPin,
  Navigation,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { CandidateLocation, LocateResult } from "@/types/openspy";
import {
  appleMapsUrl,
  formatCoordinates,
  formatDms,
  formatRadius,
  googleMapsUrl,
  streetViewUrl,
} from "@/lib/geo-utils";

interface ClueDeductionPanelProps {
  result: LocateResult;
  activeCandidateRank: number | null;
  onSelectCandidate: (candidate: CandidateLocation) => void;
  onExportCard: () => void;
  exportingCard: boolean;
  exportError?: string | null;
  onDismissExportError?: () => void;
  canRerunDeep?: boolean;
  onRerunDeep?: () => void;
}

export function ClueDeductionPanel({
  result,
  activeCandidateRank,
  onSelectCandidate,
  onExportCard,
  exportingCard,
  exportError,
  onDismissExportError,
  canRerunDeep,
  onRerunDeep,
}: ClueDeductionPanelProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle"
  );

  if (result.status === "refused_private") {
    return (
      <aside className="pointer-events-auto w-full md:w-[24.5rem] md:max-w-[calc(100vw-1.5rem)] md:openspy-glass md:rounded-2xl md:border md:border-rose-500/40 px-3.5 pb-4 pt-1 md:p-5 space-y-3">
        <div className="flex items-center gap-2 text-rose-300 font-mono text-xs">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>ANTI-DOXXING GUARDRAIL ACTIVE</span>
        </div>
        <h3 className="text-base font-semibold text-slate-100">
          Private Interior Refused
        </h3>
        <p className="text-xs text-slate-300 leading-relaxed">
          {result.refusal_reason ||
            "OpenSpy is strictly engineered to identify public places, landmarks, storefronts, cafés, and outdoor travel spots — never private residential interiors or personal documents."}
        </p>
      </aside>
    );
  }

  const activeCand =
    result.confidence_tier === "regional_candidates"
      ? result.candidates.find((c) => c.rank === activeCandidateRank) ??
        result.candidates[0]
      : null;

  const targetLat = activeCand ? activeCand.lat : result.lat;
  const targetLng = activeCand ? activeCand.lng : result.lng;
  const targetLabel = activeCand
    ? `${activeCand.name}, ${activeCand.country}`
    : [result.spot_name, result.city, result.country].filter(Boolean).join(", ");

  const tierMeta = (() => {
    if (result.confidence_tier === "verified_pin") {
      return {
        label:
          result.source === "exif"
            ? "VERIFIED PIN · EXIF GPS"
            : "VERIFIED PIN · <100M",
        badgeClass:
          "border-emerald-500/40 bg-emerald-500/12 text-emerald-300",
        Icon: MapPin,
      };
    }
    if (result.confidence_tier === "neighborhood_radius") {
      return {
        label: `NEIGHBORHOOD RADAR · ${formatRadius(result.radius_meters)}`,
        badgeClass: "border-cyan-500/40 bg-cyan-500/12 text-cyan-300",
        Icon: Radar,
      };
    }
    return {
      label: "REGIONAL CANDIDATES · TOP 3",
      badgeClass: "border-amber-500/40 bg-amber-500/12 text-amber-300",
      Icon: Globe,
    };
  })();

  const TierIcon = tierMeta.Icon;

  const handleCopyCoords = async () => {
    try {
      await navigator.clipboard.writeText(
        formatCoordinates(targetLat, targetLng)
      );
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 1800);
    } catch {
      setCopyState("failed");
      setTimeout(() => setCopyState("idle"), 2000);
    }
  };

  return (
    <aside className="pointer-events-auto flex flex-col gap-3 w-full md:w-[24.5rem] md:max-w-[calc(100vw-1.5rem)] md:max-h-[calc(100vh-5.5rem)] md:overflow-y-auto openspy-scroll md:openspy-scroll-fade md:openspy-glass md:rounded-2xl md:border md:border-slate-700/40 px-3.5 pt-1 pb-5 md:p-4">
      {/* Confidence Header */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-mono tracking-wide ${tierMeta.badgeClass}`}
        >
          <TierIcon className="h-3 w-3" />
          {tierMeta.label}
        </span>

        <div className="flex items-center gap-1.5">
          {result.osm_verified && (
            <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900/90 px-1.5 py-0.5 text-[11px] font-mono text-slate-300">
              <ShieldCheck className="h-3 w-3 text-emerald-400" />
              OSM
            </span>
          )}
          <span className="rounded border border-slate-800 bg-[#06080c] px-1.5 py-0.5 text-[11px] font-mono text-slate-400">
            {result.model_used}
          </span>
        </div>
      </div>

      {/* Location Title & Coordinates */}
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-slate-100 leading-snug">
          {activeCand ? activeCand.name : result.spot_name}
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          {activeCand
            ? [activeCand.city, activeCand.region, activeCand.country]
                .filter(Boolean)
                .join(" · ")
            : [result.city, result.region, result.country]
                .filter(Boolean)
                .join(" · ") || result.scene_summary}
        </p>
      </div>

      {/* Coordinates Telemetry Box */}
      <div className="rounded-xl border border-slate-800 bg-[#06090f] p-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-mono text-cyan-300 truncate">
            {formatCoordinates(targetLat, targetLng)}
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
            {formatDms(targetLat, targetLng)}
          </div>
        </div>
        <button
          type="button"
          onClick={handleCopyCoords}
          className="openspy-press inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-mono text-slate-200 transition hover:border-cyan-400/50 cursor-pointer"
        >
          {copyState === "copied" ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-300">COPIED</span>
            </>
          ) : copyState === "failed" ? (
            <span className="text-rose-300">FAILED</span>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>COPY</span>
            </>
          )}
        </button>
      </div>

      {/* Zero-Cost Ground Verification Links */}
      <div className="grid grid-cols-3 gap-1.5">
        <a
          href={streetViewUrl(targetLat, targetLng)}
          target="_blank"
          rel="noopener noreferrer"
          className="openspy-press flex items-center justify-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2 py-2 text-[11px] font-medium text-cyan-200 transition hover:bg-cyan-500/20"
        >
          <Navigation className="h-3 w-3 shrink-0" />
          <span className="truncate">Street View</span>
        </a>
        <a
          href={appleMapsUrl(targetLat, targetLng, targetLabel)}
          target="_blank"
          rel="noopener noreferrer"
          className="openspy-press flex items-center justify-center gap-1 rounded-lg border border-slate-700/70 bg-slate-900/75 px-2 py-2 text-[11px] font-medium text-slate-200 transition hover:border-slate-500"
        >
          <Compass className="h-3 w-3 shrink-0" />
          <span className="truncate">Apple Maps</span>
        </a>
        <a
          href={googleMapsUrl(targetLat, targetLng)}
          target="_blank"
          rel="noopener noreferrer"
          className="openspy-press flex items-center justify-center gap-1 rounded-lg border border-slate-700/70 bg-slate-900/75 px-2 py-2 text-[11px] font-medium text-slate-200 transition hover:border-slate-500"
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          <span className="truncate">Google Maps</span>
        </a>
      </div>

      {/* Export Spot Card (9:16) & Deep Recon Escalation */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={onExportCard}
          disabled={exportingCard}
          className="openspy-press flex w-full items-center justify-center gap-2 rounded-xl border border-slate-600/60 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-[#05070b] transition hover:bg-white cursor-pointer disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span>
            {exportingCard ? "Rendering 9:16 Card..." : "Export Spot Card (9:16)"}
          </span>
        </button>

        {exportError && (
          <div className="flex items-start justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-200">
            <span>{exportError}</span>
            {onDismissExportError && (
              <button
                type="button"
                onClick={onDismissExportError}
                aria-label="Dismiss export error"
                className="openspy-press flex h-7 w-7 shrink-0 items-center justify-center rounded text-rose-300 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {canRerunDeep && onRerunDeep && (
          <button
            type="button"
            onClick={onRerunDeep}
            className="openspy-press flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2 text-xs font-mono text-amber-200 transition hover:bg-amber-500/20 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Re-run in Deep Recon</span>
          </button>
        )}
      </div>

      {/* Regional Candidates Selector (Tier 3) */}
      {result.confidence_tier === "regional_candidates" &&
        result.candidates.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11px] font-mono text-amber-300 tracking-wider">
              TOP 3 REGIONAL CANDIDATES (CLICK TO FLY)
            </div>
            <div className="space-y-1.5">
              {result.candidates.map((cand) => {
                const selected =
                  (activeCandidateRank ?? result.candidates[0]?.rank) ===
                  cand.rank;
                return (
                  <button
                    key={cand.rank}
                    type="button"
                    onClick={() => onSelectCandidate(cand)}
                    className={`openspy-press w-full text-left rounded-xl border p-2.5 transition cursor-pointer ${
                      selected
                        ? "border-amber-400/60 bg-amber-500/12"
                        : "border-slate-800 bg-[#06090f]/80 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-100">
                        <span className="font-mono text-amber-300 mr-1.5">
                          #{cand.rank}
                        </span>
                        {cand.name}
                      </span>
                      <span className="font-mono text-xs font-semibold text-amber-300">
                        {cand.probability_percent}%
                      </span>
                    </div>
                    <div className="mt-1 h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-amber-400"
                        style={{ width: `${cand.probability_percent}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-400 leading-snug">
                      {cand.reasoning}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {/* Clue Deduction Card */}
      <div className="rounded-xl border border-slate-800 bg-[#06090f]/90 p-3 space-y-2.5">
        <div className="text-[11px] font-mono text-slate-400 tracking-wider">
          CLUE DEDUCTION BREAKDOWN
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          {result.deduction_summary}
        </p>

        {result.clues.length > 0 && (
          <div className="space-y-2 pt-1">
            {result.clues.map((clue, idx) => (
              <div
                key={`${clue.category}-${idx}`}
                className="rounded-lg border border-slate-800/90 bg-[#0b1018] p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-cyan-300 uppercase">
                    {clue.category}
                  </span>
                  <span
                    className={`text-[11px] font-mono uppercase px-1.5 py-0.5 rounded ${
                      clue.confidence === "high"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : clue.confidence === "medium"
                          ? "bg-cyan-500/15 text-cyan-300"
                          : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {clue.confidence}
                  </span>
                </div>
                <p className="text-xs text-slate-200 leading-snug">
                  {clue.observation}
                </p>
                <p className="text-[11px] text-slate-400 leading-snug">
                  → {clue.geographic_signal}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Web Grounding Citations */}
      {result.search_sources.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-[#06090f]/90 p-3 space-y-2">
          <div className="text-[11px] font-mono text-slate-400 tracking-wider">
            VERIFIED VIA PUBLIK SEARCH
          </div>
          <div className="space-y-1.5">
            {result.search_sources.slice(0, 4).map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="openspy-press block rounded-lg border border-slate-800/80 bg-[#0b1018] p-2 transition hover:border-cyan-500/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-cyan-200 truncate">
                    {src.title}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {src.site}
                  </span>
                </div>
                {src.snippet && (
                  <p className="mt-0.5 text-[11px] text-slate-400 line-clamp-2">
                    {src.snippet}
                  </p>
                )}
              </a>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
