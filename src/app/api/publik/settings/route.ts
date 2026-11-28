import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  cookieOptions,
  DEFAULT_BASE_URL,
  ensureSignedIn,
  isPublikUrl,
  isValidPublikModelId,
  OWN_CRED_COOKIE,
  parsePublikCredCookie,
  PUBLIK_CRED_COOKIE,
} from "@/lib/publik";

export const dynamic = "force-dynamic";

interface SettingsPayload {
  action:
    | "save_own_key"
    | "clear_own_key"
    | "set_telemetry"
    | "sign_out";
  apiKey?: string;
  baseURL?: string;
  modelOverride?: string | null;
  telemetryEnabled?: boolean;
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as SettingsPayload | null;
  if (!body || !body.action) {
    return NextResponse.json(
      { error: { message: "Invalid settings request." } },
      { status: 400 }
    );
  }

  const cookieStore = await cookies();
  const existingPublik = parsePublikCredCookie(
    cookieStore.get(PUBLIK_CRED_COOKIE)?.value
  );

  // Build next cookie state first, then evaluate ensureSignedIn on a view
  const staged = new Map<string, string>();
  for (const c of cookieStore.getAll()) {
    staged.set(c.name, c.value);
  }

  let deleteOwn = false;
  let setOwnValue: string | null = null;
  let deletePublik = false;
  let setPublikValue: string | null = null;

  if (body.action === "save_own_key") {
    const key = body.apiKey?.trim() ?? "";
    const baseURL = (body.baseURL?.trim() || DEFAULT_BASE_URL).replace(
      /\/+$/,
      ""
    );
    const modelOverride = body.modelOverride?.trim() || null;

    if (!key) {
      return NextResponse.json(
        { error: { message: "Please enter a valid API key." } },
        { status: 400 }
      );
    }

    if (
      modelOverride &&
      isPublikUrl(baseURL) &&
      !isValidPublikModelId(modelOverride)
    ) {
      return NextResponse.json(
        {
          error: {
            message:
              "Invalid Publik model ID. Use publik-fast, publik-balanced, publik-smart, or a vendor/model ID (never a bare model name).",
          },
        },
        { status: 400 }
      );
    }

    setOwnValue = JSON.stringify({ apiKey: key, baseURL, modelOverride });
    staged.set(OWN_CRED_COOKIE, setOwnValue);
  } else if (body.action === "clear_own_key") {
    deleteOwn = true;
    staged.delete(OWN_CRED_COOKIE);
  } else if (body.action === "set_telemetry") {
    if (existingPublik) {
      const updated = {
        ...existingPublik,
        usage: body.telemetryEnabled !== false,
      };
      setPublikValue = JSON.stringify(updated);
      staged.set(PUBLIK_CRED_COOKIE, setPublikValue);
    }
  } else if (body.action === "sign_out") {
    deleteOwn = true;
    deletePublik = true;
    staged.delete(OWN_CRED_COOKIE);
    staged.delete(PUBLIK_CRED_COOKIE);
  }

  const { status, updatedCred } = await ensureSignedIn({
    get: (name: string) => {
      const val = staged.get(name);
      return val !== undefined ? { value: val } : undefined;
    },
  });

  const res = NextResponse.json(status, {
    headers: { "cache-control": "no-store" },
  });

  if (deleteOwn) res.cookies.delete(OWN_CRED_COOKIE);
  if (setOwnValue) {
    res.cookies.set(OWN_CRED_COOKIE, setOwnValue, cookieOptions());
  }
  if (deletePublik) {
    res.cookies.delete(PUBLIK_CRED_COOKIE);
  } else if (updatedCred) {
    res.cookies.set(
      PUBLIK_CRED_COOKIE,
      JSON.stringify(updatedCred),
      cookieOptions()
    );
  } else if (setPublikValue) {
    res.cookies.set(PUBLIK_CRED_COOKIE, setPublikValue, cookieOptions());
  }

  return res;
}
