import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
  PublikGateStatus,
  PublikModelInfo,
  PublikWalletSummary,
} from "@/types/openspy";
import { embedUrlFor } from "@/lib/signin-navigation";

export const APP_SLUG = "openspy";
export const APP_VERSION = "0.1.0";
export const USES_AI = true;

export const ORIGIN =
  process.env.PUBLIK_ORIGIN?.trim() || "https://publikhq.com";
export const DEFAULT_BASE_URL =
  process.env.PUBLIK_API_BASE_URL?.trim() || `${ORIGIN}/api/v1`;

export const MODELS = {
  fast: "publik-fast",
  balanced: "publik-balanced",
  smart: "publik-smart",
} as const;

const PUBLIK_TIER_MODELS = new Set<string>([
  MODELS.fast,
  MODELS.balanced,
  MODELS.smart,
]);

export function isPublikUrl(baseURL: string): boolean {
  return baseURL.toLowerCase().includes("publikhq.com");
}

export function isValidPublikModelId(modelId: string): boolean {
  const trimmed = modelId.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (PUBLIK_TIER_MODELS.has(trimmed)) return true;
  return /^[^\s/]+\/[^\s/]+(?:\/[^\s/]+)*$/.test(trimmed);
}

export function sanitizeModelForProvider(
  modelId: string | null | undefined,
  baseURL: string,
  fallbackModel: string
): string {
  const trimmed = modelId?.trim() ?? "";
  if (!trimmed) return fallbackModel;
  if (isPublikUrl(baseURL)) {
    return isValidPublikModelId(trimmed) ? trimmed : fallbackModel;
  }
  return /\s/.test(trimmed) ? fallbackModel : trimmed;
}

export const PUBLIK_CRED_COOKIE = "publik_cred";
export const OWN_CRED_COOKIE = "openspy_own_cred";

const TELEMETRY_INTERVAL_MS = 30 * 60 * 1000;

export interface PublikCookieCredential {
  key: string;
  base_url: string;
  install_id: string;
  claim_url: string | null;
  choice: "publik" | "own_key" | null;
  claimed: boolean;
  seen_at: number;
  event_at: number;
  usage: boolean;
}

export interface OwnCookieCredential {
  apiKey: string;
  baseURL: string;
  modelOverride?: string | null;
}

export type ResolvedProvider =
  | {
      kind: "own";
      apiKey: string;
      baseURL: string;
      modelOverride?: string | null;
      isPublikHosted: boolean;
    }
  | {
      kind: "publik";
      apiKey: string;
      baseURL: string;
      installId: string;
      source: "cookie" | "env";
      modelOverride?: string | null;
    }
  | {
      kind: "needs_sign_in";
    };

export interface CookieStoreLike {
  get(name: string): { value: string } | undefined;
}

/**
 * Runtime env read. Bracket access stays a real `process.env` lookup so a
 * Vercel value (including a Sensitive one that exists only at runtime) is
 * not missed because a build-time empty string was inlined.
 */
function readEnv(name: string): string {
  const value = process.env[name];
  if (typeof value !== "string") return "";
  return value
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .trim();
}

/**
 * Accepts a `pat_` app token pasted with quotes, a Bearer prefix, or
 * surrounding whitespace. A `pk_` key is not an app token.
 */
export function normalizeAppToken(raw: string | undefined | null): string {
  if (!raw) return "";
  const match = raw.match(/pat_[A-Za-z0-9_]+/);
  return match?.[0] ?? "";
}

function readTokenFile(): { raw: string; found: boolean } {
  // `publik-app-token.txt` is a literal so the file tracer can see it.
  const candidates = [join(process.cwd(), "publik-app-token.txt")];
  let dir = process.cwd();
  for (;;) {
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
    candidates.push(join(dir, "publik-app-token.txt"));
  }

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      return { raw: readFileSync(candidate, "utf8"), found: true };
    } catch {
      return { raw: "", found: true };
    }
  }
  return { raw: "", found: false };
}

