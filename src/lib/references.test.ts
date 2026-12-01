import { expect, test } from "bun:test";

import { referenceOutput } from "./reference-output";
import { buildReferences, domainHash } from "./references";
import { countWords } from "./session";

import type { SanityContentNode, Source } from "./sanity/types";

const source = (id: string): Source => ({
  _id: id,
  title: id,
  url: `https://www.example.org/${id}`,
  kind: "essay",
});
test("first use includes unfurls and their lines; quotes stay on placements", () => {
  const main = source("main");
  const para = (quote?: string) => ({
    _type: "block",
    children: [{ _type: "citationMark", source: main, quote }],
  });
  const body = [
    { _type: "unfurl", sources: [source("first")], lines: [{ label: "sub", source: main }] },
    para("one"),
    para(),
    para("two"),
  ] as SanityContentNode[];
  const refs = buildReferences(body);
  expect(refs.rows.map((r) => r._id)).toEqual(["first", "main"]);
  expect(refs.domains).toBe(1);
  expect(refs.rows[1].placements).toEqual([
    { paragraph: 1, quote: "one" },
    { paragraph: 2 },
    { paragraph: 3, quote: "two" },
  ]);
  expect(countWords(body)).toBe(0);
  expect(domainHash("hello")).toBe(0x4f9f2cab);
});
test("annotated spans form one placement and absorb punctuation without mutating input", () => {
  const body = [
    {
      _type: "block",
      markDefs: [{ _type: "citation", _key: "a", source: source("a") }],
      children: [
        { _type: "span", text: "one ", marks: ["a"] },
        { _type: "span", text: "two", marks: ["a", "strong"] },
        { _type: "span", text: "’. Next" },
      ],
    },
  ] as SanityContentNode[];
  const refs = buildReferences(body);
  expect(refs.rows[0].placements.length).toBe(1);
  expect(refs.content[0]).toMatchObject({
    children: [
      {
        punctuation: "’.",
        words: { children: [{ text: "one " }, { text: "two", marks: ["strong"] }] },
      },
      { text: " Next" },
    ],
  });
  expect(buildReferences(body)).toEqual(refs);
});

test("feed output escapes citation data and includes quotes in both formats", () => {
  const body = [
    {
      _type: "block",
      children: [{ _type: "citationMark", source: source("a"), quote: "A < B & C" }],
    },
  ] as SanityContentNode[];
  expect(referenceOutput(body, true)).toContain('href="https://www.example.org/a">a</a>[1]');
  expect(referenceOutput(body, true)).toContain("A &lt; B &amp; C");
  expect(referenceOutput(body)).toContain("[1] a (https://www.example.org/a)\n¶01 “A < B & C”");
});
test("unresolved and unpublished sources leave numbers available for published sources", () => {
  const refs = buildReferences([
    {
      _type: "unfurl",
      sources: [null, { ...source("draft"), draftOnly: true }, source("published")],
    },
  ]);
  expect(refs.rows.map((r) => [r.title, r.number])).toEqual([["published", 1]]);
});
