import { NextRequest, NextResponse } from "next/server";
import { queryNominatim, queryPhoton } from "@/lib/geo-engine";
import {
  buildDeterministicResult,
  extractSignQueries,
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

  const queries = extractSignQueries((body?.text ?? "").slice(0, 2000));
  if (queries.length === 0) {
    return NextResponse.json({ result: null });
  }

  const mode: ScanMode = body?.mode === "deep" ? "deep" : "quick";

  const batches = await Promise.all(
    queries.map(async (query) => {
      const photon = await queryPhoton(query.query);
      return {
        query,
        places:
          photon.length > 0 ? photon : await queryNominatim(query.query),
      };
    })
  );

  const matches: SignMatch[] = [];
  for (const { query, places } of batches) {
    for (const place of places.slice(0, 5)) {
      matches.push({
        line: query.query,
        place,
        score: signMatchScore(query.query, place),
        distanceMeters: query.distanceMeters,
      });
    }
  }

  return NextResponse.json({
    result: buildDeterministicResult({ matches, mode }),
  });
}
