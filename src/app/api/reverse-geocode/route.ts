import { NextRequest, NextResponse } from "next/server";
import { chooseSpotLabel, type NamedHit } from "@/lib/place-name";

export const dynamic = "force-dynamic";

const USER_AGENT = "OpenSpy/0.1.0 (https://github.com/shaurya202/openspy)";

async function nominatimReverse(
  lat: number,
  lng: number
): Promise<NamedHit | null> {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=en`,
    {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(7_000),
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    name?: string;
    type?: string;
    class?: string;
    address?: {
      city?: string;
      town?: string;
      village?: string;
      state?: string;
      country?: string;
    };
  };
  const addr = data.address ?? {};
  return {
    name: data.name || null,
    type: data.type || null,
    className: data.class || null,
    city: addr.city || addr.town || addr.village || "",
    region: addr.state || "",
    country: addr.country || "",
  };
}

async function photonReverse(lat: number, lng: number): Promise<NamedHit | null> {
  const res = await fetch(
    `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en`,
    {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(7_000),
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    features?: Array<{
      properties?: {
        name?: string;
        city?: string;
        state?: string;
        country?: string;
        osm_key?: string;
        osm_value?: string;
      };
    }>;
  };
  const props = data.features?.[0]?.properties;
  if (!props?.name) return null;
  return {
    name: props.name,
    type: props.osm_value || null,
    className: props.osm_key || null,
    city: props.city || "",
    region: props.state || "",
    country: props.country || "",
  };
}

export async function GET(req: NextRequest) {
  const lat = Number(req.nextUrl.searchParams.get("lat"));
  const lng = Number(req.nextUrl.searchParams.get("lng"));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  try {
    const [nominatim, photon] = await Promise.all([
      nominatimReverse(lat, lng).catch(() => null),
      photonReverse(lat, lng).catch(() => null),
    ]);
    const label = chooseSpotLabel({ nominatim, photon });
    return NextResponse.json(label);
  } catch {
    return NextResponse.json({
      spot_name: "EXIF GPS Coordinate",
      city: "",
      region: "",
      country: "",
    });
  }
}
