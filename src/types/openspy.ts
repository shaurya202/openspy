export type ScanMode = "quick" | "deep";

export type ConfidenceTier =
  | "verified_pin"
  | "neighborhood_radius"
  | "regional_candidates";

export type ClueCategory =
  | "Signage & Script"
  | "Architecture"
  | "Road & Transit"
  | "Utility & Poles"
  | "Vegetation & Biome"
  | "Sun & Shadow"
  | "Topography & Coast";

export interface VisualClue {
  category: ClueCategory | string;
  observation: string;
  geographic_signal: string;
  confidence: "high" | "medium" | "low";
}

export interface CandidateLocation {
  rank: 1 | 2 | 3;
  name: string;
  city: string;
  region: string;
  country: string;
  lat: number;
  lng: number;
  probability_percent: number;
  reasoning: string;
  osm_verified: boolean;
  osm_display_name?: string;
}

export interface SearchSource {
  title: string;
  url: string;
  snippet: string;
  site: string;
}

export interface ExifMetadata {
  hasGps: boolean;
  lat?: number;
  lng?: number;
  altitude?: number;
  cameraMake?: string;
  cameraModel?: string;
  takenAt?: string;
  headingDeg?: number;
}

export interface PrivacyReport {
  facesDetected: number;
  facesBlurred: boolean;
  faceDetectorAvailable: boolean;
  originalWidth: number;
  originalHeight: number;
  processedWidth: number;
  processedHeight: number;
  payloadBytes: number;
  sourceKind: "image" | "video_frame" | "clipboard";
}

export interface LocateResult {
  id: string;
  createdAt: number;
  source: "exif" | "ai_vision" | "deterministic";
  mode: ScanMode;
  status: "located" | "refused_private";
  refusal_reason?: string;
  confidence_tier: ConfidenceTier;
  spot_name: string;
  city: string;
  region: string;
  country: string;
  lat: number;
  lng: number;
  radius_meters: number;
  scene_summary: string;
  deduction_summary: string;
  clues: VisualClue[];
  candidates: CandidateLocation[];
  search_sources: SearchSource[];
  osm_verified: boolean;
  model_used: string;
  fallback_used?: boolean;
  exif?: ExifMetadata;
}

export type LocateStreamEvent =
  | { type: "step"; step: string; detail?: string; clue?: VisualClue }
  | { type: "result"; result: LocateResult }
  | { type: "payment_required"; message: string; top_up_url: string | null }
  | { type: "error"; message: string };

export interface PublikWalletSummary {
  connected: boolean;
  mode: "publik_cookie" | "publik_env" | "own_key" | "unauthenticated";
  handle: string | null;
  planLabel: string | null;
  planKind: "none" | "plan" | "pack";
  used_percent: number | null;
  remaining_percent: number | null;
  prepaid_remaining_percent: number | null;
  resets_at: string | null;
  ai_providers: string[];
  top_up_url: string | null;
  telemetryEnabled: boolean;
  hasCustomKey: boolean;
  customBaseUrl: string | null;
  customModel: string | null;
}

export interface PublikGateStatus {
  authenticated: boolean;
  state:
    | "initializing"
    | "claimed"
    | "sign_in"
    | "unreachable"
    | "needs_setup"
    | "own_key"
    | "env_key";
  claimUrl: string | null;
  /** publik's sign-in in a frame over the page (embed.js); set while state is "sign_in". */
  embedUrl?: string | null;
  hasAppToken: boolean;
  message?: string;
  wallet: PublikWalletSummary;
}

export interface PublikModelInfo {
  id: string;
  owned_by?: string;
  available?: boolean;
  isTier?: boolean;
}

export interface ScanHistoryItem {
  id: string;
  createdAt: number;
  thumbnailDataUrl: string;
  result: LocateResult;
}
