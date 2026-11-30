import type {
  CandidateLocation,
  ConfidenceTier,
  LocateResult,
  ScanMode,
  SearchSource,
  VisualClue,
} from "@/types/openspy";
import {
  isPublikUrl,
  MODELS,
  publikSearch,
  sanitizeModelForProvider,
  topUpUrlFrom402,
} from "@/lib/publik";
import { isValidCoord } from "@/lib/geo-utils";
import { classifyOsmPlace, rankSignLines } from "@/lib/deterministic-engine";

const OSM_USER_AGENT = "OpenSpy/0.1.0 (https://github.com/shaurya202/openspy)";

export interface OsmPlace {
  index: number;
  query: string;
  display_name: string;
  lat: number;
  lng: number;
  type: string;
  className: string;
  city?: string;
  region?: string;
  country?: string;
  boundingbox?: [number, number, number, number];
}

export interface Pass1Extraction {
  is_private_interior: boolean;
  refusal_reason?: string;
  scene_summary: string;
  specificity_assessment:
    | "landmark_or_signage"
    | "city_or_district"
    | "regional_features_only";
  clues: VisualClue[];
  search_queries: string[];
  osm_queries: string[];
  initial_candidates: Array<{
    name: string;
    city: string;
    region: string;
    country: string;
    approx_lat?: number | null;
    approx_lng?: number | null;
    probability_percent: number;
    reasoning: string;
  }>;
}

interface Pass3Synthesis {
  confidence_tier: ConfidenceTier;
  spot_name: string;
  city: string;
  region: string;
  country: string;
  radius_meters: number;
  osm_match_index: number | null;
  fallback_lat?: number | null;
  fallback_lng?: number | null;
  deduction_summary: string;
  candidates: Array<{
    rank: 1 | 2 | 3;
    name: string;
    city: string;
    region: string;
    country: string;
    osm_match_index: number | null;
    fallback_lat?: number | null;
    fallback_lng?: number | null;
    probability_percent: number;
    reasoning: string;
  }>;
}

export class PaymentRequiredError extends Error {
  topUpUrl: string | null;
  constructor(message: string, topUpUrl: string | null) {
    super(message);
    this.name = "PaymentRequiredError";
    this.topUpUrl = topUpUrl;
  }
}

export class ModelRefusalOrUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelRefusalOrUnavailableError";
  }
}

class EmptyModelResponseError extends Error {
  constructor() {
    super("Empty model response.");
    this.name = "EmptyModelResponseError";
  }
}

function isSafetyRefusal(text: string): boolean {
  const lower = text.toLowerCase();
  const refusalPatterns = [
    "i cannot help with identifying",
    "i cannot determine the location",
    "i'm sorry, i can't",
    "i am sorry, i cannot",
    "i cannot assist with locating",
    "as an ai, i cannot",
    "for privacy reasons, i cannot",
    "cannot help geolocate",
    "unable to assist with identifying the location",
  ];
  return refusalPatterns.some((p) => lower.includes(p));
}

function tryParseJsonCandidate<T>(text: string): T | null {
  const cleaned = text.replace(/,\s*([}\]])/g, "$1").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}

export function extractJsonObject<T>(raw: string): T {
  const trimmed = raw.trim();
  const candidates: string[] = [];

  for (const match of trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]?.trim()) candidates.push(match[1].trim());
  }
  candidates.push(trimmed);

  for (const candidate of candidates) {
    const direct = tryParseJsonCandidate<T>(candidate);
    if (direct && typeof direct === "object" && !Array.isArray(direct)) {
      return direct;
    }

    // Scan for balanced top-level {...} blocks while respecting string literals.
    let depth = 0;
    let start = -1;
    let inString = false;
    let escaped = false;

    for (let i = 0; i < candidate.length; i += 1) {
      const ch = candidate[i]!;
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === "{") {
        if (depth === 0) start = i;
        depth += 1;
      } else if (ch === "}" && depth > 0) {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          const parsed = tryParseJsonCandidate<T>(candidate.slice(start, i + 1));
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed;
          }
          start = -1;
        }
      }
    }
  }

  throw new Error("Model did not return valid JSON structure.");
}

