"use client";

import type { LocateResult } from "@/types/openspy";
import { formatCoordinates, formatRadius } from "@/lib/geo-utils";

interface SpotCardTemplateProps {
  cardRef: React.RefObject<HTMLDivElement | null>;
  result: LocateResult | null;
  activeCandidateRank?: number | null;
  photoDataUrl: string | null;
  mapSnapshotDataUrl: string | null;
}

/**
 * Offscreen 9:16 vertical template (540x960) rendered cleanly to PNG via html2canvas-pro.
 * Uses plain hex/rgba colors so html2canvas-pro exports crisp graphics across browsers.
 */
export function SpotCardTemplate({
  cardRef,
  result,
  activeCandidateRank,
  photoDataUrl,
  mapSnapshotDataUrl,
}: SpotCardTemplateProps) {
  if (!result) return null;

  const activeCand =
    result.confidence_tier === "regional_candidates"
      ? result.candidates.find((c) => c.rank === activeCandidateRank) ??
        result.candidates[0] ??
        null
      : null;

  const displayName = activeCand
    ? `#${activeCand.rank} ${activeCand.name}`
    : result.spot_name;
  const displayLocation = activeCand
    ? [activeCand.city, activeCand.region, activeCand.country]
        .filter(Boolean)
        .join(" · ")
    : [result.city, result.region, result.country].filter(Boolean).join(" · ");
  const displayLat = activeCand ? activeCand.lat : result.lat;
  const displayLng = activeCand ? activeCand.lng : result.lng;

  const tierText =
    result.confidence_tier === "verified_pin"
      ? `VERIFIED PIN · ${formatRadius(result.radius_meters)}`
      : result.confidence_tier === "neighborhood_radius"
        ? `NEIGHBORHOOD RADAR · ${formatRadius(result.radius_meters)}`
        : activeCand
          ? `CANDIDATE #${activeCand.rank} · ${activeCand.probability_percent}%`
          : "REGIONAL CANDIDATES";

  const tierColor =
    result.confidence_tier === "verified_pin"
      ? "#10b981"
      : result.confidence_tier === "neighborhood_radius"
        ? "#22d3ee"
        : "#f59e0b";

  const topClues = result.clues.slice(0, 3);

  return (
    <div
      style={{
        position: "fixed",
        left: "-9999px",
        top: 0,
        pointerEvents: "none",
      }}
      aria-hidden="true"
    >
      <div
        ref={cardRef}
        style={{
          width: "540px",
          height: "960px",
          backgroundColor: "#06080c",
          color: "#e6edf3",
          padding: "28px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          fontFamily: "system-ui, -apple-system, sans-serif",
          border: "1px solid rgba(148, 163, 184, 0.22)",
        }}
      >
        {/* Header */}
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "16px",
            }}
          >
            <div>
              <div
                style={{
                  fontSize: "14px",
                  fontWeight: 700,
                  letterSpacing: "0.18em",
                  color: "#f1f5f9",
                }}
              >
                OPENSPY
              </div>
              <div style={{ fontSize: "11px", color: "#94a3b8" }}>
                ANTI-GATEKEEPING SPOT CARD
              </div>
            </div>
            <div
              style={{
                border: `1px solid ${tierColor}`,
                color: tierColor,
                backgroundColor: "rgba(15, 23, 42, 0.9)",
                borderRadius: "6px",
                padding: "5px 10px",
                fontSize: "10px",
                fontWeight: 700,
                letterSpacing: "0.06em",
              }}
            >
              {tierText}
            </div>
          </div>

          {/* Photo + Satellite Globe Split */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "12px",
              marginBottom: "18px",
            }}
          >
            <div
              style={{
                height: "250px",
                borderRadius: "12px",
                overflow: "hidden",
                border: "1px solid rgba(148, 163, 184, 0.22)",
                backgroundColor: "#0b1018",
              }}
            >
              {photoDataUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photoDataUrl}
                  alt="Spot"
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                  }}
                />
              )}
            </div>
            <div
              style={{
                height: "250px",
                borderRadius: "12px",
                overflow: "hidden",
                border: "1px solid rgba(34, 211, 238, 0.3)",
                backgroundColor: "#04060a",
              }}
            >
              {mapSnapshotDataUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={mapSnapshotDataUrl}
                  alt="Satellite Map"
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                  }}
                />
              )}
            </div>
          </div>

          {/* Spot Title & Coordinates */}
          <div
            style={{
              borderRadius: "14px",
              border: "1px solid rgba(148, 163, 184, 0.18)",
              backgroundColor: "#0b1018",
              padding: "16px",
              marginBottom: "16px",
            }}
          >
            <div
              style={{
                fontSize: "22px",
                fontWeight: 700,
                color: "#f8fafc",
                lineHeight: 1.2,
              }}
            >
              {displayName}
            </div>
            <div
              style={{
                fontSize: "13px",
                color: "#94a3b8",
                marginTop: "5px",
              }}
            >
              {displayLocation || "Public Geo Match"}
            </div>
            <div
              style={{
                marginTop: "10px",
                fontSize: "13px",
                fontFamily: "monospace",
                color: "#22d3ee",
              }}
            >
              {formatCoordinates(displayLat, displayLng)}
            </div>
          </div>

          {/* Top 3 Visual Clues */}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div
              style={{
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.1em",
                color: "#94a3b8",
              }}
            >
              TOP VISUAL CLUES
            </div>
            {topClues.length > 0 ? (
              topClues.map((clue, idx) => (
                <div
                  key={idx}
                  style={{
                    borderRadius: "10px",
                    border: "1px solid rgba(148, 163, 184, 0.15)",
                    backgroundColor: "#0a0f17",
                    padding: "10px 12px",
                  }}
                >
                  <div
                    style={{
                      fontSize: "10px",
                      fontWeight: 700,
                      color: "#22d3ee",
                      textTransform: "uppercase",
                      marginBottom: "3px",
                    }}
                  >
                    {clue.category}
                  </div>
                  <div
                    style={{
                      fontSize: "12px",
                      color: "#e2e8f0",
                      lineHeight: 1.35,
                    }}
                  >
                    {clue.observation}
                  </div>
                </div>
              ))
            ) : (
              <div
                style={{
                  borderRadius: "10px",
                  border: "1px solid rgba(148, 163, 184, 0.15)",
                  backgroundColor: "#0a0f17",
                  padding: "12px",
                  fontSize: "12px",
                  color: "#cbd5e1",
                  lineHeight: 1.4,
                }}
              >
                {result.deduction_summary}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(148, 163, 184, 0.16)",
            paddingTop: "14px",
            fontSize: "11px",
            color: "#64748b",
          }}
        >
          <span>OpenSpy · Public Spaces Only</span>
          <span>
            {result.source === "ai_vision"
              ? "AI vision + OSM"
              : result.source === "exif"
                ? "On-device EXIF + OSM"
                : "On-device OCR + OSM"}
          </span>
        </div>
      </div>
    </div>
  );
}
