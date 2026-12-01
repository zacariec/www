import { z } from "zod";

export const READ_WORDS_PER_SECOND = 7.5; // ~450 wpm ceiling: fast readers pass, flick-scrollers do not.
export const MIN_PARAGRAPH_DWELL_MS = 1_500;
export const MAX_PARAGRAPH_DWELL_MS = 30_000;
export const IDLE_TIMEOUT_MS = 40_000;
export const READ_MILESTONES = [25, 50, 75, 100] as const;

export type ReadMilestone = (typeof READ_MILESTONES)[number];
export type ReadBucket = "bounced" | "skimmed" | "partial" | "finished";

export interface ParagraphDescriptor {
  index: number;
  words: number;
}

export interface ReadMetrics {
  wordsRead: number;
  totalWords: number;
  maxScrollPct: number;
  activeSeconds: number;
}

export interface ReadSnapshot extends ReadMetrics {
  paragraphsRead: number;
  totalParagraphs: number;
  readPct: number;
  lastParagraphIdx: number;
  bucket: ReadBucket;
  highlightedCount: number;
  referenceClicks: number;
  commented: boolean;
}

export const readReportSchema = z
  .object({
    visitId: z
      .string()
      .trim()
      .min(8)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/),
    slug: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9-]+$/),
    wordsRead: z.number().int().min(0).max(200_000),
    totalWords: z.number().int().min(0).max(200_000),
    paragraphsRead: z.number().int().min(0).max(5_000),
    totalParagraphs: z.number().int().min(0).max(5_000),
    maxScrollPct: z.number().int().min(0).max(100),
    activeSeconds: z.number().int().min(0).max(86_400),
    lastParagraphIdx: z.number().int().min(0).max(5_000),
    highlightedCount: z.number().int().min(0).max(5_000),
    referenceClicks: z.number().int().min(0).max(5_000),
    commented: z.boolean(),
  })
  .strict()
  .refine((data) => data.wordsRead <= data.totalWords, "wordsRead cannot exceed totalWords")
  .refine(
    (data) => data.paragraphsRead <= data.totalParagraphs,
    "paragraphsRead cannot exceed totalParagraphs",
  );

export type ReadReportPayload = z.infer<typeof readReportSchema>;

