/**
 * How "Sign in with Publik" leaves this page.
 * Phones use the same tab: iOS Safari blocks or freezes `window.open`, and a
 * background tab suspends the poll that would notice the sign-in. A normal
 * link comes back through `return_to` with the first-party cookie intact.
 */
export function signInTarget(input: {
  userAgent?: string;
  maxTouchPoints?: number;
  platform?: string;
}): "same-tab" | "popup" {
  const ua = input.userAgent ?? "";
  const iPadOs =
    (input.platform === "MacIntel" || /Macintosh/.test(ua)) &&
    (input.maxTouchPoints ?? 0) > 1;
  if (/iPad|iPhone|iPod/.test(ua) || iPadOs || /Android/i.test(ua)) {
    return "same-tab";
  }
  return "popup";
}

/** In-app webviews break Publik's return navigation and first-party cookies. */
export function inAppBrowserName(userAgent?: string): string | null {
  const ua = userAgent ?? "";
  if (/Instagram/i.test(ua)) return "Instagram";
  if (/FBAN|FBAV/i.test(ua)) return "Facebook";
  if (/TikTok/i.test(ua)) return "TikTok";
  if (/Line\//i.test(ua)) return "Line";
  return null;
}

/**
 * publik's in-page sign-in for a claim URL: /claim/<code> → /embed/claim/<code>.
 * `Publik.signIn({ embedUrl })` (https://publikhq.com/embed.js) shows it in a
 * frame over this page, so no tab and no window opens. Not a secret.
 */
export function embedUrlFor(claimUrl: string | null | undefined): string | null {
  if (!claimUrl) return null;
  try {
    const target = new URL(claimUrl);
    if (!target.pathname.startsWith("/claim/")) return null;
    target.pathname = `/embed${target.pathname}`;
    return target.toString();
  } catch {
    return null;
  }
}

export function claimUrlWithReturn(claimUrl: string, returnTo: string): string {
  const target = new URL(claimUrl);
  target.searchParams.set("return_to", returnTo.split("#")[0] || returnTo);
  return target.toString();
}
