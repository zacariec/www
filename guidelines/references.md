# Article references

Astro renders both sessions and tapes through SessionTapeContent and astro-portabletext. Normal, non-list paragraphs own the p1, p2, … anchors. The reading script handles hash navigation, flashing, highlights and the paragraph dialog. The mobile dialog docks above the tab bar. Cover supplies a seeded canvas to the shared renderer.

Keep the existing link annotation, highlight count and heading styles. Editors enter source details manually. Leave historical links untouched. Support ticket and strip displays and the eight source kinds in the brief.

## Review evidence

The example article lives under `guidelines/reference-qa/fixture` and uses example.org and example.net sources. To reproduce the browser checks in a disposable checkout, copy the fixture to `src/pages/reference-review.astro`, build the site, and start the Astro preview on port 4496. Run `bun guidelines/reference-qa/check.mjs` with `CHROME_PATH` pointing to a headless Chromium executable. The checks write four viewport screenshots. An optional `REFERENCE_FIXTURE_URL` selects a different local preview.

The r0 screenshots cover the baseline shared by R0–R2. Directories r3 through r7 show the article at each corresponding revision. The four images at the root show the final source box.

The fixture contains 12 placements and three unfurls. In three paired mobile Lighthouse runs against locally cached, Brotli-compressed HTML, the median performance score was 98 for each version. Layout shift was below 0.001 in all six runs. Against the uncompressed local Astro worker, the reference page scored lower. Live hosting and signed-in Studio authoring require separate verification.
