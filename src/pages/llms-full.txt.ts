import { getAllPosts, getSiteConfig } from "@/lib/sanity/fetch";
import { buildLlmsFullTxt } from "@/lib/seo/llms";
import { siteOrigin } from "@/lib/seo/og-image";

import type { APIRoute } from "astro";

export const GET: APIRoute = async () => {
  const [posts, config] = await Promise.all([getAllPosts(), getSiteConfig()]);
  const body = buildLlmsFullTxt(siteOrigin(config), config, posts);

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
};
