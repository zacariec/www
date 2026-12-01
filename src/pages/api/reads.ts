import { env } from "cloudflare:workers";

import {
  CommentError,
  getReader,
  json,
  requestJson,
  requireReader,
  requireSameOrigin,
} from "@/lib/comments/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { classifyReadBucket, readReportSchema } from "@/lib/read-tracking";

import type { APIRoute } from "astro";

export const prerender = false;

async function hashIp(value: string): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function resolveOptionalReader(request: Request) {
  try {
    return await getReader(request, env);
  } catch {
    return null;
  }
}

export const POST: APIRoute = async ({ request }) => {
  try {
    requireSameOrigin(request, env);

    const ip = request.headers.get("cf-connecting-ip") ?? new URL(request.url).hostname;
    const allowed = await checkRateLimit(env.DB, `reads:${await hashIp(ip)}`, 60, 60_000);
    if (!allowed) return json({ error: "Too many read updates." }, 429);

    const parsed = readReportSchema.safeParse(await requestJson(request));
    if (!parsed.success) return json({ error: "Invalid read report." }, 400);

    const report = parsed.data;
    const reader = await resolveOptionalReader(request);
    const now = Date.now();

    const existing = await env.DB.prepare(
      `SELECT words_read, total_words, paragraphs_read, total_paragraphs,
              max_scroll_pct, active_seconds, last_paragraph_idx,
              highlighted_count, reference_clicks, commented
       FROM article_reads WHERE visit_id = ? LIMIT 1`,
    )
      .bind(report.visitId)
      .first<{
        words_read: number;
        total_words: number;
        paragraphs_read: number;
        total_paragraphs: number;
        max_scroll_pct: number;
        active_seconds: number;
        last_paragraph_idx: number;
        highlighted_count: number;
        reference_clicks: number;
        commented: number;
      }>();

    const totalWords = Math.max(existing?.total_words ?? 0, report.totalWords);
    const wordsRead = Math.min(totalWords, Math.max(existing?.words_read ?? 0, report.wordsRead));
    const totalParagraphs = Math.max(existing?.total_paragraphs ?? 0, report.totalParagraphs);
    const paragraphsRead = Math.min(
      totalParagraphs,
      Math.max(existing?.paragraphs_read ?? 0, report.paragraphsRead),
    );
    const maxScrollPct = Math.max(existing?.max_scroll_pct ?? 0, report.maxScrollPct);
    const activeSeconds = Math.max(existing?.active_seconds ?? 0, report.activeSeconds);
    const lastParagraphIdx = Math.max(existing?.last_paragraph_idx ?? 0, report.lastParagraphIdx);
    const highlightedCount = Math.max(existing?.highlighted_count ?? 0, report.highlightedCount);
    const referenceClicks = Math.max(existing?.reference_clicks ?? 0, report.referenceClicks);
    const commented = Math.max(existing?.commented ?? 0, report.commented ? 1 : 0);

    const bucket = classifyReadBucket({
      wordsRead,
      totalWords,
      maxScrollPct,
      activeSeconds,
    });

    await env.DB.prepare(
      `INSERT INTO article_reads (
         visit_id, slug, user_id, reader_handle, reader_provider,
         words_read, total_words, paragraphs_read, total_paragraphs,
         max_scroll_pct, active_seconds, last_paragraph_idx, bucket,
         highlighted_count, reference_clicks, commented, started_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(visit_id) DO UPDATE SET
         user_id = COALESCE(article_reads.user_id, excluded.user_id),
         reader_handle = COALESCE(article_reads.reader_handle, excluded.reader_handle),
         reader_provider = COALESCE(article_reads.reader_provider, excluded.reader_provider),
         words_read = excluded.words_read,
         total_words = excluded.total_words,
         paragraphs_read = excluded.paragraphs_read,
         total_paragraphs = excluded.total_paragraphs,
         max_scroll_pct = excluded.max_scroll_pct,
         active_seconds = excluded.active_seconds,
         last_paragraph_idx = excluded.last_paragraph_idx,
         bucket = excluded.bucket,
         highlighted_count = excluded.highlighted_count,
         reference_clicks = excluded.reference_clicks,
         commented = excluded.commented,
         updated_at = excluded.updated_at`,
    )
      .bind(
        report.visitId,
        report.slug,
        reader?.id ?? null,
        reader?.author.handle ?? null,
        reader?.author.provider ?? null,
        wordsRead,
        totalWords,
        paragraphsRead,
        totalParagraphs,
        maxScrollPct,
        activeSeconds,
        lastParagraphIdx,
        bucket,
        highlightedCount,
        referenceClicks,
        commented,
        now,
        now,
      )
      .run();

    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof CommentError) return json({ error: error.message }, error.status);
    console.error(
      "[reads] failed to record visit:",
      error instanceof Error ? error.message : error,
    );
    return json({ error: "Read tracking is temporarily unavailable." }, 503);
  }
};

