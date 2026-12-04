import { describe, expect, test } from "bun:test";

import { deriveSession } from "@/lib/session";

import { isCacheableHtmlResponse, shouldBypassEdgeCache, shouldCachePath } from "./edge-cache";
import { homeJsonLd, sessionTapeJsonLd } from "./jsonld";
import { buildLlmsFullTxt, buildLlmsTxt } from "./llms";
import { buildSitemapXml } from "./sitemap";

import type {
  SanityPost,
  SanityRoll,
  SanitySessionTape,
  SanitySiteConfig,
} from "@/lib/sanity/types";

const config: SanitySiteConfig = {
  navItems: [],
  headline: ["Getting it", "out there."],
  readme: "Sessions are me writing.",
  tickerEnabled: true,
  socials: [
    { label: "GitHub", url: "https://github.com/zacariec" },
    { label: "X", url: "https://x.com/zc_carr" },
  ],
  toneShift: 1,
  pageTransition: "radial",
  displayVersion: "v3",
  moderationDefault: "approved",
  siteName: "zcarr.dev",
  siteDescription: "Sessions on code, systems, and work.",
  siteUrl: "https://zcarr.dev",
  author: "Zacarie Carr",
};

const session: SanitySessionTape = deriveSession(
  {
    _id: "session-1",
    title: "All in or nothing",
    slug: "all-in-or-nothing",
    subtitle: "Shipping fast without breaking things",
    publishedAt: "2026-11-20T00:00:00.000Z",
    dateModified: "2026-11-25T12:00:00.000Z",
    kind: "tape",
    state: "edited",
    tags: ["code", "systems"],
    seo: {
      title: "Custom SEO Title",
      description: "Custom SEO description for search snippets.",
    },
    content: [
      {
        _type: "block",
        _key: "b1",
        style: "h2",
        children: [{ _type: "span", _key: "s1", text: "Why it matters", marks: [] }],
        markDefs: [],
      },
      {
        _type: "block",
        _key: "b2",
        style: "normal",
        children: [{ _type: "span", _key: "s2", text: "Hello world from a session.", marks: [] }],
        markDefs: [],
      },
    ],
  },
  12,
);

const roll: SanityRoll = {
  _id: "roll-1",
  title: "Tokyo Film Roll",
  slug: "tokyo-film-roll",
  kind: "roll",
  number: 1,
  date: "2026-10-15T00:00:00.000Z",
  dateModified: "2026-10-15T00:00:00.000Z",
  dek: "35mm frames from Shinjuku.",
  subtitle: "35mm frames from Shinjuku.",
  excerpt: "35mm frames from Shinjuku.",
  meta: [],
  groupLabel: "Day",
  groups: [
    {
      _key: "g1",
      title: "Day 1",
      frames: [
        {
          _key: "f1",
          image: { asset: { _ref: "image-abc-1200x800-jpg" } },
          alt: "Rainy alley in Shinjuku",
          caption: "Midnight rain in Omoide Yokocho",
          size: "full",
          aspect: "3:2",
        },
      ],
    },
  ],
  layout: "sheet",
  coverSeed: 1,
  frameCount: 1,
};

const posts: SanityPost[] = [session, roll];

describe("buildSitemapXml", () => {
  test("includes public routes, sessions, and rolls with lastmod and excludes private routes", () => {
    const xml = buildSitemapXml("https://zcarr.dev/", posts, "2026-11-30T00:00:00.000Z");

    expect(xml).toContain("<loc>https://zcarr.dev/</loc>");
    expect(xml).toContain("<loc>https://zcarr.dev/sessions</loc>");
    expect(xml).toContain("<loc>https://zcarr.dev/timeline</loc>");
    expect(xml).toContain(
      "<loc>https://zcarr.dev/sessions/all-in-or-nothing</loc><lastmod>2026-11-25T12:00:00.000Z</lastmod>",
    );
    expect(xml).toContain(
      "<loc>https://zcarr.dev/rolls/tokyo-film-roll</loc><lastmod>2026-10-15T00:00:00.000Z</lastmod>",
    );

    expect(xml).not.toContain("/preferences");
    expect(xml).not.toContain("/unsubscribe");
    expect(xml).not.toContain("/preview");
    expect(xml).not.toContain("/studio");
    expect(xml).not.toContain("/api");
  });
});