export interface AppTokenRead {
  token: string;
  /** A value was present in the env or the token file, but it is not a pat_ token. */
  rejectedNonPat: boolean;
  fileFound: boolean;
}

/**
 * Reads the app token from `PUBLIK_APP_TOKEN` or `publik-app-token.txt`
 * in the project directory or nearest ancestor.
 */
export function readAppToken(): AppTokenRead {
  const envRaw = readEnv("PUBLIK_APP_TOKEN");
  const envToken = normalizeAppToken(envRaw);
  if (envToken) {
    return { token: envToken, rejectedNonPat: false, fileFound: false };
  }

  const file = readTokenFile();
  const fileToken = normalizeAppToken(file.raw);
  if (fileToken) {
    return { token: fileToken, rejectedNonPat: false, fileFound: true };
  }

  const rejectedNonPat = Boolean(envRaw.trim() || file.raw.trim());
  return { token: "", rejectedNonPat, fileFound: file.found };
}

export function getAppToken(): string {
  return readAppToken().token;
}

export function appTokenSetupMessage(read: AppTokenRead = readAppToken()): string {
  if (read.rejectedNonPat) {
    return "PUBLIK_APP_TOKEN is set on the server, but it is not a pat_ app token. Use the openspy listing token from https://publikhq.com/developers, then redeploy.";
  }
  return "Missing publik-app-token.txt or PUBLIK_APP_TOKEN on server. Set PUBLIK_APP_TOKEN (a pat_ token) for Production on the Vercel project, then redeploy.";
}

