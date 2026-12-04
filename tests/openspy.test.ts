import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";

const rootUrl = pathToFileURL(`${process.cwd()}/`).href;
const hookSource = `
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
export async function resolve(specifier, context, nextResolve) {
  let target = specifier;
  if (target.startsWith("@/")) {
    target = "${rootUrl}src/" + target.slice(2);
    if (!target.endsWith(".ts") && existsSync(fileURLToPath(target + ".ts"))) {
      target += ".ts";
    }
  } else if ((target.startsWith("./") || target.startsWith("../")) && !/\\.[a-z]+$/i.test(target) && context.parentURL?.startsWith("file:")) {
    const resolved = new URL(target + ".ts", context.parentURL);
    if (existsSync(fileURLToPath(resolved))) {
      target = resolved.href;
    }
  }
  return nextResolve(target, context);
}
`;

register(`data:text/javascript;base64,${Buffer.from(hookSource).toString("base64")}`);

const {
  isValidPublikModelId,
  sanitizeModelForProvider,
  resolveVisitorProvider,
  ensureSignedIn,
  topUpUrlFrom402,
  normalizeAppToken,
  getAppToken,
  MODELS,
  OWN_CRED_COOKIE,
  PUBLIK_CRED_COOKIE,
} = await import("../src/lib/publik");

const { isValidCoord, createGeodesicCircleGeoJSON } = await import(
  "../src/lib/geo-utils"
);

const { signInTarget, claimUrlWithReturn, embedUrlFor, inAppBrowserName } = await import(
  "../src/lib/signin-navigation"
);

const { extractJsonObject, runPass1Vision, runPass2Grounding, runPass3Synthesis } =
  await import("../src/lib/geo-engine");

const {
  buildDeterministicResult,
  extractSignQueries,
  rankSignLines,
  signMatchScore,
} = await import("../src/lib/deterministic-engine");

const { chooseSpotLabel } = await import("../src/lib/place-name");

const { extractConfidentText } = await import("../src/lib/ocr");

type Pass1Extraction = import("../src/lib/geo-engine").Pass1Extraction;

function makeCookies(entries: Record<string, string>) {
  return {
    get(name: string) {
      return name in entries ? { value: entries[name]! } : undefined;
    },
  };
}

test("isValidPublikModelId accepts Publik tiers and vendor/model IDs, rejects bare names", () => {
  assert.equal(isValidPublikModelId("publik-fast"), true);
  assert.equal(isValidPublikModelId("publik-balanced"), true);
  assert.equal(isValidPublikModelId("publik-smart"), true);
  assert.equal(isValidPublikModelId("openai/gpt-6-sol"), true);
  assert.equal(isValidPublikModelId("anthropic/claude-sonnet-4-6"), true);

  assert.equal(isValidPublikModelId("gpt-4o"), false);
  assert.equal(isValidPublikModelId("claude-sonnet-4-6"), false);
  assert.equal(isValidPublikModelId(""), false);
  assert.equal(isValidPublikModelId("openai/gpt 4o"), false);
});

test("sanitizeModelForProvider enforces vendor/model for Publik and allows custom models elsewhere", () => {
  assert.equal(
    sanitizeModelForProvider("gpt-4o", "https://publikhq.com/api/v1", MODELS.balanced),
    MODELS.balanced
  );
  assert.equal(
    sanitizeModelForProvider("xiaomi/mimo-v2.6-pro", "https://publikhq.com/api/v1", MODELS.balanced),
    "xiaomi/mimo-v2.6-pro"
  );
  assert.equal(
    sanitizeModelForProvider("gpt-4o", "https://api.openai.com/v1", MODELS.balanced),
    "gpt-4o"
  );
});

test("isValidCoord rejects Null Island (0, 0) and out-of-range values", () => {
  assert.equal(isValidCoord(0, 0), false);
  assert.equal(isValidCoord(-0, 0), false);
  assert.equal(isValidCoord(Number.NaN, 12), false);
  assert.equal(isValidCoord(91, 10), false);
  assert.equal(isValidCoord(10, -181), false);
  assert.equal(isValidCoord(37.9715, 23.7257), true);
  assert.equal(isValidCoord(-33.8688, 151.2093), true);
});

