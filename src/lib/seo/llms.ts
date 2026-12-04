import { postHref, postId } from "@/lib/post";
import { buildReferences } from "@/lib/references";

import type { ReferenceNode } from "@/lib/references";
import type {
  SanityContentNode,
  SanityPost,
  SanityRoll,
  SanitySessionTape,
  SanitySiteConfig,
  SanityTextBlock,
} from "@/lib/sanity/types";

function formatIsoDate(value: string): string {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : value.slice(0, 10);
}

function renderInlineSpans(block: SanityTextBlock): string {
  return (block.children ?? [])
    .map((child) => {
      if (child._type === "referencePlacement") {
        const { entry, words, punctuation = "" } = child as ReferenceNode;
        const label = words ? renderInlineSpans(words) : "";
        if (!entry) return label + punctuation;
        return `[${label || entry.title}](${entry.url})${punctuation}[${entry.number}]`;
      }
      if (typeof child.text !== "string") return "";
      const def = block.markDefs?.find(
        (d) => d._type === "link" && Array.isArray(child.marks) && child.marks.includes(d._key),
      );
      if (typeof def?.href === "string" && /^(https?:|mailto:|tel:)/i.test(def.href)) {
        return `[${child.text}](${def.href})`;
      }
      return child.text;
    })
    .join("");
}

function renderSessionMarkdown(content: SanityContentNode[]): string {
  const refs = buildReferences(content);
  const blocks: string[] = [];

  for (const node of refs.content) {
    if (node._type === "block") {
      const text = renderInlineSpans(node).trim();
      if (!text) continue;
      if (node.style === "h2") blocks.push(`### ${text}`);
      else if (node.style === "h3") blocks.push(`#### ${text}`);
      else if (node.style === "h4") blocks.push(`##### ${text}`);
      else if (node.style === "blockquote") blocks.push(`> ${text.replace(/\n+/g, "\n> ")}`);
      else blocks.push(text);
    } else if (node._type === "code" && node.code) {
      const lang = node.language && node.language !== "text" ? node.language : "";
      const header = node.filename ? `// ${node.filename}\n` : "";
      blocks.push(`\`\`\`${lang}\n${header}${node.code.trimEnd()}\n\`\`\``);
    } else if (node._type === "unfurl") {
      const sources = [
        ...(node.sources || []),
        ...(node.sources?.length === 1 ? (node.lines || []).map((line) => line.source) : []),
      ];
      const items = sources
        .filter((source): source is NonNullable<typeof source> => Boolean(source?.url))
        .map((source) => `- [${source.title}](${source.url})`);
      if (items.length > 0) blocks.push(items.join("\n"));
    } else if (node._type === "image" && (node.caption || node.alt)) {
      blocks.push(`*[Image: ${node.caption || node.alt}]*`);
    }
  }

  if (refs.rows.length > 0) {
    const refLines = refs.rows.map((row, index) => `${index + 1}. [${row.title}](${row.url})`);
    blocks.push(`### References\n\n${refLines.join("\n")}`);
  }

  return blocks.join("\n\n");
}

function renderRollMarkdown(roll: SanityRoll): string {
  const sections: string[] = [];
  if (roll.dek) sections.push(roll.dek);
  for (const group of roll.groups) {
    if (group.title) sections.push(`### ${group.title}`);
    const frameLines = group.frames
      .map((frame) => frame.caption || frame.alt)
      .filter(Boolean)
      .map((line) => `- ${line}`);
    if (frameLines.length > 0) sections.push(frameLines.join("\n"));
  }
  return sections.join("\n\n");
}

function splitPosts(posts: readonly SanityPost[]): {
  sessions: SanitySessionTape[];
  rolls: SanityRoll[];
} {
  const sessions: SanitySessionTape[] = [];
  const rolls: SanityRoll[] = [];
  for (const post of posts) {
    if (!post.slug) continue;
    if (post.kind === "roll") rolls.push(post);
    else sessions.push(post);
  }
  return { sessions, rolls };
}

