import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  cookieOptions,
  ensureSignedIn,
  PUBLIK_CRED_COOKIE,
} from "@/lib/publik";

export const dynamic = "force-dynamic";

export async function GET() {
  const cookieStore = await cookies();
  const { status, updatedCred, clearCred } = await ensureSignedIn(cookieStore);

  const res = NextResponse.json(status, {
    headers: { "cache-control": "no-store" },
  });

  if (clearCred) {
    res.cookies.delete(PUBLIK_CRED_COOKIE);
  } else if (updatedCred) {
    res.cookies.set(
      PUBLIK_CRED_COOKIE,
      JSON.stringify(updatedCred),
      cookieOptions()
    );
  }

  return res;
}