describe("llms.txt builders", () => {
  test("buildLlmsTxt lists main pages, sessions, and rolls", () => {
    const output = buildLlmsTxt("https://zcarr.dev", config, posts);

    expect(output).toContain("# zcarr.dev");
    expect(output).toContain("## Main Pages");
    expect(output).toContain("## Sessions & Tapes");
    expect(output).toContain("[All in or nothing](https://zcarr.dev/sessions/all-in-or-nothing)");
    expect(output).toContain("Custom SEO description for search snippets.");
    expect(output).toContain("## Photo Rolls");
    expect(output).toContain("[Tokyo Film Roll](https://zcarr.dev/rolls/tokyo-film-roll)");
  });

  test("buildLlmsFullTxt renders session body markdown and roll captions", () => {
    const output = buildLlmsFullTxt("https://zcarr.dev", config, posts);

    expect(output).toContain("### Why it matters");
    expect(output).toContain("Hello world from a session.");
    expect(output).toContain("- Midnight rain in Omoide Yokocho");
  });
});

describe("JSON-LD & session SEO overrides", () => {
  test("Person schema includes description and knowsAbout", () => {
    const home = homeJsonLd(config);
    const personNode = home["@graph"].find((node) => node["@type"] === "Person") as Record<
      string,
      unknown
    >;

    expect(personNode.description).toBe(config.siteDescription);
    expect(Array.isArray(personNode.knowsAbout)).toBe(true);
    expect((personNode.knowsAbout as string[]).length).toBeGreaterThan(3);
  });

  test("sessionTapeJsonLd respects optional seo title and description overrides", () => {
    const ld = sessionTapeJsonLd(session, config);
    const posting = ld["@graph"].find((node) => node["@type"] === "BlogPosting") as Record<
      string,
      unknown
    >;

    expect(posting.headline).toBe("Custom SEO Title");
    expect(posting.description).toBe("Custom SEO description for search snippets.");
  });

  test("deriveSession omits blank seo overrides", () => {
    const blank = deriveSession({
      _id: "session-2",
      title: "Plain",
      slug: "plain",
      seo: { title: "   ", description: "" },
    });

    expect(blank.seo).toBeUndefined();
  });
});

describe("Worker edge cache policy", () => {
  test("allows public routes and excludes private/interactive prefixes", () => {
    expect(shouldCachePath("/")).toBe(true);
    expect(shouldCachePath("/sessions")).toBe(true);
    expect(shouldCachePath("/sessions/all-in-or-nothing")).toBe(true);
    expect(shouldCachePath("/rolls/tokyo-film-roll")).toBe(true);

    expect(shouldCachePath("/studio")).toBe(false);
    expect(shouldCachePath("/studio/structure")).toBe(false);
    expect(shouldCachePath("/api/reads")).toBe(false);
    expect(shouldCachePath("/preview/sessions/draft")).toBe(false);
    expect(shouldCachePath("/preferences")).toBe(false);
    expect(shouldCachePath("/unsubscribe")).toBe(false);
  });

  test("bypasses cache for Better Auth cookies, Sanity preview cookies, and preview query params", () => {
    const url = new URL("https://zcarr.dev/sessions/all-in-or-nothing");
    expect(shouldBypassEdgeCache(new Request(url), url)).toBe(false);
    expect(
      shouldBypassEdgeCache(new Request(url, { headers: { cookie: "theme=dark" } }), url),
    ).toBe(false);

    expect(
      shouldBypassEdgeCache(
        new Request(url, { headers: { cookie: "better-auth.session_token=abc" } }),
        url,
      ),
    ).toBe(true);
    expect(
      shouldBypassEdgeCache(
        new Request(url, { headers: { cookie: "__Secure-better-auth.session_token=abc" } }),
        url,
      ),
    ).toBe(true);
    expect(
      shouldBypassEdgeCache(new Request(url, { headers: { cookie: "__sanity_preview=1" } }), url),
    ).toBe(true);

    const previewUrl = new URL("https://zcarr.dev/sessions/all-in-or-nothing?preview=1");
    expect(shouldBypassEdgeCache(new Request(previewUrl), previewUrl)).toBe(true);
  });

  test("only caches 200 text/html responses without Set-Cookie or private/no-store", () => {
    expect(
      isCacheableHtmlResponse(
        new Response("<h1>ok</h1>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      ),
    ).toBe(true);
    expect(
      isCacheableHtmlResponse(
        new Response("<h1>ok</h1>", {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "set-cookie": "better-auth.session_token=x",
          },
        }),
      ),
    ).toBe(false);
    expect(
      isCacheableHtmlResponse(
        new Response("{}", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    ).toBe(false);
    expect(
      isCacheableHtmlResponse(
        new Response("<h1>ok</h1>", {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "private, no-store",
          },
        }),
      ),
    ).toBe(false);
  });
});