export function parsePublikCredCookie(
  raw: string | undefined
): PublikCookieCredential | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PublikCookieCredential>;
    if (
      typeof parsed.key === "string" &&
      parsed.key.startsWith("pk_") &&
      typeof parsed.install_id === "string"
    ) {
      return {
        key: parsed.key,
        base_url:
          typeof parsed.base_url === "string" && parsed.base_url
            ? parsed.base_url
            : DEFAULT_BASE_URL,
        install_id: parsed.install_id,
        claim_url:
          typeof parsed.claim_url === "string" ? parsed.claim_url : null,
        choice:
          parsed.choice === "publik" || parsed.choice === "own_key"
            ? parsed.choice
            : null,
        claimed: Boolean(parsed.claimed),
        seen_at: typeof parsed.seen_at === "number" ? parsed.seen_at : 0,
        event_at: typeof parsed.event_at === "number" ? parsed.event_at : 0,
        usage: parsed.usage !== false,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function parseOwnCredCookie(
  raw: string | undefined
): OwnCookieCredential | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<OwnCookieCredential>;
    if (typeof parsed.apiKey === "string" && parsed.apiKey.trim().length > 0) {
      return {
        apiKey: parsed.apiKey.trim(),
        baseURL:
          typeof parsed.baseURL === "string" && parsed.baseURL.trim()
            ? parsed.baseURL.trim().replace(/\/+$/, "")
            : DEFAULT_BASE_URL,
        modelOverride:
          typeof parsed.modelOverride === "string" && parsed.modelOverride.trim()
            ? parsed.modelOverride.trim()
            : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function cookieOptions(maxAgeSeconds = 60 * 60 * 24 * 30) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/**
 * Resolves the active AI provider for a single request.
 * Priority:
 *  1. Visitor's custom key from Settings (`openspy_own_cred` cookie) — overrides env!
 *  2. Visitor's claimed `publik_cred` cookie (`pk_` install key)
 *  3. `process.env.PUBLIK_API_KEY` env fallback when visitor has no custom key
 */
export function resolveVisitorProvider(
  cookies: CookieStoreLike
): ResolvedProvider {
  const own = parseOwnCredCookie(cookies.get(OWN_CRED_COOKIE)?.value);
  if (own) {
    const isPublikHosted = own.baseURL.includes("publikhq.com");
    return {
      kind: "own",
      apiKey: own.apiKey,
      baseURL: own.baseURL,
      modelOverride: own.modelOverride ?? null,
      isPublikHosted,
    };
  }

  const cred = parsePublikCredCookie(cookies.get(PUBLIK_CRED_COOKIE)?.value);
  if (cred && cred.choice !== "own_key" && cred.claimed) {
    return {
      kind: "publik",
      apiKey: cred.key,
      baseURL: cred.base_url || DEFAULT_BASE_URL,
      installId: cred.install_id,
      source: "cookie",
    };
  }

  const envKey = readEnv("PUBLIK_API_KEY").trim();
  if (envKey) {
    return {
      kind: "publik",
      apiKey: envKey,
      baseURL: DEFAULT_BASE_URL,
      installId: cred?.install_id || randomUUID(),
      source: "env",
    };
  }

  return { kind: "needs_sign_in" };
}

/**
 * Provisions a fresh visitor install via `POST /api/v1/installs`.
 * Never caches keys in module scope or `/tmp`.
 */
export async function provisionVisitorInstall(): Promise<{
  credential: PublikCookieCredential | null;
  errorMessage?: string;
}> {
  const appTokenRead = readAppToken();
  const appToken = appTokenRead.token;
  if (!appToken.startsWith("pat_")) {
    return {
      credential: null,
      errorMessage: appTokenSetupMessage(appTokenRead),
    };
  }

  const installId = randomUUID();
  const res = await fetch(`${ORIGIN}/api/v1/installs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      app_token: appToken,
      app_slug: APP_SLUG,
      app_version: APP_VERSION,
      os: "web",
      install_id: installId,
      disclosure_version: 1,
      dialects: ["chat_completions"],
    }),
  });

  const body = (await res.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const key =
    typeof body.key === "string" && body.key.startsWith("pk_")
      ? body.key
      : null;

  if ((res.status === 201 || res.status === 200) && key) {
    return {
      credential: {
        key,
        base_url:
          typeof body.base_url === "string" && body.base_url
            ? body.base_url
            : DEFAULT_BASE_URL,
        install_id:
          typeof body.install_id === "string" && body.install_id
            ? body.install_id
            : installId,
        claim_url:
          typeof body.claim_url === "string" ? body.claim_url : null,
        choice: "publik",
        claimed: false,
        seen_at: 0,
        event_at: 0,
        usage: true,
      },
    };
  }

  const errObj = body.error as { message?: string } | undefined;
  return {
    credential: null,
    errorMessage:
      errObj?.message ??
      `Publik install provisioning failed (${res.status}).`,
  };
}

export interface WalletReadResult {
  status: number;
  claim_state: "anonymous" | "claimed" | null;
  claim_url: string | null;
  embed_url: string | null;
  summary: PublikWalletSummary | null;
  errorMessage: string | null;
}

/**
 * Calls `GET /api/v1/wallet` and returns sanitized usage percentages only.
 * Never exposes `*_micros`, dollar/cent balances, or `pk_` keys.
 */
export async function readWallet(
  apiKey: string,
  baseUrl = DEFAULT_BASE_URL,
  mode: PublikWalletSummary["mode"] = "publik_cookie",
  options?: {
    telemetryEnabled?: boolean;
    hasCustomKey?: boolean;
    customBaseUrl?: string | null;
    customModel?: string | null;
  }
): Promise<WalletReadResult> {
  const walletEndpoint = baseUrl.endsWith("/api/v1")
    ? `${baseUrl}/wallet`
    : `${ORIGIN}/api/v1/wallet`;

  try {
    const res = await fetch(walletEndpoint, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });

    const b = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!res.ok || !b || typeof b.claim_state !== "string") {
      const errObj = (b?.error ?? null) as { message?: string } | null;
      return {
        status: res.status,
        claim_state: null,
        claim_url: null,
        embed_url: null,
        summary: null,
        errorMessage: errObj?.message ?? null,
      };
    }

    const account = (b.account ?? null) as { handle?: string | null } | null;
    const plan = (b.plan ?? null) as {
      kind?: "none" | "plan" | "pack";
      label?: string | null;
    } | null;

    const aiProviders = Array.isArray(b.ai_providers)
      ? b.ai_providers.filter((x): x is string => typeof x === "string")
      : [];

    const summary: PublikWalletSummary = {
      connected: true,
      mode,
      handle: typeof account?.handle === "string" ? account.handle : null,
      planLabel: typeof plan?.label === "string" ? plan.label : null,
      planKind:
        plan?.kind === "plan" || plan?.kind === "pack" ? plan.kind : "none",
      used_percent:
        typeof b.used_percent === "number" ? b.used_percent : null,
      remaining_percent:
        typeof b.remaining_percent === "number" ? b.remaining_percent : null,
      prepaid_remaining_percent:
        typeof b.prepaid_remaining_percent === "number"
          ? b.prepaid_remaining_percent
          : null,
      resets_at: typeof b.resets_at === "string" ? b.resets_at : null,
      ai_providers: aiProviders,
      top_up_url: typeof b.top_up_url === "string" ? b.top_up_url : null,
      telemetryEnabled: options?.telemetryEnabled ?? true,
      hasCustomKey: options?.hasCustomKey ?? false,
      customBaseUrl: options?.customBaseUrl ?? null,
      customModel: options?.customModel ?? null,
    };

    return {
      status: res.status,
      claim_state: b.claim_state === "claimed" ? "claimed" : "anonymous",
      claim_url: typeof b.claim_url === "string" ? b.claim_url : null,
      embed_url: typeof b.embed_url === "string" ? b.embed_url : null,
      summary,
      errorMessage: null,
    };
  } catch (err) {
    return {
      status: 503,
      claim_state: null,
      claim_url: null,
      embed_url: null,
      summary: null,
      errorMessage:
        err instanceof Error
          ? err.message
          : "publik is not reachable. Check your connection.",
    };
  }
}

export function telemetryDisabledByEnv(): boolean {
  const dnt = (process.env.DO_NOT_TRACK ?? "").trim().toLowerCase();
  if (dnt !== "" && dnt !== "0" && dnt !== "false") return true;
  const pubTel = (process.env.PUBLIK_TELEMETRY ?? "").trim().toLowerCase();
  if (pubTel === "0" || pubTel === "false" || pubTel === "off") return true;
  return false;
}

/**
 * Sends anonymous usage telemetry (`app_opened` or `active_session`) to
 * `POST /api/v1/telemetry`. Never throws and never logs keys.
 */
export async function trackTelemetry(params: {
  event: "app_opened" | "active_session";
  apiKey?: string | null;
  installId?: string | null;
  usageOptIn?: boolean;
}): Promise<boolean> {
  if (telemetryDisabledByEnv() || params.usageOptIn === false) {
    return false;
  }

  const key = params.apiKey;
  if (!key || !key.startsWith("pk_")) {
    return false;
  }

  const installId = params.installId || randomUUID();
  const url =
    process.env.PUBLIK_TELEMETRY_URL?.trim() || `${ORIGIN}/api/v1/telemetry`;

  try {
    const res = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(5_000),
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        v: 1,
        app: APP_SLUG,
        install_id: installId,
        event: params.event,
        app_version: APP_VERSION.replace(/^v/i, ""),
        os: "web",
      }),
    });

    if (process.env.PUBLIK_TELEMETRY_DEBUG === "1") {
      process.stderr.write(`publik-telemetry: ${params.event} -> ${res.status}\n`);
    }
    return res.ok;
  } catch {
    return false;
  }
}

export function shouldSendTelemetryEvent(
  cred: PublikCookieCredential,
  openOnly: boolean
): "app_opened" | "active_session" | null {
  if (!cred.claimed || cred.usage === false) return null;
  const now = Date.now();
  if (now - cred.seen_at > TELEMETRY_INTERVAL_MS) {
    return "app_opened";
  }
  if (!openOnly && now - cred.event_at >= TELEMETRY_INTERVAL_MS) {
    return "active_session";
  }
  return null;
}

/**
 * HTTP 402 parser — returns ONLY `error.message` and `error.top_up_url`.
 */
export function topUpUrlFrom402(body: unknown): {
  message: string;
  top_up_url: string | null;
} {
  const err = (
    body as { error?: { message?: string; top_up_url?: string } } | null
  )?.error;
  return {
    message: err?.message ?? "Insufficient Publik usage allowance.",
    top_up_url: typeof err?.top_up_url === "string" ? err.top_up_url : null,
  };
}

/**
 * Calls Publik's native web search endpoint (`POST /api/v1/search`).
 */
export async function publikSearch(
  provider: { apiKey: string; baseURL: string },
  query: string,
  count = 6
): Promise<{
  results: Array<{ url: string; title: string; snippet: string; site: string }>;
  paymentRequired?: { message: string; top_up_url: string | null };
}> {
  const res = await fetch(`${provider.baseURL}/search`, {
    method: "POST",
    signal: AbortSignal.timeout(12_000),
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify({ q: query.slice(0, 400), count }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    results?: Array<{
      url: string;
      title: string;
      snippet: string;
      site: string;
    }>;
    error?: { message?: string; top_up_url?: string };
  };

  if (res.status === 402) {
    return {
      results: [],
      paymentRequired: topUpUrlFrom402(body),
    };
  }

  if (!res.ok) {
    return { results: [] };
  }

  return { results: Array.isArray(body.results) ? body.results : [] };
}

/**
 * Lists models from `GET /api/v1/models`.
 */
export async function listPublikModels(provider: {
  apiKey: string;
  baseURL: string;
}): Promise<PublikModelInfo[]> {
  const tiers: PublikModelInfo[] = [
    { id: MODELS.fast, owned_by: "publik", available: true, isTier: true },
    { id: MODELS.balanced, owned_by: "publik", available: true, isTier: true },
    { id: MODELS.smart, owned_by: "publik", available: true, isTier: true },
  ];

  try {
    const res = await fetch(`${provider.baseURL}/models`, {
      headers: { authorization: `Bearer ${provider.apiKey}` },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) return tiers;

    const json = (await res.json().catch(() => null)) as {
      data?: Array<{ id?: string; owned_by?: string; available?: boolean }>;
    } | null;

    const remote = (json?.data ?? [])
      .filter((m) => typeof m.id === "string" && m.available !== false)
      .map((m) => ({
        id: m.id as string,
        owned_by: m.owned_by,
        available: m.available ?? true,
        isTier: false,
      }));

    const seen = new Set(tiers.map((t) => t.id));
    for (const m of remote) {
      if (!seen.has(m.id)) {
        tiers.push(m);
        seen.add(m.id);
      }
    }
    return tiers;
  } catch {
    return tiers;
  }
}

export function emptyWalletSummary(
  mode: PublikWalletSummary["mode"] = "unauthenticated"
): PublikWalletSummary {
  return {
    connected: false,
    mode,
    handle: null,
    planLabel: null,
    planKind: "none",
    used_percent: null,
    remaining_percent: null,
    prepaid_remaining_percent: null,
    resets_at: null,
    ai_providers: [],
    top_up_url: null,
    telemetryEnabled: !telemetryDisabledByEnv(),
    hasCustomKey: false,
    customBaseUrl: null,
    customModel: null,
  };
}

/**
 * Computes the hosted_web gate status for the current visitor request.
 */
export async function ensureSignedIn(
  cookies: CookieStoreLike,
  options?: { allowProvision?: boolean }
): Promise<{
  status: PublikGateStatus;
  updatedCred?: PublikCookieCredential | null;
  clearCred?: boolean;
}> {
  const allowProvision = options?.allowProvision ?? true;

  const own = parseOwnCredCookie(cookies.get(OWN_CRED_COOKIE)?.value);
  if (own) {
    const isPublik = isPublikUrl(own.baseURL);
    if (isPublik && own.apiKey.startsWith("pk_")) {
      const w = await readWallet(own.apiKey, own.baseURL, "own_key", {
        telemetryEnabled: true,
        hasCustomKey: true,
        customBaseUrl: own.baseURL,
        customModel: own.modelOverride ?? null,
      });
      if (w.summary) {
        return {
          status: {
            authenticated: true,
            state: "own_key",
            claimUrl: null,
            hasAppToken: Boolean(getAppToken()),
            wallet: w.summary,
          },
        };
      }
    }

    return {
      status: {
        authenticated: true,
        state: "own_key",
        claimUrl: null,
        hasAppToken: Boolean(getAppToken()),
        wallet: {
          ...emptyWalletSummary("own_key"),
          connected: true,
          hasCustomKey: true,
          customBaseUrl: own.baseURL,
          customModel: own.modelOverride ?? null,
        },
      },
    };
  }

  const existingCred = parsePublikCredCookie(
    cookies.get(PUBLIK_CRED_COOKIE)?.value
  );

  if (existingCred) {
    const w = await readWallet(
      existingCred.key,
      existingCred.base_url,
      "publik_cookie",
      { telemetryEnabled: existingCred.usage }
    );

    if (w.status === 401 || w.status === 403) {
      if (!allowProvision) {
        return {
          status: {
            authenticated: false,
            state: "initializing",
            claimUrl: null,
            hasAppToken: Boolean(getAppToken()),
            wallet: emptyWalletSummary("unauthenticated"),
          },
        };
      }
      // Key revoked or expired: clear and reprovision if app token exists
      const reprov = await provisionVisitorInstall();
      if (reprov.credential) {
        return {
          status: {
            authenticated: false,
            state: "sign_in",
            claimUrl: reprov.credential.claim_url ?? `${ORIGIN}/wallet`,
            embedUrl: embedUrlFor(reprov.credential.claim_url),
            hasAppToken: true,
            wallet: emptyWalletSummary("unauthenticated"),
          },
          updatedCred: reprov.credential,
        };
      }
      return {
        status: {
          authenticated: false,
          state: "needs_setup",
          claimUrl: null,
          hasAppToken: Boolean(getAppToken()),
          message: reprov.errorMessage,
          wallet: emptyWalletSummary("unauthenticated"),
        },
        clearCred: true,
      };
    }

    if (!w.summary) {
      if (existingCred.claimed) {
        // Known claimed visitor passes while Publik wallet check is temporarily unreachable
        return {
          status: {
            authenticated: true,
            state: "claimed",
            claimUrl: null,
            hasAppToken: Boolean(getAppToken()),
            wallet: {
              ...emptyWalletSummary("publik_cookie"),
              connected: true,
              telemetryEnabled: existingCred.usage,
            },
          },
        };
      }
      return {
        status: {
          authenticated: false,
          state: "unreachable",
          claimUrl: existingCred.claim_url ?? `${ORIGIN}/wallet`,
          hasAppToken: Boolean(getAppToken()),
          message:
            w.errorMessage ??
            "publik is not reachable. Check your connection.",
          wallet: emptyWalletSummary("unauthenticated"),
        },
      };
    }

    if (w.claim_state === "claimed") {
      const now = Date.now();
      const updated: PublikCookieCredential = {
        ...existingCred,
        claimed: true,
        claim_url: w.claim_url ?? existingCred.claim_url,
      };
      if (allowProvision) {
        const event = shouldSendTelemetryEvent(updated, false);
        if (event) {
          void trackTelemetry({
            event,
            apiKey: updated.key,
            installId: updated.install_id,
            usageOptIn: updated.usage,
          });
          updated.event_at = now;
        }
        updated.seen_at = now;
      }

      return {
        status: {
          authenticated: true,
          state: "claimed",
          claimUrl: null,
          hasAppToken: Boolean(getAppToken()),
          wallet: w.summary,
        },
        updatedCred: updated,
      };
    }

    return {
      status: {
        authenticated: false,
        state: "sign_in",
        claimUrl: w.claim_url ?? existingCred.claim_url ?? `${ORIGIN}/wallet`,
        embedUrl: w.embed_url ?? embedUrlFor(w.claim_url ?? existingCred.claim_url),
        hasAppToken: Boolean(getAppToken()),
        wallet: emptyWalletSummary("unauthenticated"),
      },
    };
  }

  // Env fallback when visitor has no custom key and no publik_cred cookie
  const envKey = readEnv("PUBLIK_API_KEY").trim();
  if (envKey) {
    const w = await readWallet(envKey, DEFAULT_BASE_URL, "publik_env");
    if (w.summary) {
      return {
        status: {
          authenticated: true,
          state: "env_key",
          claimUrl: null,
          hasAppToken: Boolean(getAppToken()),
          wallet: w.summary,
        },
      };
    }
  }

  if (!allowProvision) {
    return {
      status: {
        authenticated: false,
        state: "initializing",
        claimUrl: null,
        hasAppToken: Boolean(getAppToken()),
        wallet: emptyWalletSummary("unauthenticated"),
      },
    };
  }

  // Try provisioning a new visitor install using pat_ app token
  const prov = await provisionVisitorInstall();
  if (prov.credential) {
    return {
      status: {
        authenticated: false,
        state: "sign_in",
        claimUrl: prov.credential.claim_url ?? `${ORIGIN}/wallet`,
        embedUrl: embedUrlFor(prov.credential.claim_url),
        hasAppToken: true,
        wallet: emptyWalletSummary("unauthenticated"),
      },
      updatedCred: prov.credential,
    };
  }

  return {
    status: {
      authenticated: false,
      state: "needs_setup",
      claimUrl: null,
      hasAppToken: Boolean(getAppToken()),
      message: prov.errorMessage,
      wallet: emptyWalletSummary("unauthenticated"),
    },
  };
}

/**
 * Self-test invoked by `src/instrumentation.ts` when `PUBLIK_SELF_TEST` is set.
 * Never logs any secret key.
 */
export async function selfTest(): Promise<{ ok: boolean; line: string }> {
  try {
    const envKey = readEnv("PUBLIK_API_KEY").trim();
    let testKey = envKey || "";
    let installId: string | null = null;

    if (!testKey) {
      const prov = await provisionVisitorInstall();
      if (!prov.credential) {
        const msg =
          prov.errorMessage ||
          "No PUBLIK_API_KEY or valid publik-app-token.txt configured.";
        return {
          ok: false,
          line: `publik self-test: failed: ${msg}`,
        };
      }
      testKey = prov.credential.key;
      installId = prov.credential.install_id;
    }

    const w = await readWallet(testKey, DEFAULT_BASE_URL, "publik_env");
    if (!w.summary) {
      return {
        ok: false,
        line: `publik self-test: failed: ${w.errorMessage ?? `GET /wallet answered ${w.status}`}`,
      };
    }

    if (installId && w.claim_state === "claimed") {
      await trackTelemetry({
        event: "app_opened",
        apiKey: testKey,
        installId,
      });
    }

    return {
      ok: true,
      line: `publik self-test: ok ${APP_SLUG} ${APP_VERSION}`,
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "publik is not reachable.";
    return {
      ok: false,
      line: `publik self-test: failed: ${msg}`,
    };
  }
}
