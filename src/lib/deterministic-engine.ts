import type {
  CandidateLocation,
  ConfidenceTier,
  LocateResult,
  ScanMode,
  VisualClue,
} from "@/types/openspy";
import { isValidCoord } from "@/lib/geo-utils";

/**
 * Deterministic geolocation helpers: on-device OCR text is ranked, matched
 * against OpenStreetMap results, and turned into a confidence-tiered result
 * without any language model. Pure functions so they can be tested offline.
 */

export interface PlaceLike {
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

export interface SignMatch {
  line: string;
  place: PlaceLike;
  score: number;
}

export type PlaceKind = "poi" | "locality" | "region";

const MAX_SIGN_LINES = 2;

// Category nouns carry no identity on their own ("PHARMACY" could be anywhere).
const GENERIC_SIGN_WORDS = new Set([
  "open",
  "closed",
  "welcome",
  "entrance",
  "enter",
  "exit",
  "push",
  "pull",
  "hours",
  "sale",
  "free",
  "wifi",
  "toilet",
  "toilets",
  "restroom",
  "parking",
  "pharmacy",
  "restaurant",
  "cafe",
  "coffee",
  "hotel",
  "hostel",
  "bank",
  "market",
  "supermarket",
  "bar",
  "pub",
  "pizza",
  "bakery",
  "museum",
  "station",
  "airport",
  "beach",
  "park",
  "church",
  "shop",
  "store",
  "street",
  "road",
  "menu",
  "order",
  "cash",
  "card",
  "atm",
  "info",
  "information",
  "ticket",
  "tickets",
  "office",
  "danger",
  "private",
  "public",
  "photo",
  "video",
  "food",
  "drink",
  "drinks",
  "breakfast",
  "lunch",
  "dinner",
  "brunch",
  "tapas",
  "grill",
  "kitchen",
  "terrace",
  "garden",
  "view",
  "views",
  "tour",
  "tours",
  "guide",
  "rental",
  "rentals",
  "service",
  "services",
  "quality",
  "best",
  "new",
  "old",
  "city",
  "town",
  "center",
  "centre",
  "north",
  "south",
  "east",
  "west",
  "taverna",
  "trattoria",
  "bistro",
  "the",
  "and",
  "for",
  "are",
  "but",
  "not",
  "you",
  "all",
  "can",
  "was",
  "one",
  "our",
  "out",
  "day",
  "get",
  "has",
  "her",
  "him",
  "his",
  "how",
  "man",
  "its",
  "let",
  "put",
  "say",
  "she",
  "too",
  "use",
  "see",
  "way",
  "who",
  "did",
  "now",
  "eat",
  "from",
  "with",
  "this",
  "that",
  "have",
  "will",
  "your",
  "they",
  "been",
  "some",
  "what",
  "when",
  "make",
  "like",
  "time",
  "just",
  "know",
  "take",
  "into",
  "good",
  "them",
  "than",
  "look",
  "only",
  "come",
  "over",
  "also",
  "back",
  "work",
  "well",
  "even",
  "want",
  "give",
  "most",
]);

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 3);
}

function distinctiveTokens(value: string): string[] {
  return tokenize(value).filter(
    (token) => !GENERIC_SIGN_WORDS.has(token) && !/^\d+$/.test(token)
  );
}

/**
 * Picks the sign lines most likely to name a real place: distinctive words,
 * street numbers, diacritics and uppercase storefront text rank higher.
 * Generic single nouns ("PHARMACY", "OPEN") are dropped.
 */
export function rankSignLines(raw: string): string[] {
  const seen = new Set<string>();
  const scored: Array<{ line: string; score: number }> = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine
      .replace(/\s+/g, " ")
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
      .trim();

    if (line.length < 3 || line.length > 60) continue;
    if (/[=%~^\\|<>]/.test(line)) continue;

    const letters = line.match(/\p{L}/gu) ?? [];
    if (letters.length < 3 || letters.length / line.length < 0.45) continue;
    if (new Set(letters.map((c) => c.toLowerCase())).size < 3) continue;

    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const words = tokenize(line);
    const distinctive = distinctiveTokens(line);
    if (distinctive.length === 0) continue;
    if (distinctive.length === 1 && distinctive[0]!.length < 4) continue;

    let score = Math.min(3, distinctive.length) * 2;
    if (/\d/.test(line)) score += 2;
    if (/[^\x00-\x7F]/.test(line)) score += 1;
    if (/[A-Z]{2,}/.test(line)) score += 1;
    if (words.length === 1) score -= 2;
    score += Math.min(2, Math.floor(line.length / 12));

    scored.push({ line, score });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SIGN_LINES)
    .map((entry) => entry.line);
}

export function classifyOsmPlace(place: PlaceLike): PlaceKind {
  if (place.className === "boundary") return "region";
  if (place.className === "place") {
    return [
      "city",
      "town",
      "village",
      "hamlet",
      "suburb",
      "neighbourhood",
      "quarter",
      "borough",
    ].includes(place.type)
      ? "locality"
      : "region";
  }
  return "poi";
}

/**
 * Fraction of the distinctive sign words that also appear in the OSM place
 * name/address. Fuzzy for words of 5+ characters to survive transliteration.
 */
