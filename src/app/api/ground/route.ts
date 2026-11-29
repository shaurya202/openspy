import { NextRequest, NextResponse } from "next/server";
import { queryNominatim, queryPhoton } from "@/lib/geo-engine";
import {
  buildDeterministicResult,
  rankSignLines,
  signMatchScore,
  type SignMatch,
} from "@/lib/deterministic-engine";
import type { ScanMode } from "@/types/openspy";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

/**
 * Grounds on-device OCR text in OpenStreetMap without a language model.
 * Photon answers first (parallel per line); Nominatim is the serial fallback.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    text?: string;
    mode?: ScanMode;
  } | null;

  const lines = rankSignLines((body?.text ?? "").slice(0, 2000));
  if (lines.length === 0) {
    return NextResponse.json({ result: null });
  }

  const mode: ScanMode = body?.mode === "deep" ? "deep" : "quick";

  const batches = await Promise.all(
    lines.map(async (line) => {
      const photon = await queryPhoton(line);
      return { line, places: photon.length > 0 ? photon : await queryNominatim(line) };
    })
  );

  const matches: SignMatch[] = [];
  for (const { line, places } of batches) {
    for (const place of places.slice(0, 3)) {
      matches.push({ line, place, score: signMatchScore(line, place) });
    }
  }

  return NextResponse.json({
    result: buildDeterministicResult({ matches, mode }),
  });
}
