/**
 * Legacy route redirects, trailing-slash normalization, and Worker edge caching for SSR pages.
 *
 * Why this exists
 * ---------------
 * `zcarr.dev` runs on a Cloudflare Workers Custom Domain (`custom_domain: true`),
 * which executes before zone proxy Cache Rules. We use `caches.default` directly
 * in the Worker so public GET/HEAD HTML responses are served from the edge for
 * ~60s (`s-maxage=60, stale-while-revalidate=300`) without round-tripping to
 * Sanity on every visit.
 *
 * Opt-outs
 * --------
 *  - Non-GET/HEAD (POST, etc.) — never cache
 *  - Studio, preview routes, API, auth, preferences, unsubscribe — personalised or interactive
 *  - Requests carrying auth (`better-auth.*`) or Sanity preview (`__sanity_preview`) cookies
 *    or non-empty preview query params — bypass cache (`X-Edge-Cache: BYPASS`)
 *  - Non-200 responses or responses with `Set-Cookie` / `private` / `no-store` — never cache
 */
import { defineMiddleware } from "astro:middleware";
import { waitUntil } from "cloudflare:workers";

import {
  buildEdgeCacheKey,
  CACHE_CONTROL_VALUE,
  getDefaultEdgeCache,
  isCacheableHtmlResponse,
  shouldBypassEdgeCache,
  shouldCachePath,
} from "@/lib/seo/edge-cache";

const SAFE_METHODS: Record<string, true | undefined> = { GET: true, HEAD: true, OPTIONS: true };
const FORM_CONTENT_TYPES = [
  "application/x-www-form-urlencoded",
  "multipart/form-data",
  "text/plain",
];

const NO_INDEX_ROUTES = [
  "/studio",
  "/preview",
  "/api",
  "/preferences",
  "/unsubscribe",
  "/og/render",
];

const PRESERVE_TRAILING_SLASH_PREFIXES = ["/studio", "/api"] as const;

function shouldNormalizeTrailingSlash(pathname: string): boolean {
  if (pathname.length <= 1 || !pathname.endsWith("/")) return false;
  return !PRESERVE_TRAILING_SLASH_PREFIXES.some(
    (prefix) => pathname === `${prefix}/` || pathname.startsWith(`${prefix}/`),
  );
}

export const onRequest = defineMiddleware(async (context, next) => {
  // Preserve Astro's form CSRF protection while allowing RFC 8058 mail clients,
  // which cannot send a same-site Origin. That one route verifies a signed token.
  const signedUnsubscribe =
    context.request.method === "POST" &&
    context.url.pathname === "/api/newsletter/unsubscribe-token";
  if (
    !context.isPrerendered &&
    SAFE_METHODS[context.request.method] !== true &&
    !signedUnsubscribe
  ) {
    const contentType = context.request.headers.get("content-type")?.toLowerCase();
    const formLike =
      contentType === undefined || FORM_CONTENT_TYPES.some((type) => contentType.includes(type));
    if (formLike && context.request.headers.get("origin") !== context.url.origin) {
      return new Response(`Cross-site ${context.request.method} form submissions are forbidden`, {
        status: 403,
      });
    }
  }

  // Redirect at runtime: generated asset rules append /index.html to dynamic
  // destinations, but sessions are SSR routes rather than static HTML files.
  const { pathname, search } = context.url;
  const isReadMethod = context.request.method === "GET" || context.request.method === "HEAD";
  if (pathname === "/sitemap-index.xml" || pathname === "/sitemap-0.xml") {
    return context.redirect("/sitemap.xml", 301);
  }
  if (pathname === "/about" || pathname === "/about/") {
    return context.redirect(`/${search}`, 301);
  }
  if (pathname === "/blog" || pathname.startsWith("/blog/")) {
    const rest = pathname.slice("/blog".length).replace(/\/+$/, "");
    return context.redirect(`/sessions${rest}${search}`, 301);
  }
  if (isReadMethod && shouldNormalizeTrailingSlash(pathname)) {
    const normalized = pathname.replace(/\/+$/, "") || "/";
    return context.redirect(`${normalized}${search}`, 301);
  }

  const pathCacheable = isReadMethod && shouldCachePath(pathname);
  const bypassEdgeCache = pathCacheable && shouldBypassEdgeCache(context.request, context.url);
  const edgeCache = pathCacheable && !bypassEdgeCache ? getDefaultEdgeCache() : null;
  const cacheKey = edgeCache ? buildEdgeCacheKey(context.url) : null;

  if (edgeCache && cacheKey) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set("X-Edge-Cache", "HIT");
        return new Response(context.request.method === "HEAD" ? null : cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers,
        });
      }
    } catch {
      // Cache lookup failures must fall through to normal SSR rendering.
    }
  }

  let response = await next();
  if (
    response.status === 404 ||
    NO_INDEX_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))
  ) {
    // Auth handlers may return immutable redirect headers; preserve the response while adding policy.
    response = new Response(response.body, response);
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  if (!pathCacheable) return response;

  const contentType = response.headers.get("content-type") ?? "";
  if (bypassEdgeCache && response.status === 200 && contentType.includes("text/html")) {
    response = new Response(response.body, response);
    response.headers.set("X-Edge-Cache", "BYPASS");
    return response;
  }

  if (!isCacheableHtmlResponse(response)) return response;

  response = new Response(response.body, response);
  if (!response.headers.get("cache-control")) {
    response.headers.set("cache-control", CACHE_CONTROL_VALUE);
  }

  if (context.request.method === "GET" && edgeCache && cacheKey) {
    const responseToCache = response.clone();
    try {
      waitUntil(edgeCache.put(cacheKey, responseToCache).catch(() => undefined));
    } catch {
      // Outside the Workers runtime (e.g., local dev), fall back to best-effort async put.
      await edgeCache.put(cacheKey, responseToCache).catch(() => undefined);
    }
    response.headers.set("X-Edge-Cache", "MISS");
  }

  return response;
});
