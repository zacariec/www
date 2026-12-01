import { TONES } from "./session";

import type { PortableTextSpan, TypedObject } from "@portabletext/types";

import type { SanityContentNode, SanityTextBlock, Source } from "./sanity/types";
import type { Tone } from "./session";

export interface ReferenceEntry extends Source {
  number: number;
  domain: string;
  seed: number;
  tone: Tone;
  placements: { paragraph: number | null; quote?: string }[];
}
export interface ReferenceNode extends TypedObject {
  _type: "referencePlacement";
  entry?: ReferenceEntry;
  quote?: string;
  words?: SanityTextBlock;
  punctuation?: string;
}
/* eslint-disable no-bitwise -- FNV-1a requires unsigned 32-bit arithmetic. */
export function domainHash(domain: string) {
  let hash = 0x811c9dc5;
  for (const character of domain) hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193);
  return hash >>> 0;
}

/* eslint-enable no-bitwise */
export function buildReferences(body: SanityContentNode[]) {
  const entries = new Map<string, ReferenceEntry>();
  function register(source?: Source | null) {
    if (!source?._id || source.draftOnly || !source.title) return;
    let url: URL;
    try {
      url = new URL(source.url);
    } catch {
      return;
    }
    if (!["http:", "https:"].includes(url.protocol)) return;
    const prior = entries.get(source._id);
    if (prior) return prior;
    const domain = url.hostname.replace(/^www\./, "");
    const seed = domainHash(domain);
    const entry: ReferenceEntry = {
      ...source,
      domain,
      seed,
      tone: TONES[seed % TONES.length],
      number: entries.size + 1,
      placements: [],
    };
    entries.set(source._id, entry);
    return entry;
  }
  let paragraphNumber = 0;
  const content = body.map((block) => {
    if (block._type === "unfurl") {
      for (const source of block.sources || []) register(source);
      if (block.sources?.length === 1) for (const line of block.lines || []) register(line.source);
      return block;
    }
    if (block._type !== "block") return block;
    const paragraph =
      (!block.style || block.style === "normal") && !block.listItem ? ++paragraphNumber : null;
    const defs = block.markDefs || [];
    const citations = new Map(defs.filter((d) => d._type === "citation").map((d) => [d._key, d]));
    const children = [...(block.children || [])];
    const result: TypedObject[] = [];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const span = child as PortableTextSpan;
      const key = span.marks?.find((k) => citations.has(k));
      const annotation = key ? citations.get(key) : undefined;
      const placement = child._type === "citationMark" ? child : annotation;
      if (!placement) {
        result.push(child);
        continue;
      }
      const entry = register(placement.source as Source | undefined);
      const quote =
        typeof placement.quote === "string" ? placement.quote.trim() || undefined : undefined;
      if (entry) entry.placements.push({ paragraph, quote });
      const node: ReferenceNode = { _type: "referencePlacement", _key: child._key, entry, quote };
      if (key) {
        const words: PortableTextSpan[] = [];
        let current = span;
        while (true) {
          words.push({
            ...current,
            marks: current.marks?.filter(
              (m) => m !== key && !defs.some((d) => d._key === m && d._type === "link"),
            ),
          });
          const next = children[i + 1] as PortableTextSpan | undefined;
          if (!next?.marks?.includes(key)) break;
          current = next;
          i++;
        }
        node.words = { ...block, style: "normal", listItem: undefined, children: words };
        const next = children[i + 1] as PortableTextSpan | undefined;
        const punctuation = next?._type === "span" && /^[.,;:!?)’”]+/.exec(next.text)?.[0];
        if (punctuation && !next?.marks?.some((m) => citations.has(m))) {
          node.punctuation = punctuation;
          children[i + 1] = { ...next, text: next.text.slice(punctuation.length) };
        }
      }
      result.push(node);
    }
    return { ...block, children: result };
  });
  const rows = Array.from(entries.values());
  return {
    content,
    entries,
    rows,
    sources: rows.length,
    domains: new Set(rows.map((r) => r.domain)).size,
  };
}
