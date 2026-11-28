import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const lat = Number(req.nextUrl.searchParams.get("lat"));
  const lng = Number(req.nextUrl.searchParams.get("lng"));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16&addressdetails=1&accept-language=en`,
      {
        headers: {
          "User-Agent": "OpenSpy/0.1.0 (https://github.com/shaurya202/openspy)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(7_000),
      }
    );

    if (!res.ok) {
      return NextResponse.json({
        spot_name: "EXIF GPS Coordinate",
        city: "",
        region: "",
        country: "",
      });
    }

    const data = (await res.json()) as {
      name?: string;
      display_name?: string;
      address?: {
        road?: string;
        neighbourhood?: string;
        suburb?: string;
        city?: string;
        town?: string;
        village?: string;
        state?: string;
        country?: string;
      };
    };

    const addr = data.address ?? {};
    const spot =
      data.name ||
      addr.road ||
      addr.neighbourhood ||
      addr.suburb ||
      data.display_name?.split(",")[0] ||
      "EXIF GPS Pin";

    return NextResponse.json({
      spot_name: spot,
      city: addr.city || addr.town || addr.village || "",
      region: addr.state || "",
      country: addr.country || "",
      display_name: data.display_name || "",
    });
  } catch {
    return NextResponse.json({
      spot_name: "EXIF GPS Coordinate",
      city: "",
      region: "",
      country: "",
    });
  }
}
