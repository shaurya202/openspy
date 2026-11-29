import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  MODELS,
  resolveVisitorProvider,
  sanitizeModelForProvider,
  trackTelemetry,
  parsePublikCredCookie,
  PUBLIK_CRED_COOKIE,
} from "@/lib/publik";
import {
  PaymentRequiredError,
  runPass1Vision,
  runPass2Grounding,
  runPass3Synthesis,
} from "@/lib/geo-engine";
import type { LocateStreamEvent, ScanMode } from "@/types/openspy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface LocateRequestBody {
  imageBase64?: string;
  mimeType?: string;
  mode?: ScanMode;
  modelOverride?: string | null;
  ocrText?: string;
}

export async function POST(req: NextRequest) {
  const cookieStore = await cookies();
  const provider = resolveVisitorProvider(cookieStore);

  if (provider.kind === "needs_sign_in") {
    return NextResponse.json(
      {
        error: {
          message:
            "Sign in with Publik or enter an API key in Settings to run AI recon.",
        },
      },
      { status: 401 }
    );
  }

  const body = (await req.json().catch(() => null)) as LocateRequestBody | null;
  if (!body?.imageBase64) {
    return NextResponse.json(
      { error: { message: "Missing image payload." } },
      { status: 400 }
    );
  }

  // Enforce <4 MB Publik payload limit on server as well
  if (body.imageBase64.length > 3_800_000) {
    return NextResponse.json(
      {
        error: {
          message:
            "Compressed image payload exceeds 3.8 MB limit. Please re-upload.",
        },
      },
      { status: 413 }
    );
  }

  const mode: ScanMode = body.mode === "deep" ? "deep" : "quick";
  const mimeType = body.mimeType || "image/jpeg";
  const ocrText = body.ocrText?.slice(0, 2000) || undefined;

  const defaultPass1Model = mode === "deep" ? MODELS.smart : MODELS.balanced;
  const requestedModel = sanitizeModelForProvider(
    body.modelOverride?.trim() || provider.modelOverride,
    provider.baseURL,
    defaultPass1Model
  );

  // If visitor has a claimed publik_cred cookie, fire active_session telemetry if due
  const publikCred = parsePublikCredCookie(
    cookieStore.get(PUBLIK_CRED_COOKIE)?.value
  );
  if (
    provider.kind === "publik" &&
    provider.source === "cookie" &&
    publikCred?.usage !== false
  ) {
    void trackTelemetry({
      event: "active_session",
      apiKey: provider.apiKey,
      installId: provider.installId,
      usageOptIn: true,
    });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (evt: LocateStreamEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(evt)}\n`));
      };

      try {
        send({
          type: "step",
          step: "Pass 1 · Extracting visual clues",
          detail: `Analyzing signage, architecture, road markings & sun azimuth via ${requestedModel}...`,
        });

        const { extraction, modelUsed, fallbackUsed } = await runPass1Vision({
          baseURL: provider.baseURL,
          apiKey: provider.apiKey,
          model: requestedModel,
          imageBase64: body.imageBase64!,
          mimeType,
          ocrText,
        });

        if (fallbackUsed) {
          send({
            type: "step",
            step: "Model fallback engaged",
            detail: `Switched cleanly to ${modelUsed} for uninterrupted public-spot analysis.`,
          });
        }

        if (extraction.is_private_interior) {
          send({
            type: "result",
            result: {
              id: crypto.randomUUID(),
              createdAt: Date.now(),
              source: "ai_vision",
              mode,
              status: "refused_private",
              refusal_reason:
                extraction.refusal_reason ||
                "OpenSpy is built strictly for public places, landmarks, and travel spots — never private residential interiors or personal documents.",
              confidence_tier: "regional_candidates",
              spot_name: "Private Interior Guardrail Triggered",
              city: "",
              region: "",
              country: "",
              lat: 0,
              lng: 0,
              radius_meters: 0,
              scene_summary: extraction.scene_summary,
              deduction_summary:
                extraction.refusal_reason ||
                "Private residential interiors are blocked by OpenSpy anti-doxxing policy.",
              clues: [],
              candidates: [],
              search_sources: [],
              osm_verified: false,
              model_used: modelUsed,
              fallback_used: fallbackUsed,
            },
          });
          controller.close();
          return;
        }

        // Stream individual clue discoveries for cinematic recon feel
        for (const clue of extraction.clues.slice(0, 6)) {
          send({
            type: "step",
            step: `Clue · ${clue.category}`,
            detail: clue.observation,
            clue,
          });
        }

        const canUsePublikSearch =
          provider.kind === "publik" ||
          (provider.kind === "own" && provider.isPublikHosted);

        send({
          type: "step",
          step: "Pass 2 · Live Grounding",
          detail: canUsePublikSearch
            ? "Cross-checking Publik Web Search + OpenStreetMap Nominatim..."
            : "Verifying candidate locations via OpenStreetMap Nominatim...",
        });

        const { searchSources, osmPlaces } = await runPass2Grounding({
          extraction,
          mode,
          canUsePublikSearch,
          provider: { baseURL: provider.baseURL, apiKey: provider.apiKey },
          ocrText,
        });

        if (searchSources.length > 0) {
          send({
            type: "step",
            step: "Web Grounding",
            detail: `Matched ${searchSources.length} live web source${searchSources.length === 1 ? "" : "s"} via Publik Search.`,
          });
        }

        if (osmPlaces.length > 0) {
          send({
            type: "step",
            step: "OpenStreetMap Lock",
            detail: `Grounded ${osmPlaces.length} real-world coordinate match${osmPlaces.length === 1 ? "" : "es"} via OSM.`,
          });
        }

        send({
          type: "step",
          step: "Pass 3 · Confidence Calibration",
          detail: "Calibrating verified pin vs. neighborhood radar vs. regional candidates...",
        });

        const result = await runPass3Synthesis({
          baseURL: provider.baseURL,
          apiKey: provider.apiKey,
          mode,
          modelOverride: body.modelOverride || provider.modelOverride,
          extraction,
          searchSources,
          osmPlaces,
          modelUsedInPass1: modelUsed,
          fallbackUsed,
        });

        send({ type: "result", result });
      } catch (err) {
        if (err instanceof PaymentRequiredError) {
          send({
            type: "payment_required",
            message: err.message,
            top_up_url: err.topUpUrl,
          });
        } else {
          send({
            type: "error",
            message:
              err instanceof Error
                ? err.message
                : "Geolocation recon failed. Please try again.",
          });
        }
      } finally {
        controller.close();
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
