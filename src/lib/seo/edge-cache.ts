export const CACHE_CONTROL_VALUE = "public, s-maxage=60, stale-while-revalidate=300";

export const NO_CACHE_PREFIXES = [
  "/studio",
  "/api/",
  "/preview/",
  "/preferences",
  "/unsubscribe",
  "/og/render",
] as const;

const BYPASS_COOKIE_PATTERN = /(?:^|;\s*)(?:__Secure-)?(?:better-auth\.|__sanity_preview=)/i;
const BYPASS_QUERY_KEYS = [
  "preview",
  "draft",
  "sanity-preview-perspective",
  "sanity-preview-secret",
] as const;

export function shouldCachePath(pathname: string): boolean {
  return !NO_CACHE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function shouldBypassEdgeCache(request: Request, url: URL): boolean {
  const cookieHeader = request.headers.get("cookie");
  if (cookieHeader && BYPASS_COOKIE_PATTERN.test(cookieHeader)) return true;

  for (const key of BYPASS_QUERY_KEYS) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== "" && value !== "0" && value !== "false") {
      return true;
    }
  }
  return false;
}

export function buildEdgeCacheKey(url: URL): Request {
  return new Request(url.href, { method: "GET" });
}

export function isCacheableHtmlResponse(response: Response): boolean {
  if (response.status !== 200) return false;
  if (response.headers.get("set-cookie")) return false;

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return false;

  const existingControl = response.headers.get("cache-control")?.toLowerCase() ?? "";
  if (existingControl.includes("private") || existingControl.includes("no-store")) {
    return false;
  }
  return true;
}

export function getDefaultEdgeCache(): Cache | null {
  try {
    if (typeof caches === "undefined") return null;
    const storage = caches as unknown as { default?: Cache };
    return storage.default ?? null;
  } catch {
    return null;
  }
}
