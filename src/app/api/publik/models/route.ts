import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  listPublikModels,
  MODELS,
  resolveVisitorProvider,
} from "@/lib/publik";

export const dynamic = "force-dynamic";

export async function GET() {
  const cookieStore = await cookies();
  const provider = resolveVisitorProvider(cookieStore);

  if (provider.kind === "needs_sign_in") {
    return NextResponse.json({
      models: [
        { id: MODELS.fast, owned_by: "publik", available: true, isTier: true },
        {
          id: MODELS.balanced,
          owned_by: "publik",
          available: true,
          isTier: true,
        },
        {
          id: MODELS.smart,
          owned_by: "publik",
          available: true,
          isTier: true,
        },
      ],
    });
  }

  const models = await listPublikModels(provider);
  return NextResponse.json(
    { models },
    { headers: { "cache-control": "no-store" } }
  );
}