async function callChatCompletion(params: {
  baseURL: string;
  apiKey: string;
  model: string;
  messages: Array<Record<string, unknown>>;
  temperature?: number;
  maxTokens?: number;
}): Promise<string> {
  const res = await fetch(`${params.baseURL}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(45_000),
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      temperature: params.temperature ?? 0.2,
      max_tokens: params.maxTokens ?? 1800,
    }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    choices?: Array<{
      text?: string;
      message?: {
        content?: string | Array<{ type?: string; text?: string }> | null;
        refusal?: string | null;
        reasoning_content?: string | null;
        reasoning?: string | null;
      };
    }>;
    error?: { type?: string; message?: string; top_up_url?: string };
  };

  if (res.status === 402) {
    const info = topUpUrlFrom402(body);
    throw new PaymentRequiredError(info.message, info.top_up_url);
  }

  if (res.status === 400 && body.error?.type === "model_unavailable") {
    throw new ModelRefusalOrUnavailableError(
      body.error.message ?? `Model ${params.model} unavailable.`
    );
  }

  if (!res.ok) {
    const baseMsg =
      body.error?.message ?? `Chat completion failed (${res.status}).`;
    if (
      (res.status === 400 || res.status === 404) &&
      !isPublikUrl(params.baseURL) &&
      params.model.startsWith("publik-")
    ) {
      throw new Error(
        `${baseMsg} — Hint: "${params.model}" is a Publik tier ID. Open Settings and set Vision Model Override to a model supported by your custom provider.`
      );
    }
    throw new Error(baseMsg);
  }

  const message = body.choices?.[0]?.message;
  if (message?.refusal && typeof message.refusal === "string") {
    throw new ModelRefusalOrUnavailableError(message.refusal);
  }

  const rawContent = message?.content;
  let content = Array.isArray(rawContent)
    ? rawContent
        .map((part) => (typeof part?.text === "string" ? part.text : ""))
        .join("")
        .trim()
    : typeof rawContent === "string"
      ? rawContent.trim()
      : "";

  if (!content && typeof body.choices?.[0]?.text === "string") {
    content = body.choices[0].text.trim();
  }
  if (!content) {
    const reasoning = message?.reasoning_content ?? message?.reasoning;
    if (typeof reasoning === "string" && reasoning.includes("{")) {
      content = reasoning.trim();
    }
  }
  if (!content) {
    throw new EmptyModelResponseError();
  }

  return content;
}

const PASS1_SYSTEM_PROMPT = `You are OpenSpy, an expert geography, architecture, and travel-spot educator running an Anti-Gatekeeping Public Spot & Landmark Finder.
Your sole purpose is to help travelers identify public spaces, beaches, cafés, storefronts, street scenes, rooftops, viewpoints, hiking trails, transit stations, and filming locations.

STRICT PRIVACY & ANTI-DOXXING GUARDRAIL:
- If the image primarily shows a PRIVATE residential interior (such as a bedroom, private home living room, private bathroom, private backyard with no public landmark, or personal mail/ID cards/documents), you MUST refuse geolocation by returning:
  { "is_private_interior": true, "refusal_reason": "OpenSpy only analyzes public spaces, landmarks, venues, and outdoor scenes — not private residential interiors or personal documents.", "scene_summary": "...", "specificity_assessment": "regional_features_only", "clues": [], "search_queries": [], "osm_queries": [], "initial_candidates": [] }
- If the image shows a PUBLIC space (even if people appear in the foreground — faces have been privacy-blurred locally), analyze ONLY the public environment, architecture, signage, and geography!

Return ONLY a single valid JSON object (no prose outside JSON) with this exact schema:
{
  "is_private_interior": false,
  "scene_summary": "1-2 sentence description of the public spot",
  "specificity_assessment": "landmark_or_signage" | "city_or_district" | "regional_features_only",
  "clues": [
    {
      "category": "Signage & Script" | "Architecture" | "Road & Transit" | "Utility & Poles" | "Vegetation & Biome" | "Sun & Shadow" | "Topography & Coast",
      "observation": "Exact visual detail observed in the frame",
      "geographic_signal": "What this implies geographically (country, city, hemisphere, climate, or venue)",
      "confidence": "high" | "medium" | "low"
    }
  ],
  "search_queries": ["1 to 3 targeted web search queries; quote exact storefront/signage text if legible"],
  "osm_queries": ["1 to 3 specific OpenStreetMap place, business, landmark, or city/district queries"],
  "initial_candidates": [
    {
      "name": "Specific spot, neighborhood, or region name",
      "city": "City or nearest town (empty string if broad region)",
      "region": "State/province/prefecture",
      "country": "Country",
      "approx_lat": 37.9715,
      "approx_lng": 23.7257,
      "probability_percent": 60,
      "reasoning": "Why this candidate fits the visual evidence"
    }
  ]
}

Be deeply analytical: inspect scripts/alphabets, driving side, road paint colors, bollard shapes, utility pole crossarms, roof tile styles, foliage species, sun shadow azimuth, and coastal/mountain profiles.`;

export async function runPass1Vision(params: {
  baseURL: string;
  apiKey: string;
  model: string;
  imageBase64: string;
  mimeType: string;
  ocrText?: string;
}): Promise<{
  extraction: Pass1Extraction;
  modelUsed: string;
  fallbackUsed: boolean;
}> {
  const imageUrl = params.imageBase64.startsWith("data:")
    ? params.imageBase64
    : `data:${params.mimeType};base64,${params.imageBase64}`;

  const messages = [
    { role: "system", content: PASS1_SYSTEM_PROMPT },
    {
      role: "user",
      content: [
        {
          type: "text",
          text: params.ocrText
            ? `On-device OCR read these sign lines from the image: ${params.ocrText.slice(0, 800)}\n\nAnalyze all geographic, architectural, linguistic, transit, and environmental clues in this public scene and return the structured JSON.`
            : "Analyze all geographic, architectural, linguistic, transit, and environmental clues in this public scene and return the structured JSON.",
        },
        {
          type: "image_url",
          image_url: { url: imageUrl, detail: "high" },
        },
      ],
    },
  ];

  let raw = "";
  let modelUsed = params.model;
  let fallbackUsed = false;

  try {
    raw = await callChatCompletion({
      baseURL: params.baseURL,
      apiKey: params.apiKey,
      model: params.model,
      messages,
      temperature: 0.15,
      maxTokens: 4096,
    });

    if (isSafetyRefusal(raw) && params.model === MODELS.smart) {
      throw new ModelRefusalOrUnavailableError(
        "Primary model returned a refusal."
      );
    }
  } catch (err) {
    if (err instanceof PaymentRequiredError) throw err;
    const canFallback =
      err instanceof ModelRefusalOrUnavailableError ||
      err instanceof EmptyModelResponseError;
    if (canFallback) {
      const nextModel =
        params.model !== MODELS.balanced
          ? MODELS.balanced
          : isPublikUrl(params.baseURL)
            ? MODELS.fast
            : params.model;
      modelUsed = nextModel;
      fallbackUsed = nextModel !== params.model;
      raw = await callChatCompletion({
        baseURL: params.baseURL,
        apiKey: params.apiKey,
        model: nextModel,
        messages,
        temperature: 0.15,
        maxTokens: 4096,
      });
    } else {
      throw err;
    }
  }

  let extraction: Pass1Extraction;
  try {
    extraction = extractJsonObject<Pass1Extraction>(raw);
  } catch {
    if (modelUsed === MODELS.smart) {
      modelUsed = MODELS.balanced;
      fallbackUsed = true;
    }
    try {
      const retryRaw = await callChatCompletion({
        baseURL: params.baseURL,
        apiKey: params.apiKey,
        model: modelUsed,
        messages: [
          ...messages,
          { role: "assistant", content: raw.slice(0, 400) },
          {
            role: "user",
            content:
              "Return ONLY a single valid JSON object matching the schema, with no prose or markdown.",
          },
        ],
        temperature: 0,
        maxTokens: 2600,
      });
      extraction = extractJsonObject<Pass1Extraction>(retryRaw);
    } catch (retryErr) {
      if (retryErr instanceof PaymentRequiredError) throw retryErr;
      throw new Error(
        "Visual analysis returned an unexpected format. Please try another frame."
      );
    }
  }

  return {
    extraction: {
      is_private_interior: Boolean(extraction.is_private_interior),
      refusal_reason: extraction.refusal_reason,
      scene_summary:
        extraction.scene_summary || "Public location visual analysis.",
      specificity_assessment:
        extraction.specificity_assessment || "regional_features_only",
      clues: Array.isArray(extraction.clues) ? extraction.clues : [],
      search_queries: Array.isArray(extraction.search_queries)
        ? extraction.search_queries.filter(Boolean).slice(0, 3)
        : [],
      osm_queries: Array.isArray(extraction.osm_queries)
        ? extraction.osm_queries.filter(Boolean).slice(0, 3)
        : [],
      initial_candidates: Array.isArray(extraction.initial_candidates)
        ? extraction.initial_candidates.slice(0, 3)
        : [],
    },
    modelUsed,
    fallbackUsed,
  };
}

export async function queryNominatim(query: string): Promise<OsmPlace[]> {
  const clean = query.trim();
  if (!clean) return [];

  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
    clean
  )}&limit=3&addressdetails=1&accept-language=en`;

  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": OSM_USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(7_500),
    });

    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      display_name?: string;
      lat?: string;
      lon?: string;
      type?: string;
      class?: string;
      boundingbox?: [string, string, string, string];
      address?: {
        city?: string;
        town?: string;
        village?: string;
        municipality?: string;
        state?: string;
        province?: string;
        region?: string;
        country?: string;
      };
    }>;

    return rows
      .filter((r) => r.lat && r.lon && r.display_name)
      .map((r, idx) => {
        const bbox = r.boundingbox
          ? ([
              Number(r.boundingbox[0]),
              Number(r.boundingbox[1]),
              Number(r.boundingbox[2]),
              Number(r.boundingbox[3]),
            ] as [number, number, number, number])
          : undefined;
        return {
          index: idx,
          query: clean,
          display_name: r.display_name!,
          lat: Number(r.lat),
          lng: Number(r.lon),
          type: r.type || "place",
          className: r.class || "place",
          city:
            r.address?.city ||
            r.address?.town ||
            r.address?.village ||
            r.address?.municipality,
          region: r.address?.state || r.address?.province || r.address?.region,
          country: r.address?.country,
          boundingbox: bbox,
        };
      })
      .filter((p) => isValidCoord(p.lat, p.lng));
  } catch {
    return [];
  }
}