function headerLines(origin: string, config: SanitySiteConfig): string[] {
  const base = origin.replace(/\/+$/, "");
  const siteName = config.siteName || "zcarr.dev";
  const lines: string[] = [
    `# ${siteName}`,
    "",
    `> ${config.siteDescription}`,
    "",
    `${config.author} is a software engineer writing long-form sessions, build tapes, photo rolls, and timeline notes on code, systems, AI, design, and work at ${base}.`,
  ];

  if (config.readme && config.readme.trim() !== config.siteDescription.trim()) {
    lines.push("", config.readme.trim());
  }

  if (config.socials.length > 0) {
    lines.push(
      "",
      `Links: ${config.socials.map((social) => `[${social.label}](${social.url})`).join(" · ")}`,
    );
  }

  return lines;
}

export function buildLlmsTxt(
  origin: string,
  config: SanitySiteConfig,
  posts: readonly SanityPost[],
): string {
  const base = origin.replace(/\/+$/, "");
  const { sessions, rolls } = splitPosts(posts);
  const lines: string[] = [
    ...headerLines(base, config),
    "",
    "## Main Pages",
    "",
    `- [Index](${base}/): Home page and latest sessions`,
    `- [Sessions](${base}/sessions): Complete archive of sessions, build tapes, and photo rolls`,
    `- [Timeline](${base}/timeline): Chronological stream of sessions and short thoughts`,
    `- [RSS Feed](${base}/rss.xml): Full RSS 2.0 feed`,
    `- [Full Text Index](${base}/llms-full.txt): Full markdown content of all published posts`,
  ];

  if (sessions.length > 0) {
    lines.push("", "## Sessions & Tapes", "");
    for (const session of sessions) {
      const url = `${base}${postHref(session)}`;
      const summary = session.seo?.description || session.subtitle || session.excerpt;
      const meta = [
        postId(session),
        session.kind === "tape" ? "Tape" : "Session",
        formatIsoDate(session.date),
        `${session.readTime} min read`,
        ...(session.tags.length > 0 ? [session.tags.join(", ")] : []),
      ].join(" · ");
      lines.push(`- [${session.title}](${url}) (${meta})${summary ? `: ${summary}` : ""}`);
    }
  }

  if (rolls.length > 0) {
    lines.push("", "## Photo Rolls", "");
    for (const roll of rolls) {
      const url = `${base}${postHref(roll)}`;
      const summary = roll.seo?.description || roll.dek || roll.excerpt;
      const meta = [
        postId(roll),
        "Roll",
        formatIsoDate(roll.date),
        `${roll.frameCount} frames`,
      ].join(" · ");
      lines.push(`- [${roll.title}](${url}) (${meta})${summary ? `: ${summary}` : ""}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

export function buildLlmsFullTxt(
  origin: string,
  config: SanitySiteConfig,
  posts: readonly SanityPost[],
): string {
  const base = origin.replace(/\/+$/, "");
  const { sessions, rolls } = splitPosts(posts);
  const lines: string[] = [...headerLines(base, config), "", `Concise index: ${base}/llms.txt`];

  for (const session of sessions) {
    const url = `${base}${postHref(session)}`;
    const body = renderSessionMarkdown(session.content);
    lines.push(
      "",
      "---",
      "",
      `## ${session.title}`,
      "",
      `- URL: ${url}`,
      `- ID: ${postId(session)} (${session.kind === "tape" ? "Tape" : "Session"})`,
      `- Published: ${formatIsoDate(session.date)}`,
      ...(session.dateModified && session.dateModified !== session.date
        ? [`- Updated: ${formatIsoDate(session.dateModified)}`]
        : []),
      `- Read time: ${session.readTime} min (${session.wordCount} words)`,
      ...(session.tags.length > 0 ? [`- Topics: ${session.tags.join(", ")}`] : []),
      ...(session.subtitle ? [`- Subtitle: ${session.subtitle}`] : []),
      "",
      body || session.excerpt || "",
    );
  }

  for (const roll of rolls) {
    const url = `${base}${postHref(roll)}`;
    const body = renderRollMarkdown(roll);
    lines.push(
      "",
      "---",
      "",
      `## ${roll.title}`,
      "",
      `- URL: ${url}`,
      `- ID: ${postId(roll)} (Photo Roll)`,
      `- Published: ${formatIsoDate(roll.date)}`,
      `- Frames: ${roll.frameCount}`,
      "",
      body || roll.excerpt || "",
    );
  }

  return `${lines.join("\n")}\n`;
}