export function countWords(text: string | null | undefined): number {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function requiredDwellMs(wordCount: number): number {
  if (wordCount <= 0) return MIN_PARAGRAPH_DWELL_MS;
  const raw = Math.round((wordCount / READ_WORDS_PER_SECOND) * 1_000);
  return Math.min(MAX_PARAGRAPH_DWELL_MS, Math.max(MIN_PARAGRAPH_DWELL_MS, raw));
}

export function classifyReadBucket(metrics: ReadMetrics): ReadBucket {
  const { wordsRead, totalWords, maxScrollPct, activeSeconds } = metrics;
  const readRatio = totalWords > 0 ? wordsRead / totalWords : 0;

  if (readRatio >= 0.75) return "finished";
  if (maxScrollPct >= 80 && readRatio < 0.4) return "skimmed";
  if (readRatio >= 0.2 && activeSeconds >= 10) return "partial";
  return "bounced";
}

interface ParagraphState {
  index: number;
  words: number;
  requiredMs: number;
  dwellMs: number;
  visible: boolean;
  read: boolean;
}

export class ReadProgressTracker {
  private readonly paragraphs = new Map<number, ParagraphState>();

  private readonly totalWords: number;

  private readonly totalParagraphs: number;

  private readonly crossedMilestones = new Set<ReadMilestone>();

  private lastTickMs: number;

  private lastInteractionMs: number;

  private pageActive = true;

  private activeMs = 0;

  private maxScrollPct = 0;

  private highlightedCount = 0;

  private referenceClicks = 0;

  private commented = false;

  constructor(paragraphs: ParagraphDescriptor[], startMs: number) {
    let wordsSum = 0;
    for (const item of paragraphs) {
      if (item.words <= 0) continue;
      this.paragraphs.set(item.index, {
        index: item.index,
        words: item.words,
        requiredMs: requiredDwellMs(item.words),
        dwellMs: 0,
        visible: false,
        read: false,
      });
      wordsSum += item.words;
    }
    this.totalWords = wordsSum;
    this.totalParagraphs = this.paragraphs.size;
    this.lastTickMs = startMs;
    this.lastInteractionMs = startMs;
  }

  public setVisible(index: number, visible: boolean, nowMs: number) {
    this.advance(nowMs);
    const entry = this.paragraphs.get(index);
    if (entry) entry.visible = visible;
  }

  public setPageActive(active: boolean, nowMs: number) {
    this.advance(nowMs);
    this.pageActive = active;
    if (active) this.lastInteractionMs = Math.max(this.lastInteractionMs, nowMs);
  }

  public recordInteraction(nowMs: number) {
    this.advance(nowMs);
    this.lastInteractionMs = Math.max(this.lastInteractionMs, nowMs);
  }

  public setScrollPercent(percent: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    if (clamped > this.maxScrollPct) this.maxScrollPct = clamped;
  }

  public setHighlightCount(count: number) {
    this.highlightedCount = Math.max(0, Math.round(count));
  }

  public recordReferenceClick() {
    this.referenceClicks += 1;
  }

  public recordComment() {
    this.commented = true;
  }

  public tick(nowMs: number): ReadMilestone[] {
    this.advance(nowMs);
    if (this.totalWords === 0) return [];
    const readPct = this.computeReadPct();
    const newlyCrossed: ReadMilestone[] = [];
    for (const milestone of READ_MILESTONES) {
      if (readPct >= milestone && !this.crossedMilestones.has(milestone)) {
        this.crossedMilestones.add(milestone);
        newlyCrossed.push(milestone);
      }
    }
    return newlyCrossed;
  }

  public snapshot(nowMs: number): ReadSnapshot {
    this.advance(nowMs);
    let wordsRead = 0;
    let paragraphsRead = 0;
    let lastParagraphIdx = 0;

    for (const entry of this.paragraphs.values()) {
      if (entry.read) {
        wordsRead += entry.words;
        paragraphsRead += 1;
        if (entry.index > lastParagraphIdx) lastParagraphIdx = entry.index;
      }
    }

    const activeSeconds = Math.round(this.activeMs / 1_000);
    const readPct = this.totalWords > 0 ? Math.round((wordsRead / this.totalWords) * 100) : 0;
    const bucket = classifyReadBucket({
      wordsRead,
      totalWords: this.totalWords,
      maxScrollPct: this.maxScrollPct,
      activeSeconds,
    });

    return {
      wordsRead,
      totalWords: this.totalWords,
      paragraphsRead,
      totalParagraphs: this.totalParagraphs,
      readPct,
      maxScrollPct: this.maxScrollPct,
      activeSeconds,
      lastParagraphIdx,
      bucket,
      highlightedCount: this.highlightedCount,
      referenceClicks: this.referenceClicks,
      commented: this.commented,
    };
  }

  private computeReadPct(): number {
    if (this.totalWords === 0) return 0;
    let wordsRead = 0;
    for (const entry of this.paragraphs.values()) {
      if (entry.read) wordsRead += entry.words;
    }
    return Math.round((wordsRead / this.totalWords) * 100);
  }

  private advance(nowMs: number) {
    const delta = Math.max(0, nowMs - this.lastTickMs);
    this.lastTickMs = Math.max(this.lastTickMs, nowMs);
    if (delta === 0 || !this.pageActive) return;

    const idleDeadline = this.lastInteractionMs + IDLE_TIMEOUT_MS;
    const effectiveEnd = Math.min(nowMs, idleDeadline);
    const activeDelta = Math.max(0, effectiveEnd - (nowMs - delta));
    if (activeDelta <= 0) return;

    this.activeMs += activeDelta;
    for (const entry of this.paragraphs.values()) {
      if (!entry.visible || entry.read) continue;
      entry.dwellMs += activeDelta;
      if (entry.dwellMs >= entry.requiredMs) {
        entry.read = true;
      }
    }
  }
}
