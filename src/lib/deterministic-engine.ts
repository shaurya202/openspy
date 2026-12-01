import type {
  CandidateLocation,
  ConfidenceTier,
  LocateResult,
  ScanMode,
  VisualClue,
} from "@/types/openspy";
import { haversineMeters, isValidCoord } from "@/lib/geo-utils";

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
  /** Distance printed on the sign, when the line is a "Place 12 km" marker. */
  distanceMeters?: number | null;
}

export interface SignQuery {
  query: string;
  original: string;
  distanceMeters: number | null;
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

const PLACE_FILLER = new Set([
  ...GENERIC_SIGN_WORDS,
  "lake",
  "lakes",
  "river",
  "mountain",
  "mount",
  "peak",
  "park",
  "lookout",
  "viewpoint",
  "bay",
  "beach",
  "island",
  "falls",
  "creek",
  "road",
  "street",
  "highway",
  "national",
  "provincial",
  "trail",
  "valley",
  "point",
  "hill",
  "hills",
  "range",
  "pass",
  "glacier",
  "forest",
  "km",
  "kms",
  "mi",
  "mile",
  "miles",
]);

function distinctiveTokens(value: string): string[] {
  return tokenize(value).filter(
    (token) => !GENERIC_SIGN_WORDS.has(token) && !/^\d+$/.test(token)
  );
}

/**
 * "Banff 12 km" and the OCR truncation "Lake Louise 58 k" both name a place.
 * The number is how far away the place is, not part of its name.
 */
export function parseSignLine(rawLine: string): SignQuery | null {
  const original = rawLine.replace(/\s+/g, " ").trim();
  if (!original) return null;

  let distanceMeters: number | null = null;
  const stripped = original.replace(
    /\b(\d+(?:[.,]\d+)?)\s*(kilometers?|kms|km|miles?|mi|meters?|m|k)\b/gi,
    (full, num: string, unit: string) => {
      const value = Number(num.replace(",", "."));
      const u = unit.toLowerCase();
      let meters = value * 1000;
      if (u === "m" || u.startsWith("meter")) meters = value;
      if (u === "mi" || u.startsWith("mile")) meters = value * 1609.344;
      if (Number.isFinite(meters) && meters > 0 && meters < 2_000_000) {
        distanceMeters =
          distanceMeters === null ? meters : Math.min(distanceMeters, meters);
      }
      return " ";
    }
  );

  const query = stripped
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .trim();
  if (query.length < 3) return null;
  return { query, original, distanceMeters };
}

export function extractSignQueries(raw: string): SignQuery[] {
  const seen = new Set<string>();
  const scored: Array<{ query: SignQuery; score: number }> = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const parsed = parseSignLine(rawLine);
    if (!parsed) continue;
    const line = parsed.query;
    if (line.length > 60) continue;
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
    if (/[^\x00-\x7F]/.test(line)) score += 1;
    if (/[A-Z]{2,}/.test(line)) score += 1;
    if (words.length === 1) score -= 1;
    score += Math.min(2, Math.floor(line.length / 12));
    scored.push({ query: parsed, score });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SIGN_LINES)
    .map((entry) => entry.query);
}

/**
 * Picks the sign lines most likely to name a real place: distinctive words,
 * street numbers, diacritics and uppercase storefront text rank higher.
 * Generic single nouns ("PHARMACY", "OPEN") are dropped.
 */
export function rankSignLines(raw: string): string[] {
  return extractSignQueries(raw).map((entry) => entry.query);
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
function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j < prev.length; j++) prev[j] = curr[j]!;
  }
  return prev[b.length]!;
}

function tokensClose(queryToken: string, nameToken: string): boolean {
  if (queryToken === nameToken) return true;
  if (queryToken.length < 5 || nameToken.length < 5) return false;
  if (Math.abs(queryToken.length - nameToken.length) > 1) return false;
  return editDistance(queryToken, nameToken) <= 1;
}

function primaryName(place: PlaceLike): string {
  return place.display_name.split(",")[0]?.trim() || place.display_name;
}

/**
 * Scores a sign against the place's own name, not its whole address.
 * An extra proper noun ("Marie" in "Marie Louise Lake") is a different place.
 */
