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
      <aside className="pointer-events-auto w-full md:w-[24.5rem] md:max-w-[calc(100vw-1.5rem)] md:self-end md:openspy-glass md:rounded-[4px] md:border md:border-[#e0563c]/60 px-3.5 pb-4 pt-1 md:p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-[#e0563c] font-mono text-[11px] uppercase tracking-wider">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>BOARD LOCKED · PRIVATE INTERIOR</span>
        </div>
        <h3 className="text-[13px] font-mono uppercase tracking-wider text-[#f2ede0]">
          Private Interior Refused
        </h3>
        <p className="text-xs text-[#d6d0c2] leading-relaxed">
          {result.refusal_reason ||
            "OpenSpy only identifies public places, landmarks, storefronts, cafés, and outdoor travel spots, never private residential interiors or personal documents."}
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
          "border-[#63c77a]/55 bg-[#63c77a]/10 text-[#63c77a]",
        Icon: MapPin,
      };
    }
    if (result.confidence_tier === "neighborhood_radius") {
      return {
        label: `NEIGHBORHOOD · ${formatRadius(result.radius_meters)}`,
        badgeClass: "border-[#f2ede0]/45 bg-[#f2ede0]/10 text-[#f2ede0]",
        Icon: Radar,
      };
    }
    return {
      label: "CANDIDATES · TOP 3",
      badgeClass: "border-[#f5b82e]/55 bg-[#f5b82e]/12 text-[#f5b82e]",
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
    <aside className="pointer-events-auto flex flex-col gap-3 w-full md:w-[24.5rem] md:max-w-[calc(100vw-1.5rem)] md:max-h-[calc(100vh-5.5rem)] md:self-end md:overflow-y-auto openspy-scroll md:openspy-scroll-fade md:openspy-glass md:rounded-[4px] md:border md:border-[#2c2f36] px-3.5 pt-1 pb-5 md:p-4">
      <div className="hidden md:block -mx-4 -mt-4 mb-0.5 h-1.5 openspy-diagonal-rail border-b border-[#2c2f36]" />
      {/* Confidence Header */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-1 text-[10px] font-mono uppercase tracking-wider ${tierMeta.badgeClass}`}
        >
          <TierIcon className="h-3 w-3" />
          {tierMeta.label}
        </span>

        <div className="flex items-center gap-1.5">
          {result.osm_verified && (
            <span className="openspy-flap inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 text-[10px] font-mono text-[#63c77a]">
              <ShieldCheck className="h-3 w-3" />
              OSM
            </span>
          )}
          <span className="openspy-flap rounded-[2px] px-1.5 py-0.5 text-[10px] font-mono text-[#9a9486]">
            {result.model_used}
          </span>
        </div>
      </div>

      {/* Location Destination Flap */}
      <div className="openspy-flap rounded-[2px] px-3 py-2.5">
        <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#9a9486]">
          DESTINATION
        </div>
        <h2 className="mt-0.5 text-[13px] font-mono font-semibold uppercase tracking-wider text-[#f2ede0] leading-snug">
          {activeCand ? activeCand.name : result.spot_name}
        </h2>
        <p className="text-[11px] text-[#9a9486] mt-0.5">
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
      <div className="rounded-[3px] border border-[#2c2f36] bg-[#0a0b0d] px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-mono text-[#f5b82e] truncate">
            {formatCoordinates(targetLat, targetLng)}
          </div>
          <div className="text-[10px] font-mono text-[#9a9486] mt-0.5">
            {formatDms(targetLat, targetLng)}
          </div>
        </div>
        <button
          type="button"
          onClick={handleCopyCoords}
          className="openspy-press openspy-flap inline-flex shrink-0 items-center gap-1 rounded-[2px] px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wider text-[#f2ede0] transition hover:border-[#f5b82e]/60 cursor-pointer"
        >
          {copyState === "copied" ? (
            <>
              <Check className="h-3 w-3 text-[#63c77a]" />
              <span className="text-[#63c77a]">COPIED</span>
            </>
          ) : copyState === "failed" ? (
            <span className="text-[#e0563c]">FAILED</span>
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
          className="openspy-press openspy-flap flex items-center justify-center gap-1 rounded-[2px] border-[#f5b82e]/45 px-2 py-2 text-[10px] font-mono uppercase tracking-wider text-[#f5b82e] transition hover:border-[#f5b82e]"
        >
          <Navigation className="h-3 w-3 shrink-0" />
          <span className="truncate">Street View</span>
        </a>
        <a
          href={appleMapsUrl(targetLat, targetLng, targetLabel)}
          target="_blank"
          rel="noopener noreferrer"
          className="openspy-press openspy-flap flex items-center justify-center gap-1 rounded-[2px] px-2 py-2 text-[10px] font-mono uppercase tracking-wider text-[#d6d0c2] transition hover:border-[#f2ede0]/45"
        >
          <Compass className="h-3 w-3 shrink-0" />
          <span className="truncate">Apple Maps</span>
        </a>
        <a
          href={googleMapsUrl(targetLat, targetLng)}
          target="_blank"
          rel="noopener noreferrer"
          className="openspy-press openspy-flap flex items-center justify-center gap-1 rounded-[2px] px-2 py-2 text-[10px] font-mono uppercase tracking-wider text-[#d6d0c2] transition hover:border-[#f2ede0]/45"
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          <span className="truncate">Google Maps</span>
        </a>
      </div>

      {/* Export Stamped Ticket (9:16) & Deep Recon Escalation */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={onExportCard}
          disabled={exportingCard}
          className="openspy-press flex w-full items-center justify-center gap-2 rounded-[2px] border border-[#d6ccb4] bg-[#ece4d2] px-3.5 py-2 text-[11px] font-mono font-bold uppercase tracking-wider text-[#141413] transition hover:bg-[#f6efe0] cursor-pointer disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span>
            {exportingCard ? "Stamping Ticket..." : "Print Spot Ticket (9:16)"}
          </span>
        </button>

        {exportError && (
          <div className="flex items-start justify-between gap-2 rounded-[3px] border border-[#e0563c]/55 bg-[#e0563c]/12 px-2.5 py-2 text-xs text-[#f2ede0]">
            <span>{exportError}</span>
            {onDismissExportError && (
              <button
                type="button"
                onClick={onDismissExportError}
                aria-label="Dismiss export error"
                className="openspy-press flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] text-[#e0563c] hover:text-[#f2ede0] cursor-pointer"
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
            className="openspy-press openspy-flap flex w-full items-center justify-center gap-1.5 rounded-[2px] border-[#f5b82e]/50 px-3.5 py-2 text-[11px] font-mono uppercase tracking-wider text-[#f5b82e] transition hover:border-[#f5b82e] cursor-pointer"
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
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#f5b82e]">
              TOP 3 CANDIDATES (CLICK TO FLY)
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
                    className={`openspy-press w-full text-left rounded-[2px] border p-2.5 transition cursor-pointer ${
                      selected
                        ? "border-[#f5b82e] bg-[#f5b82e]/12"
                        : "openspy-flap hover:border-[#f5b82e]/45"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono uppercase text-[#f2ede0]">
                        <span className="text-[#f5b82e] mr-1.5">
                          #{cand.rank}
                        </span>
                        {cand.name}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#f5b82e]">
                        {cand.probability_percent}%
                      </span>
                    </div>
                    <div className="mt-1 h-1 w-full bg-[#0a0b0d] overflow-hidden">
                      <div
                        className="h-full bg-[#f5b82e]"
                        style={{ width: `${cand.probability_percent}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#9a9486] leading-snug">
                      {cand.reasoning}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {/* Clue Deduction Card */}
      <div className="rounded-[3px] border border-[#2c2f36] bg-[#0a0b0d] p-3 space-y-2.5">
        <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#9a9486]">
          CLUE REGISTER
        </div>
        <p className="text-xs text-[#d6d0c2] leading-relaxed">
          {result.deduction_summary}
        </p>

        {result.clues.length > 0 && (
          <div className="space-y-2 pt-1">
            {result.clues.map((clue, idx) => (
              <div
                key={`${clue.category}-${idx}`}
                className="openspy-flap rounded-[2px] p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono text-[#f5b82e] uppercase tracking-wider">
                    {clue.category}
                  </span>
                  <span
                    className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-[2px] ${
                      clue.confidence === "high"
                        ? "bg-[#63c77a]/15 text-[#63c77a]"
                        : clue.confidence === "medium"
                          ? "bg-[#f5b82e]/15 text-[#f5b82e]"
                          : "bg-[#24262b] text-[#9a9486]"
                    }`}
                  >
                    {clue.confidence}
                  </span>
                </div>
                <p className="text-xs text-[#f2ede0] leading-snug">
                  {clue.observation}
                </p>
                <p className="text-[11px] text-[#9a9486] leading-snug">
                  → {clue.geographic_signal}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Web Grounding Citations */}
      {result.search_sources.length > 0 && (
        <div className="rounded-[3px] border border-[#2c2f36] bg-[#0a0b0d] p-3 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#9a9486]">
            VERIFIED VIA PUBLIK SEARCH
          </div>
          <div className="space-y-1.5">
            {result.search_sources.slice(0, 4).map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="openspy-press openspy-flap block rounded-[2px] p-2 transition hover:border-[#f5b82e]/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#f5b82e] truncate">
                    {src.title}
                  </span>
                  <span className="text-[10px] font-mono text-[#9a9486] shrink-0">
                    {src.site}
                  </span>
                </div>
                {src.snippet && (
                  <p className="mt-0.5 text-[11px] text-[#9a9486] line-clamp-2">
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
