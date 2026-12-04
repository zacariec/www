import { postHref } from "@/lib/post";

import type { SanityPost } from "@/lib/sanity/types";

const XML_REPLACEMENTS: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => XML_REPLACEMENTS[character]);
}

function formatLastmod(value?: string): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : undefined;
}

function newestDate(dates: (string | undefined)[]): string | undefined {
  let latestMs = -Infinity;
  let latestIso: string | undefined;
  for (const value of dates) {
    const iso = formatLastmod(value);
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (ms > latestMs) {
      latestMs = ms;
      latestIso = iso;
    }
  }
  return latestIso;
}

interface SitemapEntry {
  loc: string;
  lastmod?: string;
}

export function buildSitemapXml(
  origin: string,
  posts: readonly SanityPost[],
  latestTimelineDate?: string,
): string {
  const base = origin.replace(/\/+$/, "");
  const latestPostDate = newestDate(posts.map((post) => post.dateModified ?? post.date));
  const latestHomeDate = newestDate([latestPostDate, latestTimelineDate]);

  const entries: SitemapEntry[] = [
    { loc: `${base}/`, lastmod: latestHomeDate },
    { loc: `${base}/sessions`, lastmod: latestPostDate },
    { loc: `${base}/timeline`, lastmod: formatLastmod(latestTimelineDate) ?? latestPostDate },
  ];

  for (const post of posts) {
    if (!post.slug) continue;
    entries.push({
      loc: `${base}${postHref(post)}`,
      lastmod: formatLastmod(post.dateModified ?? post.date),
    });
  }

  const urls = entries
    .map(
      (entry) =>
        `  <url><loc>${escapeXml(entry.loc)}</loc>${entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : ""}</url>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