export function signMatchScore(line: string, place: PlaceLike): number {
  const normalized = parseSignLine(line)?.query ?? line;
  const query = distinctiveTokens(normalized);
  if (query.length === 0) return 0;

  const nameTokens = tokenize(primaryName(place));
  if (nameTokens.length === 0) return 0;

  let matched = 0;
  for (const token of query) {
    if (nameTokens.some((word) => tokensClose(token, word))) matched += 1;
  }
  if (matched === 0) return 0;

  let score = matched / query.length;
  const extras = nameTokens.filter(
    (word) =>
      !PLACE_FILLER.has(word) && !query.some((token) => tokensClose(token, word))
  );
  if (extras.length > 0) score *= 0.4;
  return score;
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
const CLUSTER_METERS = 180_000;

function clusterMatches(matches: SignMatch[]): SignMatch[][] {
  const unused = [...matches];
  const clusters: SignMatch[][] = [];
  while (unused.length > 0) {
    const seed = unused.shift()!;
    const cluster = [seed];
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = unused.length - 1; i >= 0; i--) {
        const cand = unused[i]!;
        const near = cluster.some(
          (member) =>
            haversineMeters(
              member.place.lat,
              member.place.lng,
              cand.place.lat,
              cand.place.lng
            ) <= CLUSTER_METERS
        );
        if (!near) continue;
        cluster.push(cand);
        unused.splice(i, 1);
        grew = true;
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

function clusterSpread(cluster: SignMatch[]): number {
  let spread = 0;
  for (const a of cluster) {
    for (const b of cluster) {
      spread = Math.max(
        spread,
        haversineMeters(a.place.lat, a.place.lng, b.place.lat, b.place.lng)
      );
    }
  }
  return spread;
}

function placeLabel(place: PlaceLike): string {
  return place.display_name.split(",")[0]?.trim() || "OpenStreetMap Match";
}

/**
 * Builds a LocateResult from OCR-to-OSM matches. A distance sign is an area,
 * not a street-level pin. Clues that sit in a different region are dropped.
 */
export function buildDeterministicResult(params: {
  matches: SignMatch[];
  mode: ScanMode;
}): LocateResult | null {
  const deduped = new Map<string, SignMatch>();

  for (const match of params.matches) {
    if (!isValidCoord(match.place.lat, match.place.lng)) continue;
    if (match.score < 0.72) continue;
    const key = `${match.place.lat.toFixed(3)}|${match.place.lng.toFixed(3)}|${match.line.toLowerCase()}`;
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
  if (ranked.length === 0) return null;

  const clusters = clusterMatches(ranked).sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    const score = (group: SignMatch[]) =>
      Math.max(...group.map((match) => match.score));
    return score(b) - score(a);
  });
  const cluster = clusters[0];
  if (!cluster || cluster.length === 0) return null;

  const withDistance = cluster.filter(
    (match) => (match.distanceMeters ?? 0) >= 500
  );
  const center =
    withDistance.sort(
      (a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity)
    )[0] ??
    [...cluster].sort((a, b) => b.score - a.score)[0];
  if (!center) return null;

  const spread = clusterSpread(cluster);
  const bestKind = classifyOsmPlace(center.place);
  const wordCount = tokenize(center.line).length;
  const minDistance = withDistance.reduce<number | null>((min, match) => {
    const meters = match.distanceMeters ?? null;
    if (meters === null) return min;
    return min === null ? meters : Math.min(min, meters);
  }, null);
  const namesAgree =
    center.score >= 0.92 &&
    wordCount >= 2 &&
    bestKind === "poi" &&
    minDistance === null &&
    spread < 2_500;

  let tier: ConfidenceTier;
  if (namesAgree) {
    tier = "verified_pin";
  } else if (bestKind === "region" && cluster.length === 1) {
    tier = "regional_candidates";
  } else {
    tier = "neighborhood_radius";
  }

  const labels = [
    ...new Set(
      [...cluster]
        .sort((a, b) => b.score - a.score)
        .map((match) => placeLabel(match.place))
        .filter(Boolean)
    ),
  ];
  const spotName =
    labels.length > 1 ? labels.slice(0, 2).join(" · ") : labels[0] || placeLabel(center.place);

  let radiusMeters =
    tier === "verified_pin"
      ? 60
      : tier === "neighborhood_radius"
        ? radiusFromBoundingBox(center.place.boundingbox) ?? 8_000
        : 35_000;
  if (minDistance !== null) {
    radiusMeters = Math.max(radiusMeters, Math.round(minDistance));
  }
  if (spread > 1_000 && tier !== "verified_pin") {
    radiusMeters = Math.max(radiusMeters, Math.round(spread / 2));
  }
  radiusMeters = Math.min(tier === "verified_pin" ? 100 : 40_000, radiusMeters);

  let candidates: CandidateLocation[] = [];
  if (tier === "regional_candidates") {
    const group = cluster.slice(0, 3);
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
        name: placeLabel(match.place),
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

  const seenClues = new Set<string>();
  const clueMatches = [...cluster]
    .sort((a, b) => b.score - a.score)
    .filter((match) => {
      const key = placeLabel(match.place).toLowerCase();
      if (seenClues.has(key)) return false;
      seenClues.add(key);
      return true;
    })
    .slice(0, 3);

  const clues: VisualClue[] = clueMatches.map((match) => {
    const distanceNote =
      (match.distanceMeters ?? 0) >= 500
        ? ` The sign says this place is about ${Math.round((match.distanceMeters ?? 0) / 1000)} km away.`
        : "";
    const confidence =
      (match.distanceMeters ?? 0) >= 500
        ? match.score >= 0.8
          ? "medium"
          : "low"
        : match.score >= 0.92
          ? "high"
          : match.score >= 0.8
            ? "medium"
            : "low";
    return {
      category: "Signage & Script",
      observation: `On-device OCR read "${match.line}".${distanceNote}`,
      geographic_signal: `OpenStreetMap: ${match.place.display_name}`,
      confidence,
    };
  });

  const distanceSentence =
    minDistance !== null
      ? ` The nearest named place is about ${Math.round(minDistance / 1000)} km away, so this is an area rather than a verified pin.`
      : "";

  return {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    source: "deterministic",
    mode: params.mode,
    status: "located",
    confidence_tier: tier,
    spot_name: spotName,
    city: center.place.city || "",
    region: center.place.region || "",
    country: center.place.country || "",
    lat: center.place.lat,
    lng: center.place.lng,
    radius_meters: radiusMeters,
    scene_summary: `On-device sign reading points to ${spotName}.`,
    deduction_summary: `Read ${cluster
      .map((match) => `"${match.line}"`)
      .join(" and ")} on the device and kept the OpenStreetMap places that sit in the same region.${distanceSentence} Coordinates come from OSM, not from a language model.`,
    clues,
    candidates,
    search_sources: [],
    osm_verified: true,
    model_used: "on-device OCR + OSM",
    fallback_used: false,
  };
}
