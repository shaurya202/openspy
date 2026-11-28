import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  cookieOptions,
  parsePublikCredCookie,
  PUBLIK_CRED_COOKIE,
  shouldSendTelemetryEvent,
  trackTelemetry,
} from "@/lib/publik";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    open?: boolean;
  };
  const cookieStore = await cookies();
  const cred = parsePublikCredCookie(
    cookieStore.get(PUBLIK_CRED_COOKIE)?.value
  );

  if (!cred || !cred.claimed) {
    return NextResponse.json({ sent: false });
  }

  const event = shouldSendTelemetryEvent(cred, Boolean(body.open));
  if (!event) {
    return NextResponse.json({ sent: false });
  }

  const ok = await trackTelemetry({
    event,
    apiKey: cred.key,
    installId: cred.install_id,
    usageOptIn: cred.usage,
  });

  const now = Date.now();
  const updated = {
    ...cred,
    seen_at: now,
    event_at: ok ? now : cred.event_at,
  };

  const res = NextResponse.json({ sent: ok, event });
  res.cookies.set(
    PUBLIK_CRED_COOKIE,
    JSON.stringify(updated),
    cookieOptions()
  );
  return res;
}