export const GET: APIRoute = async ({ request, url }) => {
  try {
    const reader = await requireReader(request, env);
    if (!reader.author.isAuthor) {
      return json({ error: "Author access required." }, 403);
    }

    const rawSlug = url.searchParams.get("slug")?.trim();
    const slug = rawSlug && rawSlug.length > 0 ? rawSlug : null;

    if (slug) {
      const [summaryRows, dropoffRows, recentRows] = await Promise.all([
        env.DB.prepare(
          `SELECT bucket, COUNT(*) AS visits,
                  ROUND(AVG(active_seconds)) AS avg_active_seconds,
                  ROUND(AVG(CASE WHEN total_words > 0 THEN (words_read * 100.0) / total_words ELSE 0 END)) AS avg_read_pct
           FROM article_reads
           WHERE slug = ?
           GROUP BY bucket`,
        )
          .bind(slug)
          .all(),
        env.DB.prepare(
          `SELECT last_paragraph_idx AS paragraph, COUNT(*) AS readers
           FROM article_reads
           WHERE slug = ? AND bucket = 'partial' AND last_paragraph_idx > 0
           GROUP BY last_paragraph_idx
           ORDER BY last_paragraph_idx ASC`,
        )
          .bind(slug)
          .all(),
        env.DB.prepare(
          `SELECT visit_id, reader_handle, reader_provider, bucket,
                  words_read, total_words, paragraphs_read, total_paragraphs,
                  max_scroll_pct, active_seconds, last_paragraph_idx,
                  highlighted_count, reference_clicks, commented, updated_at
           FROM article_reads
           WHERE slug = ?
           ORDER BY updated_at DESC
           LIMIT 50`,
        )
          .bind(slug)
          .all(),
      ]);

      return json({
        slug,
        buckets: summaryRows.results ?? [],
        dropoff: dropoffRows.results ?? [],
        recent: recentRows.results ?? [],
      });
    }

    const overview = await env.DB.prepare(
      `SELECT slug,
              COUNT(*) AS visits,
              SUM(CASE WHEN bucket = 'finished' THEN 1 ELSE 0 END) AS finished,
              SUM(CASE WHEN bucket = 'partial' THEN 1 ELSE 0 END) AS partial,
              SUM(CASE WHEN bucket = 'skimmed' THEN 1 ELSE 0 END) AS skimmed,
              SUM(CASE WHEN bucket = 'bounced' THEN 1 ELSE 0 END) AS bounced,
              COUNT(DISTINCT user_id) AS signed_in_readers,
              ROUND(AVG(active_seconds)) AS avg_active_seconds
       FROM article_reads
       GROUP BY slug
       ORDER BY MAX(updated_at) DESC
       LIMIT 50`,
    ).all();

    return json({ articles: overview.results ?? [] });
  } catch (error) {
    if (error instanceof CommentError) return json({ error: error.message }, error.status);
    console.error("[reads] failed to query stats:", error instanceof Error ? error.message : error);
    return json({ error: "Read analytics are temporarily unavailable." }, 503);
  }
};