export async function queryPhoton(query: string): Promise<OsmPlace[]> {
  const clean = query.trim();
  if (!clean) return [];

  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
    clean
  )}&limit=3&lang=en`;

  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": OSM_USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(7_500),
    });

    if (!res.ok) return [];
    const data = (await res.json()) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: {
          name?: string;
          street?: string;
          city?: string;
          state?: string;
          country?: string;
          osm_value?: string;
          osm_key?: string;
        };
      }>;
    };

    return (data.features ?? [])
      .map((f, idx): OsmPlace | null => {
        const coords = f.geometry?.coordinates;
        const props = f.properties;
        if (!coords || coords.length < 2) return null;
        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!isValidCoord(lat, lng)) return null;
        const parts = [
          props?.name,
          props?.street,
          props?.city,
          props?.state,
          props?.country,
        ].filter(Boolean);
        return {
          index: idx,
          query: clean,
          display_name: parts.join(", ") || clean,
          lat,
          lng,
          type: props?.osm_value || "place",
          className: props?.osm_key || "photon",
          city: props?.city,
          region: props?.state,
          country: props?.country,
        };
      })
      .filter((p): p is OsmPlace => p !== null);
  } catch {
    return [];
  }
}

export async function queryOverpassNear(
  lat: number,
  lng: number,
  keyword: string
): Promise<OsmPlace[]> {
  const clean = keyword.replace(/["\\]/g, "").trim();
  if (!clean || clean.length < 3 || !isValidCoord(lat, lng)) return [];

  const ql = `[out:json][timeout:6];(node(around:3500,${lat},${lng})["name"~"${clean}",i];way(around:3500,${lat},${lng})["name"~"${clean}",i];);out center 3;`;

  try {
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "User-Agent": OSM_USER_AGENT,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: `data=${encodeURIComponent(ql)}`,
      signal: AbortSignal.timeout(7_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      elements?: Array<{
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: Record<string, string>;
      }>;
    };

    return (data.elements ?? [])
      .map((el, idx) => {
        const pLat = el.lat ?? el.center?.lat;
        const pLng = el.lon ?? el.center?.lon;
        const name = el.tags?.name;
        if (pLat === undefined || pLng === undefined || !name) return null;
        if (!isValidCoord(pLat, pLng)) return null;
        return {
          index: idx,
          query: clean,
          display_name: `${name}${
            el.tags?.["addr:street"] ? `, ${el.tags["addr:street"]}` : ""
          }`,
          lat: pLat,
          lng: pLng,
          type: el.tags?.amenity || el.tags?.tourism || "poi",
          className: "overpass_poi",
        } satisfies OsmPlace;
      })
      .filter((x): x is OsmPlace => x !== null);
  } catch {
    return [];
  }
}

export async function runPass2Grounding(params: {
  extraction: Pass1Extraction;
  mode: ScanMode;
  canUsePublikSearch: boolean;
  provider: { baseURL: string; apiKey: string };
  ocrText?: string;
}): Promise<{
  searchSources: SearchSource[];
  osmPlaces: OsmPlace[];
}> {
  const searchSources: SearchSource[] = [];
  const searchLimit = params.mode === "deep" ? 2 : 1;

  if (params.canUsePublikSearch && params.extraction.search_queries.length > 0) {
    const queries = params.extraction.search_queries.slice(0, searchLimit);
    for (const q of queries) {
      const sr = await publikSearch(params.provider, q, 5);
      if (sr.paymentRequired) {
        throw new PaymentRequiredError(
          sr.paymentRequired.message,
          sr.paymentRequired.top_up_url
        );
      }
      for (const item of sr.results) {
        if (!searchSources.some((s) => s.url === item.url)) {
          searchSources.push({
            title: item.title,
            url: item.url,
            snippet: item.snippet,
            site: item.site,
          });
        }
      }
    }
  }

  // Build deduplicated OSM queries. OCR sign lines come first: they are
  // deterministic evidence, unlike model guesses.
  const osmQuerySet: string[] = [];
  for (const q of params.ocrText ? rankSignLines(params.ocrText) : []) {
    if (!osmQuerySet.includes(q)) osmQuerySet.push(q);
  }
  for (const q of params.extraction.osm_queries) {
    if (q && !osmQuerySet.includes(q)) osmQuerySet.push(q);
  }
  for (const cand of params.extraction.initial_candidates) {
    const label = [cand.name, cand.city, cand.country]
      .filter(Boolean)
      .join(", ");
    if (label && !osmQuerySet.includes(label)) osmQuerySet.push(label);
  }

  // Query Nominatim SERIALLY (up to 3 queries) per OSM usage policy, with Photon fallback
  const osmPlaces: OsmPlace[] = [];
  for (const q of osmQuerySet.slice(0, 3)) {
    let batch = await queryNominatim(q);
    if (batch.length === 0) {
      batch = await queryPhoton(q);
    }
    for (const place of batch) {
      if (
        !osmPlaces.some(
          (p) =>
            Math.abs(p.lat - place.lat) < 0.0002 &&
            Math.abs(p.lng - place.lng) < 0.0002
        )
      ) {
        osmPlaces.push({ ...place, index: osmPlaces.length });
      }
    }
  }

  // In deep mode, if we have a high-confidence city/anchor and a specific signage/POI query, try Overpass
  if (
    params.mode === "deep" &&
    osmPlaces.length > 0 &&
    params.extraction.specificity_assessment === "landmark_or_signage" &&
    params.extraction.osm_queries[0]
  ) {
    const keyword = params.extraction.osm_queries[0]
      .split(",")[0]
      ?.trim();
    if (keyword) {
      const overpassHits = await queryOverpassNear(
        osmPlaces[0]!.lat,
        osmPlaces[0]!.lng,
        keyword
      );
      for (const hit of overpassHits) {
        osmPlaces.unshift({ ...hit, index: 0 });
      }
      osmPlaces.forEach((p, idx) => {
        p.index = idx;
      });
    }
  }

  return { searchSources, osmPlaces };
}

const PASS3_SYSTEM_PROMPT = `You are OpenSpy's Geolocation Verification Engine.
You MUST enforce strict honesty — NEVER output a fake street-level pin when landmarks/signage are missing!
Evaluate Pass 1 visual clues, Pass 2 web search snippets, and Pass 2 verified OpenStreetMap (OSM) places, then choose EXACTLY ONE confidence tier:

