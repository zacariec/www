import { getAllPosts, getAllTimelineEntries, getSiteConfig } from "@/lib/sanity/fetch";
import { siteOrigin } from "@/lib/seo/og-image";
import { buildSitemapXml } from "@/lib/seo/sitemap";

import type { APIRoute } from "astro";

export const GET: APIRoute = async () => {
  const [posts, timeline, config] = await Promise.all([
    getAllPosts(),
    getAllTimelineEntries(),
    getSiteConfig(),
  ]);
  const origin = siteOrigin(config);
  const xml = buildSitemapXml(origin, posts, timeline[0]?.date);

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
};
