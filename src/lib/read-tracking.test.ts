import { describe, expect, test } from "bun:test";

import {
  classifyReadBucket,
  countWords,
  IDLE_TIMEOUT_MS,
  MAX_PARAGRAPH_DWELL_MS,
  MIN_PARAGRAPH_DWELL_MS,
  ReadProgressTracker,
  readReportSchema,
  requiredDwellMs,
} from "./read-tracking";

describe("read-tracking helpers", () => {
  test("counts words cleanly and clamps paragraph dwell time", () => {
    expect(countWords("  Hello   world\nfrom zcarr.dev  ")).toBe(4);
    expect(countWords("   ")).toBe(0);
    expect(countWords(null)).toBe(0);

    expect(requiredDwellMs(2)).toBe(MIN_PARAGRAPH_DWELL_MS);
    expect(requiredDwellMs(75)).toBe(10_000);
    expect(requiredDwellMs(1_000)).toBe(MAX_PARAGRAPH_DWELL_MS);
  });

  test("classifies bounced, skimmed, partial, and finished visits", () => {
    expect(
      classifyReadBucket({ wordsRead: 0, totalWords: 500, maxScrollPct: 20, activeSeconds: 4 }),
    ).toBe("bounced");

    expect(
      classifyReadBucket({ wordsRead: 50, totalWords: 500, maxScrollPct: 100, activeSeconds: 6 }),
    ).toBe("skimmed");

    expect(
      classifyReadBucket({ wordsRead: 250, totalWords: 500, maxScrollPct: 60, activeSeconds: 45 }),
    ).toBe("partial");

    expect(
      classifyReadBucket({ wordsRead: 400, totalWords: 500, maxScrollPct: 85, activeSeconds: 90 }),
    ).toBe("finished");
  });

  test("validates read report payloads strictly", () => {
    const valid = readReportSchema.safeParse({
      visitId: "abc123456789",
      slug: "all-in-or-nothing",
      wordsRead: 300,
      totalWords: 400,
      paragraphsRead: 3,
      totalParagraphs: 4,
      maxScrollPct: 90,
      activeSeconds: 60,
      lastParagraphIdx: 3,
      highlightedCount: 1,
      referenceClicks: 2,
      commented: false,
    });
    expect(valid.success).toBe(true);

    const impossibleWords = readReportSchema.safeParse({
      visitId: "abc123456789",
      slug: "all-in-or-nothing",
      wordsRead: 500,
      totalWords: 400,
      paragraphsRead: 3,
      totalParagraphs: 4,
      maxScrollPct: 90,
      activeSeconds: 60,
      lastParagraphIdx: 3,
      highlightedCount: 0,
      referenceClicks: 0,
      commented: false,
    });
    expect(impossibleWords.success).toBe(false);
  });
});

describe("ReadProgressTracker", () => {
  const sampleParagraphs = [
    { index: 1, words: 75 }, // 10s required
    { index: 2, words: 75 }, // 10s required
    { index: 3, words: 75 }, // 10s required
    { index: 4, words: 75 }, // 10s required
  ];

  test("marks fast scroll to 100% as skimmed, not finished", () => {
    const tracker = new ReadProgressTracker(sampleParagraphs, 0);
    tracker.setVisible(1, true, 0);
    tracker.setScrollPercent(30);
    tracker.setVisible(1, false, 1_000);
    tracker.setVisible(2, true, 1_000);
    tracker.setScrollPercent(60);
    tracker.setVisible(2, false, 2_000);
    tracker.setVisible(4, true, 2_000);
    tracker.setScrollPercent(100);
    tracker.tick(3_000);

    const snap = tracker.snapshot(3_000);
    expect(snap.wordsRead).toBe(0);
    expect(snap.paragraphsRead).toBe(0);
    expect(snap.maxScrollPct).toBe(100);
    expect(snap.bucket).toBe("skimmed");
  });

  test("pauses dwell accrual when tab is hidden or reader goes idle", () => {
    const tracker = new ReadProgressTracker(sampleParagraphs, 0);
    tracker.setVisible(1, true, 0);

    // 5s active
    tracker.tick(5_000);
    // Tab hidden for 30s
    tracker.setPageActive(false, 5_000);
    tracker.tick(35_000);
    tracker.setPageActive(true, 35_000);
    expect(tracker.snapshot(35_000).paragraphsRead).toBe(0);

    // Leave tab open and idle past IDLE_TIMEOUT_MS with paragraph 2 visible
    tracker.setVisible(1, false, 35_000);
    tracker.setVisible(2, true, 35_000);
    // Advance 3s active, then jump 120s with no interactions
    tracker.tick(38_000);
    const snap = tracker.snapshot(35_000 + IDLE_TIMEOUT_MS + 120_000);
    // Active time should be capped at 5s + IDLE_TIMEOUT_MS (40s) = 45s, not 165s
    expect(snap.activeSeconds).toBe(45);
  });

  test("emits milestones once and tracks partial drop-off through finished read", () => {
    const tracker = new ReadProgressTracker(sampleParagraphs, 0);
    tracker.setVisible(1, true, 0);
    tracker.recordInteraction(5_000);
    expect(tracker.tick(10_000)).toEqual([25]);
    // Re-ticking does not re-emit 25
    expect(tracker.tick(11_000)).toEqual([]);

    tracker.setVisible(1, false, 11_000);
    tracker.setVisible(2, true, 11_000);
    tracker.recordInteraction(16_000);
    expect(tracker.tick(21_000)).toEqual([50]);

    const partialSnap = tracker.snapshot(21_000);
    expect(partialSnap.bucket).toBe("partial");
    expect(partialSnap.lastParagraphIdx).toBe(2);

    tracker.setVisible(2, false, 21_000);
    tracker.setVisible(3, true, 21_000);
    tracker.recordInteraction(26_000);
    tracker.setHighlightCount(2);
    tracker.recordReferenceClick();
    tracker.recordComment();
    expect(tracker.tick(31_000)).toEqual([75]);

    const finishedSnap = tracker.snapshot(31_000);
    expect(finishedSnap.bucket).toBe("finished");
    expect(finishedSnap.paragraphsRead).toBe(3);
    expect(finishedSnap.lastParagraphIdx).toBe(3);
    expect(finishedSnap.highlightedCount).toBe(2);
    expect(finishedSnap.referenceClicks).toBe(1);
    expect(finishedSnap.commented).toBe(true);
  });
});