1. "verified_pin": ONLY when a specific business, landmark, street corner, or venue is confirmed via legible signage, web search match, or direct OSM POI match. Set "radius_meters" between 35 and 95.
2. "neighborhood_radius": When the city or district is strongly identified (skyline, transit liveries, distinct regional architecture), but the exact block/spot is unverified. Set "radius_meters" between 2000 and 15000.
3. "regional_candidates": When the photo is a featureless road, beach, forest, or mountain trail with no unique landmark. Return 3 numbered candidates (rank 1, 2, 3) whose probability_percent sums to 100.

CRITICAL COORDINATE GROUNDING RULE:
- Prefer referencing an index from the provided OSM_PLACES list ("osm_match_index": 0, 1, ...) so coordinates come from verified OpenStreetMap data!
- Only provide "fallback_lat" / "fallback_lng" (realistic non-zero coordinates, never 0,0) if OSM_PLACES has no matching region at all.

Return ONLY valid JSON:
{
  "confidence_tier": "verified_pin" | "neighborhood_radius" | "regional_candidates",
  "spot_name": "Concise human-readable spot or area name",
  "city": "City or nearest town",
  "region": "State/province/region",
  "country": "Country",
  "radius_meters": 65,
  "osm_match_index": 0,
  "fallback_lat": 37.9715,
  "fallback_lng": 23.7257,
  "deduction_summary": "2-3 sentence crisp explanation of how the visual clues + grounding locked this tier.",
  "candidates": [
    {
      "rank": 1,
      "name": "Candidate spot or region",
      "city": "City",
      "region": "Region",
      "country": "Country",
      "osm_match_index": 0,
      "fallback_lat": 37.9715,
      "fallback_lng": 23.7257,
      "probability_percent": 55,
      "reasoning": "Why this region/spot matches"
    }
  ]
}`;

export async function runPass3Synthesis(params: {
  baseURL: string;
  apiKey: string;
  mode: ScanMode;
  modelOverride?: string | null;
  extraction: Pass1Extraction;
  searchSources: SearchSource[];
  osmPlaces: OsmPlace[];
  modelUsedInPass1: string;
  fallbackUsed: boolean;
}): Promise<LocateResult> {
  const defaultSynthModel =
    params.mode === "deep" ? MODELS.balanced : MODELS.fast;
  const synthModel = sanitizeModelForProvider(
    params.modelOverride,
    params.baseURL,
    defaultSynthModel
  );

  const payload = {
    scene_summary: params.extraction.scene_summary,
    specificity_assessment: params.extraction.specificity_assessment,
    clues: params.extraction.clues,
    initial_candidates: params.extraction.initial_candidates,
    web_search_results: params.searchSources.slice(0, 6),
    osm_places: params.osmPlaces.slice(0, 10).map((p) => ({
      index: p.index,
      query: p.query,
      display_name: p.display_name,
      lat: p.lat,
      lng: p.lng,
      type: p.type,
      city: p.city,
      region: p.region,
      country: p.country,
    })),
  };

  let synth: Pass3Synthesis;
  try {
    const raw = await callChatCompletion({
      baseURL: params.baseURL,
      apiKey: params.apiKey,
      model: synthModel,
      messages: [
        { role: "system", content: PASS3_SYSTEM_PROMPT },
        { role: "user", content: JSON.stringify(payload) },
      ],
      temperature: 0.1,
      maxTokens: 1200,
    });
    synth = extractJsonObject<Pass3Synthesis>(raw);
    if (
      synth.confidence_tier !== "verified_pin" &&
      synth.confidence_tier !== "neighborhood_radius" &&
      synth.confidence_tier !== "regional_candidates"
    ) {
      throw new Error("Missing confidence_tier in Pass 3 output.");
    }
  } catch (err) {
    if (err instanceof PaymentRequiredError) throw err;
    // Graceful deterministic synthesis fallback from OSM + Pass 1
    const topOsm = params.osmPlaces[0];
    const topCand = params.extraction.initial_candidates[0];
    const tier: ConfidenceTier =
      params.extraction.specificity_assessment === "landmark_or_signage" &&
      topOsm
        ? "verified_pin"
        : params.extraction.specificity_assessment === "city_or_district"
          ? "neighborhood_radius"
          : "regional_candidates";

    synth = {
      confidence_tier: tier,
      spot_name: topCand?.name || topOsm?.display_name || "Candidate Region",
      city: topCand?.city || topOsm?.city || "",
      region: topCand?.region || topOsm?.region || "",
      country: topCand?.country || topOsm?.country || "",
      radius_meters:
        tier === "verified_pin" ? 75 : tier === "neighborhood_radius" ? 5000 : 35000,
      osm_match_index: topOsm ? 0 : null,
      fallback_lat: topCand?.approx_lat ?? null,
      fallback_lng: topCand?.approx_lng ?? null,
      deduction_summary: params.extraction.scene_summary,
      candidates: params.extraction.initial_candidates.map((c, idx) => ({
        rank: (idx + 1) as 1 | 2 | 3,
        name: c.name,
        city: c.city,
        region: c.region,
        country: c.country,
        osm_match_index: params.osmPlaces[idx] ? idx : null,
        fallback_lat: c.approx_lat ?? null,
        fallback_lng: c.approx_lng ?? null,
        probability_percent: c.probability_percent,
        reasoning: c.reasoning,
      })),
    };
  }

  const pickOsm = (idx: number | null | undefined): OsmPlace | null => {
    if (typeof idx !== "number" || idx < 0 || idx >= params.osmPlaces.length) {
      return null;
    }
    return params.osmPlaces[idx] ?? null;
  };

  // Only a place the synthesis pass actually referenced counts as grounding.
  // Blindly taking osmPlaces[0] produced false street-level pins.
  const primaryOsm = pickOsm(synth.osm_match_index);
  const pass1Top = params.extraction.initial_candidates[0];

  let lat = Number.NaN;
  let lng = Number.NaN;

  if (primaryOsm && isValidCoord(primaryOsm.lat, primaryOsm.lng)) {
    lat = primaryOsm.lat;
    lng = primaryOsm.lng;
  } else if (isValidCoord(synth.fallback_lat, synth.fallback_lng)) {
    lat = synth.fallback_lat!;
    lng = synth.fallback_lng!;
  } else if (isValidCoord(pass1Top?.approx_lat, pass1Top?.approx_lng)) {
    lat = pass1Top!.approx_lat!;
    lng = pass1Top!.approx_lng!;
  }

  let tier: ConfidenceTier = synth.confidence_tier;
  if (
    tier !== "verified_pin" &&
    tier !== "neighborhood_radius" &&
    tier !== "regional_candidates"
  ) {
    tier = "regional_candidates";
  }

  // Enforce honest tier radius bounds
  let radiusMeters = Number(synth.radius_meters) || 5000;
  if (tier === "verified_pin") {
    const osmKind = primaryOsm ? classifyOsmPlace(primaryOsm) : null;
    if (
      (osmKind && osmKind !== "poi") ||
      (!primaryOsm && params.searchSources.length === 0)
    ) {
      // A country/state centroid or an unverified model guess is not a pin.
      tier = "neighborhood_radius";
      radiusMeters = 4500;
    } else {
      radiusMeters = Math.min(95, Math.max(25, radiusMeters));
    }
  } else if (tier === "neighborhood_radius") {
    radiusMeters = Math.min(15000, Math.max(2000, radiusMeters));
  } else {
    radiusMeters = Math.max(15000, radiusMeters);
  }

  const candidates: CandidateLocation[] = (synth.candidates ?? [])
    .slice(0, 3)
    .map((c, idx) => {
      const osm = pickOsm(c.osm_match_index);
      const p1Cand = params.extraction.initial_candidates[idx];

      let cLat = Number.NaN;
      let cLng = Number.NaN;
      if (osm && isValidCoord(osm.lat, osm.lng)) {
        cLat = osm.lat;
        cLng = osm.lng;
      } else if (isValidCoord(c.fallback_lat, c.fallback_lng)) {
        cLat = c.fallback_lat!;
        cLng = c.fallback_lng!;
      } else if (isValidCoord(p1Cand?.approx_lat, p1Cand?.approx_lng)) {
        cLat = p1Cand!.approx_lat!;
        cLng = p1Cand!.approx_lng!;
      } else if (isValidCoord(lat, lng)) {
        cLat = lat;
        cLng = lng;
      }

      return {
        rank: ((idx + 1) as 1 | 2 | 3),
        name: c.name || `Candidate #${idx + 1}`,
        city: c.city || "",
        region: c.region || "",
        country: c.country || "",
        lat: cLat,
        lng: cLng,
        probability_percent: Math.max(
          1,
          Math.min(100, Math.round(Number(c.probability_percent) || 33))
        ),
        reasoning: c.reasoning || "",
        osm_verified: Boolean(osm),
        osm_display_name: osm?.display_name,
      };
    });

  if (!isValidCoord(lat, lng)) {
    const validCand = candidates.find((c) => isValidCoord(c.lat, c.lng));
    if (validCand) {
      lat = validCand.lat;
      lng = validCand.lng;
    }
  }

  return {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    source: "ai_vision",
    mode: params.mode,
    status: "located",
    confidence_tier: tier,
    spot_name: synth.spot_name || primaryOsm?.display_name || "Identified Spot",
    city: synth.city || primaryOsm?.city || "",
    region: synth.region || primaryOsm?.region || "",
    country: synth.country || primaryOsm?.country || "",
    lat: isValidCoord(lat, lng) ? lat : 0,
    lng: isValidCoord(lat, lng) ? lng : 0,
    radius_meters: radiusMeters,
    scene_summary: params.extraction.scene_summary,
    deduction_summary:
      synth.deduction_summary || params.extraction.scene_summary,
    clues: params.extraction.clues,
    candidates,
    search_sources: params.searchSources,
    osm_verified: Boolean(primaryOsm),
    model_used: params.modelUsedInPass1,
    fallback_used: params.fallbackUsed,
  };
}
