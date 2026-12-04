/**
 * Picks a human place name for an EXIF coordinate. Administrative areas such
 * as "Improvement District No. 9" lose to a nearby named lake, peak, or town.
 */

export interface NamedHit {
  name?: string | null;
  type?: string | null;
  className?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
}

const ADMIN_NAME =
  /\b(improvement district|regional district|census division|unorganized|county|municipality|district no\.?)\b/i;

export function isAdministrativePlace(hit: NamedHit | null | undefined): boolean {
  if (!hit?.name) return true;
  if (hit.className === "boundary" || hit.type === "administrative") return true;
  return ADMIN_NAME.test(hit.name);
}

export function chooseSpotLabel(input: {
  nominatim?: NamedHit | null;
  photon?: NamedHit | null;
}): {
  spot_name: string;
  city: string;
  region: string;
  country: string;
} {
  const nominatim = input.nominatim ?? null;
  const photon = input.photon ?? null;
  const preferred =
    photon?.name && !isAdministrativePlace(photon)
      ? photon
      : nominatim?.name && !isAdministrativePlace(nominatim)
        ? nominatim
        : photon?.name
          ? photon
          : nominatim;

  const spot = preferred?.name?.trim() || "EXIF GPS Pin";
  const city =
    (preferred?.city || nominatim?.city || photon?.city || "").trim();
  const region = (
    preferred?.region ||
    nominatim?.region ||
    photon?.region ||
    ""
  ).trim();
  const country = (
    preferred?.country ||
    nominatim?.country ||
    photon?.country ||
    ""
  ).trim();

  return {
    spot_name: isAdministrativePlace({ name: spot, type: preferred?.type, className: preferred?.className })
      ? photon?.name && !isAdministrativePlace(photon)
        ? photon.name
        : spot
      : spot,
    city: ADMIN_NAME.test(city) ? "" : city,
    region,
    country,
  };
}
