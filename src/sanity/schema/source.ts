import { CitationAnnotation } from "../source-components";
import { defineType, defineField, defineArrayMember } from "sanity";
import { formatWritten } from "../../lib/session";

const pointer = (name: string) =>
  defineField({ name, type: "reference", to: [{ type: "source" }] });
const placementFields = [
  defineField({ ...pointer("source"), validation: (r) => r.required() }),
  defineField({ name: "quote", type: "text", rows: 3, validation: (r) => r.max(300) }),
];
export const citation = defineArrayMember({
  name: "citation",
  title: "Reference",
  type: "object",
  components: { annotation: CitationAnnotation },
  fields: placementFields,
});
export const citationMark = defineArrayMember({
  name: "citationMark",
  title: "Reference number",
  type: "object",
  fields: placementFields,
  preview: { select: { title: "source.title" } },
});
export const unfurl = defineArrayMember({
  name: "unfurl",
  title: "Unfurl",
  type: "object",
  preview: {
    select: {
      sources: "sources",
      first: "sources.0.title",
      second: "sources.1.title",
      third: "sources.2.title",
    },
    prepare({ sources, first, second, third }) {
      const extra = (sources?.length || 0) - 3;
      return {
        title: "Unfurl",
        subtitle: [first, second, third, extra > 0 ? "+" + extra : ""].filter(Boolean).join(" · "),
      };
    },
  },
  fields: [
    defineField({
      name: "sources",
      type: "array",
      of: [{ type: "reference", to: [{ type: "source" }] }],
      validation: (r) => r.required().min(1).unique(),
    }),
    defineField({
      name: "display",
      type: "string",
      initialValue: "ticket",
      options: { list: ["ticket", "strip"] },
    }),
    defineField({
      name: "path",
      type: "string",
      hidden: ({ parent }) => parent?.sources?.length !== 1,
    }),
    defineField({
      name: "lines",
      type: "array",
      hidden: ({ parent }) => parent?.sources?.length !== 1,
      validation: (r) => r.max(5),
      of: [
        {
          type: "object",
          fields: [
            defineField({ name: "label", type: "string", validation: (r) => r.required() }),
            defineField({ name: "note", type: "string" }),
            pointer("source"),
          ],
        },
      ],
    }),
  ],
});
export const sourceType = defineType({
  name: "source",
  type: "document",
  title: "Source",
  fields: [
    defineField({ name: "title", type: "string", validation: (r) => r.required() }),
    defineField({
      name: "url",
      title: "URL",
      type: "url",
      validation: (r) =>
        r
          .required()
          .uri({ scheme: ["http", "https"] })
          .custom(async (url, ctx) => {
            if (!url) return true;
            const id = ctx.document?._id.replace(/^drafts\./, "") || "";
            const count = await ctx
              .getClient({ apiVersion: "2025-02-19" })
              .withConfig({ perspective: "raw" })
              .fetch<number>(
                'count(*[_type=="source" && url==$url && !(_id in [$id,$draft]) && !(_id in path("versions.**"))])',
                { url, id, draft: "drafts." + id },
              );
            return count === 0 || "A source already uses this URL.";
          }),
    }),
    defineField({ name: "author", type: "string" }),
    defineField({
      name: "kind",
      type: "string",
      initialValue: "article",
      options: {
        list: ["essay", "article", "repo", "paper", "standard", "post", "video", "other"],
      },
      validation: (r) => r.required(),
    }),
    defineField({ name: "publishedAt", type: "date" }),
  ],
  preview: {
    select: { title: "title", url: "url", kind: "kind", date: "publishedAt" },
    prepare({ title, url, kind, date }) {
      let domain = "";
      try {
        domain = new URL(url).hostname.replace(/^www\./, "");
      } catch {
        /* Incomplete draft URL */
      }
      return {
        title,
        subtitle: [domain, kind?.toUpperCase(), formatWritten(date)].filter(Boolean).join(" · "),
      };
    },
  },
});
