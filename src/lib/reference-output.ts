import { buildReferences } from "./references";

import type { ReferenceNode } from "./references";
import type { SanityContentNode, SanityTextBlock } from "./sanity/types";

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function referenceOutput(body: SanityContentNode[], html = false) {
  const refs = buildReferences(body);
  if (!refs.sources) return "";
  const text = (value: string) => (html ? escape(value) : value);
  const link = (label: string, url: string) =>
    html ? `<a href="${escape(url)}">${text(label)}</a>` : `${label} (${url})`;
  function spans(block: SanityTextBlock): string {
    return block.children
      .map((child) => {
        if (child._type === "referencePlacement") {
          const { entry, words, punctuation = "" } = child as ReferenceNode;
          const label = words ? spans(words) : "";
          if (!entry) return label + punctuation;
          return `${
            (html
              ? `<a href="${escape(entry.url)}">${label || text(entry.title)}</a>`
              : `${label || entry.title} (${entry.url})`) + punctuation
          }[${entry.number}]`;
        }
        if (typeof child.text !== "string") return "";
        const def = block.markDefs?.find(
          (d) => d._type === "link" && Array.isArray(child.marks) && child.marks.includes(d._key),
        );
        return typeof def?.href === "string" && /^(https?:|mailto:|tel:)/i.test(def.href)
          ? link(child.text, def.href)
          : text(child.text);
      })
      .join("");
  }
  const parts = refs.content.map((block) => {
    if (block._type === "block") return spans(block);
    if (block._type === "unfurl") {
      const sources = [
        ...(block.sources || []),
        ...(block.sources?.length === 1 ? (block.lines || []).map((l) => l.source) : []),
      ];
      return sources
        .flatMap((s) => (s && refs.entries.has(s._id) ? [link(s.title, s.url)] : []))
        .join(html ? "<br>" : "\n");
    }
    return text((block._type === "code" ? block.code : block.caption) || "");
  });
  const rows = refs.rows.map((r) =>
    [
      link(r.title, r.url),
      ...r.placements
        .filter((p) => p.quote)
        .map((p) =>
          text(`${p.paragraph ? `¶${String(p.paragraph).padStart(2, "0")} ` : ""}“${p.quote}”`),
        ),
    ].join(html ? "<br>" : "\n"),
  );
  return html
    ? `${parts.map((p) => `<p>${p}</p>`).join("")}<ol>${rows
        .map((r) => `<li>${r}</li>`)
        .join("")}</ol>`
    : [...parts, ...rows.map((r, i) => `[${i + 1}] ${r}`)].join("\n\n");
}