test("createGeodesicCircleGeoJSON produces a closed polygon ring", () => {
  const poly = createGeodesicCircleGeoJSON(23.7257, 37.9715, 5000, 36);
  const ring = poly.geometry.coordinates[0]!;
  assert.equal(ring.length, 37);
  assert.deepEqual(ring[0], ring[ring.length - 1]);
});

test("phones sign in in the same tab; desktop uses a popup with a same-tab fallback", () => {
  assert.equal(
    signInTarget({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" }),
    "same-tab"
  );
  assert.equal(
    signInTarget({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      platform: "MacIntel",
      maxTouchPoints: 5,
    }),
    "same-tab"
  );
  assert.equal(
    signInTarget({ userAgent: "Mozilla/5.0 (Linux; Android 14)" }),
    "same-tab"
  );
  assert.equal(
    signInTarget({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      platform: "MacIntel",
      maxTouchPoints: 0,
    }),
    "popup"
  );
  assert.equal(
    claimUrlWithReturn(
      "https://publikhq.com/wallet?code=abc",
      "https://geopenspy.vercel.app/#panel"
    ),
    "https://publikhq.com/wallet?code=abc&return_to=https%3A%2F%2Fgeopenspy.vercel.app%2F"
  );
  assert.equal(
    embedUrlFor("https://publikhq.com/claim/ABC123"),
    "https://publikhq.com/embed/claim/ABC123"
  );
  assert.equal(embedUrlFor("https://publikhq.com/wallet"), null);
  assert.equal(embedUrlFor(null), null);
  assert.equal(inAppBrowserName("Instagram 350.0.0"), "Instagram");
  assert.equal(inAppBrowserName("Mozilla/5.0 Safari"), null);
});

test("normalizeAppToken accepts a quoted or Bearer pat token and rejects a pk key", () => {
  assert.equal(normalizeAppToken('  "pat_openspy_example"  '), "pat_openspy_example");
  assert.equal(normalizeAppToken("Bearer pat_openspy_example"), "pat_openspy_example");
  assert.equal(
    normalizeAppToken("PUBLIK_APP_TOKEN=pat_openspy_example"),
    "pat_openspy_example"
  );
  assert.equal(normalizeAppToken("pk_live_example"), "");
  assert.equal(normalizeAppToken(""), "");
});

test("getAppToken reads a quoted PUBLIK_APP_TOKEN at runtime", () => {
  const original = process.env.PUBLIK_APP_TOKEN;
  process.env.PUBLIK_APP_TOKEN = '"pat_openspy_example"';
  try {
    assert.equal(getAppToken(), "pat_openspy_example");
  } finally {
    if (original === undefined) delete process.env.PUBLIK_APP_TOKEN;
    else process.env.PUBLIK_APP_TOKEN = original;
  }
});

test("ensureSignedIn names a non-pat PUBLIK_APP_TOKEN instead of a missing file", async () => {
  const originalToken = process.env.PUBLIK_APP_TOKEN;
  const originalKey = process.env.PUBLIK_API_KEY;
  process.env.PUBLIK_APP_TOKEN = "pk_not_an_app_token";
  delete process.env.PUBLIK_API_KEY;
  try {
    const res = await ensureSignedIn(makeCookies({}), { allowProvision: true });
    assert.equal(res.status.authenticated, false);
    assert.equal(res.status.state, "needs_setup");
    assert.equal(res.status.hasAppToken, false);
    assert.match(res.status.message ?? "", /not a pat_/);
  } finally {
    if (originalToken === undefined) delete process.env.PUBLIK_APP_TOKEN;
    else process.env.PUBLIK_APP_TOKEN = originalToken;
    if (originalKey === undefined) delete process.env.PUBLIK_API_KEY;
    else process.env.PUBLIK_API_KEY = originalKey;
  }
});

test("ensureSignedIn with allowProvision: false returns initializing without minting", async () => {
  const originalEnvKey = process.env.PUBLIK_API_KEY;
  delete process.env.PUBLIK_API_KEY;
  try {
    const res = await ensureSignedIn(makeCookies({}), { allowProvision: false });
    assert.equal(res.status.authenticated, false);
    assert.equal(res.status.state, "initializing");
    assert.equal(res.status.claimUrl, null);
    assert.equal(res.updatedCred, undefined);
  } finally {
    if (originalEnvKey !== undefined) {
      process.env.PUBLIK_API_KEY = originalEnvKey;
    }
  }
});

test("resolveVisitorProvider honors custom Settings cookie over PUBLIK_API_KEY env fallback", () => {
  const originalEnvKey = process.env.PUBLIK_API_KEY;
  process.env.PUBLIK_API_KEY = "pk_env_fallback_test";
  try {
    const customWins = resolveVisitorProvider(
      makeCookies({
        [OWN_CRED_COOKIE]: JSON.stringify({
          apiKey: "sk-custom-override",
          baseURL: "https://api.openai.com/v1",
          modelOverride: "gpt-4o",
        }),
        [PUBLIK_CRED_COOKIE]: JSON.stringify({
          key: "pk_visitor_cookie",
          base_url: "https://publikhq.com/api/v1",
          install_id: "00000000-0000-4000-8000-000000000001",
          claimed: true,
          choice: "publik",
        }),
      })
    );
    assert.equal(customWins.kind, "own");
    if (customWins.kind === "own") {
      assert.equal(customWins.apiKey, "sk-custom-override");
      assert.equal(customWins.isPublikHosted, false);
    }

    const cookieWinsOverEnv = resolveVisitorProvider(
      makeCookies({
        [PUBLIK_CRED_COOKIE]: JSON.stringify({
          key: "pk_visitor_cookie",
          base_url: "https://publikhq.com/api/v1",
          install_id: "00000000-0000-4000-8000-000000000001",
          claimed: true,
          choice: "publik",
        }),
      })
    );
    assert.equal(cookieWinsOverEnv.kind, "publik");
    if (cookieWinsOverEnv.kind === "publik") {
      assert.equal(cookieWinsOverEnv.source, "cookie");
      assert.equal(cookieWinsOverEnv.apiKey, "pk_visitor_cookie");
    }

    const envFallback = resolveVisitorProvider(makeCookies({}));
    assert.equal(envFallback.kind, "publik");
    if (envFallback.kind === "publik") {
      assert.equal(envFallback.source, "env");
    }
  } finally {
    if (originalEnvKey === undefined) {
      delete process.env.PUBLIK_API_KEY;
    } else {
      process.env.PUBLIK_API_KEY = originalEnvKey;
    }
  }
});

test("topUpUrlFrom402 extracts only message and top_up_url", () => {
  const parsed = topUpUrlFrom402({
    error: {
      message: "Plan usage exhausted.",
      top_up_url: "https://publikhq.com/wallet",
      balance_micros: 0,
    },
  });
  assert.deepEqual(parsed, {
    message: "Plan usage exhausted.",
    top_up_url: "https://publikhq.com/wallet",
  });
});

test("runPass2Grounding queries Nominatim serially and falls back to Photon when Nominatim is empty", async () => {
  const originalFetch = globalThis.fetch;
  const calledUrls: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calledUrls.push(url);

    if (url.includes("nominatim.openstreetmap.org")) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("photon.komoot.io")) {
      return new Response(
        JSON.stringify({
          features: [
            {
              geometry: { coordinates: [23.7257, 37.9715] },
              properties: {
                name: "Acropolis",
                city: "Athens",
                state: "Attica",
                country: "Greece",
                osm_value: "attraction",
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  }) as typeof fetch;

  try {
    const extraction: Pass1Extraction = {
      is_private_interior: false,
      scene_summary: "Ancient stone steps overlooking a Mediterranean city.",
      specificity_assessment: "landmark_or_signage",
      clues: [],
      search_queries: [],
      osm_queries: ["Acropolis, Athens, Greece"],
      initial_candidates: [
        {
          name: "Acropolis",
          city: "Athens",
          region: "Attica",
          country: "Greece",
          approx_lat: 37.9715,
          approx_lng: 23.7257,
          probability_percent: 95,
          reasoning: "Parthenon columns visible.",
        },
      ],
    };

    const { osmPlaces } = await runPass2Grounding({
      extraction,
      mode: "quick",
      canUsePublikSearch: false,
      provider: { baseURL: "https://publikhq.com/api/v1", apiKey: "pk_test" },
    });

    assert.ok(calledUrls.some((u) => u.includes("nominatim.openstreetmap.org")));
    assert.ok(calledUrls.some((u) => u.includes("photon.komoot.io")));
    assert.equal(osmPlaces.length, 1);
    assert.equal(osmPlaces[0]!.lat, 37.9715);
    assert.equal(osmPlaces[0]!.lng, 23.7257);

    // Ensure Pass 3 falls back to Pass 1 approx_lat/lng if synthesis fails and never produces (0,0)
    globalThis.fetch = (async () =>
      new Response("bad", { status: 500 })) as typeof fetch;

    const synth = await runPass3Synthesis({
      baseURL: "https://publikhq.com/api/v1",
      apiKey: "pk_test",
      mode: "quick",
      extraction,
      searchSources: [],
      osmPlaces: [],
      modelUsedInPass1: MODELS.balanced,
      fallbackUsed: false,
    });

    assert.equal(isValidCoord(synth.lat, synth.lng), true);
    assert.equal(synth.lat, 37.9715);
    assert.equal(synth.lng, 23.7257);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rankSignLines keeps distinctive place names and drops generic signage and OCR noise", () => {
  const lines = rankSignLines(
    "OPEN\nPHARMACY\nACROPOLIS MUSEUM\nWELCOME\nuy % SI\n= SFT BT aa EN ="
  );
  assert.deepEqual(lines, ["ACROPOLIS MUSEUM"]);
});

test("extractConfidentText drops low-confidence landscape noise and keeps real signage", () => {
  const noiseOnly = extractConfidentText({
    confidence: 20,
    text: "i eat SARE 3\nuy % SI",
    blocks: [
      {
        paragraphs: [
          {
            lines: [
              {
                text: "i eat SARE 3\n",
                confidence: 25,
                words: [
                  { text: "i", confidence: 71 },
                  { text: "eat", confidence: 18 },
                  { text: "SARE", confidence: 22 },
                  { text: "3", confidence: 14 },
                ],
              },
            ],
          },
        ],
      },
    ] as never,
  });
  assert.equal(noiseOnly, null);

  const mixed = extractConfidentText({
    confidence: 52,
    text: "TG SR ao\nACROPOLIS MUSEUM",
    blocks: [
      {
        paragraphs: [
          {
            lines: [
              {
                text: "TG SR ao\n",
                confidence: 14,
                words: [{ text: "TG", confidence: 8 }],
              },
              {
                text: "ACROPOLIS MUSEUM\n",
                confidence: 84,
                words: [
                  { text: "ACROPOLIS", confidence: 86 },
                  { text: "MUSEUM", confidence: 82 },
                ],
              },
            ],
          },
        ],
      },
    ] as never,
  });
  assert.equal(mixed, "ACROPOLIS MUSEUM");
});

test("distance signs keep the place name and drop a truncated unit", () => {
  const queries = extractSignQueries("Banff 12 km\nLake Louise 58 k\nLake Louise 58 km");
  assert.deepEqual(
    queries.map((query) => query.query),
    ["Lake Louise", "Banff"]
  );
  const louise = queries.find((query) => query.query === "Lake Louise");
  const banff = queries.find((query) => query.query === "Banff");
  assert.equal(louise?.distanceMeters, 58_000);
  assert.equal(banff?.distanceMeters, 12_000);
  assert.deepEqual(rankSignLines("Banff 12 km\nLake Louise 58 km"), [
    "Lake Louise",
    "Banff",
  ]);
});

test("Lake Louise does not match Marie Louise Lake in Ontario", () => {
  const wrong = {
    display_name:
      "Marie Louise Lake Lookout, Highway 587, Unorganized Thunder Bay District, Ontario, Canada",
    lat: 48.39463,
    lng: -88.78478,
    type: "viewpoint",
    className: "tourism",
    region: "Ontario",
    country: "Canada",
  };
  const right = {
    display_name: "Lake Louise, Alberta, Canada",
    lat: 51.4254,
    lng: -116.1771,
    type: "water",
    className: "natural",
    region: "Alberta",
    country: "Canada",
  };
  assert.ok(signMatchScore("Lake Louise 58 k", wrong) < 0.72);
  assert.ok(signMatchScore("Lake Louise", right) >= 0.9);
});

test("Banff and Lake Louise cluster in Alberta and are not a verified pin", () => {
  const result = buildDeterministicResult({
    mode: "quick",
    matches: [
      {
        line: "Banff",
        distanceMeters: 12_000,
        score: 1,
        place: {
          display_name: "Banff, Alberta, Canada",
          lat: 51.1784,
          lng: -115.5708,
          type: "town",
          className: "place",
          city: "Banff",
          region: "Alberta",
          country: "Canada",
        },
      },
      {
        line: "Lake Louise",
        distanceMeters: 58_000,
        score: 1,
        place: {
          display_name: "Lake Louise, Alberta, Canada",
          lat: 51.4254,
          lng: -116.1771,
          type: "water",
          className: "natural",
          region: "Alberta",
          country: "Canada",
        },
      },
      {
        line: "Lake Louise",
        distanceMeters: 58_000,
        score: 0.95,
        place: {
          display_name:
            "Marie Louise Lake Lookout, Highway 587, Ontario, Canada",
          lat: 48.39463,
          lng: -88.78478,
          type: "viewpoint",
          className: "tourism",
          region: "Ontario",
          country: "Canada",
        },
      },
    ],
  });

  assert.ok(result);
  assert.notEqual(result?.confidence_tier, "verified_pin");
  assert.ok((result?.lat ?? 0) > 50);
  assert.ok((result?.lng ?? 0) < -110);
  assert.equal(result?.region, "Alberta");
  assert.ok((result?.radius_meters ?? 0) >= 12_000);
  assert.ok(result?.clues.every((clue) => !clue.geographic_signal.includes("Ontario")));
  assert.ok(result?.clues.every((clue) => clue.confidence !== "high"));
  assert.match(result?.spot_name ?? "", /Banff|Lake Louise/);
});

test("EXIF place name prefers Moraine Lake over an improvement district", () => {
  const label = chooseSpotLabel({
    nominatim: {
      name: "Improvement District No. 9",
      type: "administrative",
      className: "boundary",
      region: "Alberta",
      country: "Canada",
    },
    photon: {
      name: "Moraine Lake",
      type: "lake",
      className: "natural",
      region: "Alberta",
      country: "Canada",
    },
  });
  assert.equal(label.spot_name, "Moraine Lake");
  assert.equal(label.region, "Alberta");
  assert.equal(label.country, "Canada");
  assert.equal(label.city, "");
});

test("buildDeterministicResult refuses weak or partial matches and never pins a single-word sign", () => {
  const place = {
    display_name: "Acropolis, Athens, Greece",
    lat: 37.9715,
    lng: 23.7257,
    type: "attraction",
    className: "tourism",
    city: "Athens",
    country: "Greece",
  };

  const single = buildDeterministicResult({
    matches: [{ line: "ACROPOLIS", place, score: 1 }],
    mode: "quick",
  });
  assert.equal(single?.confidence_tier, "neighborhood_radius");

  const multi = buildDeterministicResult({
    matches: [
      {
        line: "ACROPOLIS MUSEUM",
        place: { ...place, display_name: "Acropolis Museum, Athens, Greece" },
        score: 1,
      },
    ],
    mode: "quick",
  });
  assert.equal(multi?.confidence_tier, "verified_pin");

  const weak = buildDeterministicResult({
    matches: [{ line: "ACROPOLIS", place, score: 0.5 }],
    mode: "quick",
  });
  assert.equal(weak, null);

  const falseEat = {
    display_name:
      "Eat That Frog C.I.C, Union Street, Torquay, England, United Kingdom",
    lat: 50.464,
    lng: -3.526,
    type: "social_facility",
    className: "amenity",
    city: "Torquay",
    country: "United Kingdom",
  };
  assert.equal(signMatchScore("i eat SARE 3", falseEat), 0);
});

test("runPass3Synthesis downgrades a verified pin when OSM only returned a country centroid", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                confidence_tier: "verified_pin",
                spot_name: "Somewhere in Greece",
                city: "",
                region: "",
                country: "Greece",
                radius_meters: 60,
                osm_match_index: 0,
                deduction_summary: "Country centroid.",
                candidates: [],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    )) as typeof fetch;

  try {
    const extraction: Pass1Extraction = {
      is_private_interior: false,
      scene_summary: "A whitewashed alley.",
      specificity_assessment: "landmark_or_signage",
      clues: [],
      search_queries: [],
      osm_queries: [],
      initial_candidates: [],
    };

    const result = await runPass3Synthesis({
      baseURL: "https://publikhq.com/api/v1",
      apiKey: "pk_test",
      mode: "quick",
      extraction,
      searchSources: [],
      osmPlaces: [
        {
          index: 0,
          query: "Greece",
          display_name: "Greece",
          lat: 39,
          lng: 22,
          type: "administrative",
          className: "boundary",
        },
      ],
      modelUsedInPass1: MODELS.balanced,
      fallbackUsed: false,
    });

    assert.equal(result.confidence_tier, "neighborhood_radius");
    assert.ok(result.radius_meters >= 2000);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("extractJsonObject handles trailing commas and extra braces in prose", () => {
  const parsed = extractJsonObject<{ scene_summary: string; clues: unknown[] }>(
    'Thinking {note}: here is the result:\n```json\n{"scene_summary": "Alpine lake", "clues": [],}\n```\nDone {ok}.'
  );
  assert.equal(parsed.scene_summary, "Alpine lake");
  assert.deepEqual(parsed.clues, []);
});

test("runPass1Vision retries once with strict JSON reminder when first response is non-JSON", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    const content =
      calls === 1
        ? "This looks like an alpine lake in Bavaria."
        : JSON.stringify({
            is_private_interior: false,
            scene_summary: "Alpine lake with snow-capped peaks.",
            specificity_assessment: "regional_features_only",
            clues: [],
            search_queries: [],
            osm_queries: [],
            initial_candidates: [],
          });
    return new Response(
      JSON.stringify({ choices: [{ message: { content } }] }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const res = await runPass1Vision({
      baseURL: "https://publikhq.com/api/v1",
      apiKey: "pk_test",
      model: MODELS.balanced,
      imageBase64: "AAAA",
      mimeType: "image/jpeg",
    });
    assert.equal(calls, 2);
    assert.equal(
      res.extraction.scene_summary,
      "Alpine lake with snow-capped peaks."
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runPass1Vision falls back to publik-fast when publik-balanced returns an empty response", async () => {
  const originalFetch = globalThis.fetch;
  const modelsCalled: string[] = [];
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { model: string };
    modelsCalled.push(body.model);
    const content =
      modelsCalled.length === 1
        ? ""
        : JSON.stringify({
            is_private_interior: false,
            scene_summary: "The Intrepid bar streetscape.",
            specificity_assessment: "landmark_or_signage",
            clues: [],
            search_queries: ["The Intrepid"],
            osm_queries: ["The Intrepid"],
            initial_candidates: [],
          });
    return new Response(
      JSON.stringify({ choices: [{ message: { content } }] }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const res = await runPass1Vision({
      baseURL: "https://publikhq.com/api/v1",
      apiKey: "pk_test",
      model: MODELS.balanced,
      imageBase64: "AAAA",
      mimeType: "image/jpeg",
    });
    assert.deepEqual(modelsCalled, [MODELS.balanced, MODELS.fast]);
    assert.equal(res.fallbackUsed, true);
    assert.equal(res.modelUsed, MODELS.fast);
    assert.equal(res.extraction.scene_summary, "The Intrepid bar streetscape.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