export function signMatchScore(line: string, place: PlaceLike): number {
  const query = distinctiveTokens(line);
  if (query.length === 0) return 0;

  const haystack = tokenize(
    [place.display_name, place.city, place.region, place.country]
      .filter(Boolean)
      .join(" ")
  );

  let matched = 0;
  for (const token of query) {
    if (haystack.includes(token)) {
      matched += 1;
      continue;
    }
    if (
      token.length >= 5 &&
      haystack.some(
        (word) =>
          word.length >= 5 && (word.includes(token) || token.includes(word))
      )
    ) {
      matched += 1;
    }
  }
  return matched / query.length;
}

function radiusFromBoundingBox(
  box?: [number, number, number, number]
): number | null {
  if (!box) return null;
  const [south, north, west, east] = box;
  if (![south, north, west, east].every(Number.isFinite)) return null;
  const latMeters = (north - south) * 111_320;
  const lngMeters =
    (east - west) *
    111_320 *
    Math.cos((((south + north) / 2) * Math.PI) / 180);
  const radius = Math.sqrt(latMeters ** 2 + lngMeters ** 2) / 2;
  if (!Number.isFinite(radius) || radius <= 0) return null;
  return Math.max(2000, Math.min(15000, Math.round(radius)));
}

function kindRank(kind: PlaceKind): number {
  return kind === "poi" ? 2 : kind === "locality" ? 1 : 0;
}

/**
 * Builds a LocateResult from OCR-to-OSM matches. Never returns a street-level
 * pin for a single-word sign or a country/state centroid.
 */
export function buildDeterministicResult(params: {
  matches: SignMatch[];
  mode: ScanMode;
}): LocateResult | null {
  const deduped = new Map<string, SignMatch>();

  for (const match of params.matches) {
    if (!isValidCoord(match.place.lat, match.place.lng)) continue;
    if (match.score <= 0) continue;
    const key = `${match.place.lat.toFixed(4)}|${match.place.lng.toFixed(4)}`;
    const previous = deduped.get(key);
    if (!previous || match.score > previous.score) {
      deduped.set(key, match);
    }
  }

  const ranked = [...deduped.values()].sort(
    (a, b) =>
      b.score - a.score ||
      kindRank(classifyOsmPlace(b.place)) - kindRank(classifyOsmPlace(a.place))
  );

  const best = ranked[0];
  if (!best || best.score < 0.65) return null;

  const bestKind = classifyOsmPlace(best.place);
  const wordCount = tokenize(best.line).length;
  const hasNumber = /\d/.test(best.line);

  let tier: ConfidenceTier;
  if (bestKind === "poi" && best.score >= 0.6 && (wordCount >= 2 || hasNumber)) {
    tier = "verified_pin";
  } else if (bestKind === "poi" || bestKind === "locality") {
    tier = "neighborhood_radius";
  } else {
    tier = "regional_candidates";
  }

  const firstSegment = best.place.display_name.split(",")[0]?.trim();
  const spotName = firstSegment || "OpenStreetMap Match";
  const city =
    best.place.city ||
    (bestKind === "locality" ? firstSegment ?? "" : "");

  const radiusMeters =
    tier === "verified_pin"
      ? 60
      : tier === "neighborhood_radius"
        ? radiusFromBoundingBox(best.place.boundingbox) ?? 5000
        : 35000;

  let candidates: CandidateLocation[] = [];
  if (tier === "regional_candidates") {
    const group = ranked.slice(0, 3);
    const total = group.reduce((sum, match) => sum + match.score, 0) || 1;
    let assigned = 0;
    candidates = group.map((match, index) => {
      const percent =
        index === group.length - 1
          ? Math.max(1, 100 - assigned)
          : Math.max(1, Math.round((match.score / total) * 100));
      assigned += percent;
      return {
        rank: (index + 1) as 1 | 2 | 3,
        name:
          match.place.display_name.split(",")[0]?.trim() || "Candidate region",
        city: match.place.city || "",
        region: match.place.region || "",
        country: match.place.country || "",
        lat: match.place.lat,
        lng: match.place.lng,
        probability_percent: percent,
        reasoning: `Sign text "${match.line}" matched ${match.place.display_name}.`,
        osm_verified: true,
        osm_display_name: match.place.display_name,
      };
    });
  }

  const clues: VisualClue[] = ranked.slice(0, 3).map((match) => ({
    category: "Signage & Script",
    observation: `On-device OCR read "${match.line}".`,
    geographic_signal: `OpenStreetMap: ${match.place.display_name}`,
    confidence:
      match.score >= 0.8 ? "high" : match.score >= 0.6 ? "medium" : "low",
  }));

  return {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    source: "deterministic",
    mode: params.mode,
    status: "located",
    confidence_tier: tier,
    spot_name: spotName,
    city,
    region: best.place.region || "",
    country: best.place.country || "",
    lat: best.place.lat,
    lng: best.place.lng,
    radius_meters: radiusMeters,
    scene_summary: `On-device sign reading matched ${best.place.display_name} in OpenStreetMap.`,
    deduction_summary: `Read "${best.line}" from the image on your device and matched it to ${best.place.display_name} in OpenStreetMap. Coordinates come from OSM, not from a language model.`,
    clues,
    candidates,
    search_sources: [],
    osm_verified: true,
    model_used: "on-device OCR + OSM",
    fallback_used: false,
  };
}
