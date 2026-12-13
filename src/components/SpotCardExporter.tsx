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
      ? "#63c77a"
      : result.confidence_tier === "neighborhood_radius"
        ? "#f2ede0"
        : "#f5b82e";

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
          backgroundColor: "#ece4d2",
          color: "#141413",
          padding: "24px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          border: "2px solid #141413",
        }}
      >
        {/* Top Solari Split-Flap Header Band */}
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              backgroundColor: "#141517",
              color: "#f2ede0",
              padding: "14px 16px",
              marginBottom: "18px",
              borderBottom: "3px solid #f5b82e",
            }}
          >
            <div>
              <div
                style={{
                  fontSize: "13px",
                  fontWeight: 700,
                  letterSpacing: "0.22em",
                  color: "#f2ede0",
                }}
              >
                OPENSPY // SPOT TICKET
              </div>
              <div
                style={{
                  fontSize: "10px",
                  letterSpacing: "0.14em",
                  color: "#9a9486",
                  marginTop: "2px",
                }}
              >
                PUBLIC PLACE ARRIVAL STUB
              </div>
            </div>
            <div
              style={{
                border: `1px solid ${tierColor}`,
                color: tierColor,
                backgroundColor: "#1e2024",
                padding: "5px 9px",
                fontSize: "10px",
                fontWeight: 700,
                letterSpacing: "0.08em",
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
                height: "244px",
                overflow: "hidden",
                border: "1.5px solid #141413",
                backgroundColor: "#141517",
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
                height: "244px",
                overflow: "hidden",
                border: "1.5px solid #141413",
                backgroundColor: "#0c0d0f",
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

          {/* Perforated Ticket Tear Line */}
          <div
            style={{
              borderTop: "2px dashed rgba(20, 20, 19, 0.35)",
              marginBottom: "16px",
            }}
          />

          {/* Destination & Stamped Coordinates */}
          <div
            style={{
              border: "1.5px solid #141413",
              backgroundColor: "#f5efe1",
              padding: "14px 16px",
              marginBottom: "16px",
            }}
          >
            <div
              style={{
                fontSize: "10px",
                letterSpacing: "0.18em",
                color: "#6b6559",
                marginBottom: "4px",
              }}
            >
              DESTINATION
            </div>
            <div
              style={{
                fontSize: "18px",
                fontWeight: 700,
                color: "#141413",
                lineHeight: 1.25,
                textTransform: "uppercase",
              }}
            >
              {displayName}
            </div>
            <div
              style={{
                fontSize: "12px",
                color: "#4a463d",
                marginTop: "4px",
              }}
            >
              {displayLocation || "Public Geo Match"}
            </div>
            <div
              style={{
                marginTop: "10px",
                display: "inline-block",
                backgroundColor: "#141517",
                color: "#f5b82e",
                padding: "4px 8px",
                fontSize: "12px",
                fontWeight: 700,
                letterSpacing: "0.08em",
              }}
            >
              {formatCoordinates(displayLat, displayLng)}
            </div>
          </div>

          {/* Top 3 Visual Clues */}
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <div
              style={{
                fontSize: "10px",
                fontWeight: 700,
                letterSpacing: "0.16em",
                color: "#6b6559",
              }}
            >
              BOARD CLUES
            </div>
            {topClues.length > 0 ? (
              topClues.map((clue, idx) => (
                <div
                  key={idx}
                  style={{
                    border: "1px solid rgba(20, 20, 19, 0.25)",
                    backgroundColor: "#f5efe1",
                    padding: "9px 12px",
                  }}
                >
                  <div
                    style={{
                      fontSize: "10px",
                      fontWeight: 700,
                      color: "#9e2a1c",
                      textTransform: "uppercase",
                      letterSpacing: "0.1em",
                      marginBottom: "2px",
                    }}
                  >
                    {clue.category}
                  </div>
                  <div
                    style={{
                      fontSize: "12px",
                      color: "#141413",
                      lineHeight: 1.35,
                      fontFamily: "system-ui, -apple-system, sans-serif",
                    }}
                  >
                    {clue.observation}
                  </div>
                </div>
              ))
            ) : (
              <div
                style={{
                  border: "1px solid rgba(20, 20, 19, 0.25)",
                  backgroundColor: "#f5efe1",
                  padding: "12px",
                  fontSize: "12px",
                  color: "#141413",
                  lineHeight: 1.4,
                  fontFamily: "system-ui, -apple-system, sans-serif",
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
            borderTop: "2px solid #141413",
            paddingTop: "12px",
            fontSize: "10px",
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "#4a463d",
          }}
        >
          <span>OpenSpy · Public Spaces Only</span>
          <span>
            {result.source === "ai_vision"
              ? "AI Vision + OSM"
              : result.source === "exif"
                ? "On-Device EXIF + OSM"
                : "On-Device OCR + OSM"}
          </span>
        </div>
      </div>
    </div>
  );
}
