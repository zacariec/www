import { countWords, ReadProgressTracker } from "@/lib/read-tracking";

import type { ReadMilestone, ReadReportPayload, ReadSnapshot } from "@/lib/read-tracking";

declare global {
  interface Window {
    umami?: {
      track: (eventName: string, data?: Record<string, string | number | boolean>) => void;
    };
  }
}

export interface ReadAnalyticsOptions {
  slug: string;
  body: HTMLElement;
  paragraphs: HTMLElement[];
  initialHighlights: number;
}

export interface ReadAnalyticsController {
  setScrollPercent: (percent: number) => void;
  setHighlightCount: (count: number) => void;
  recordComment: () => void;
  dispose: () => void;
}

function createVisitId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function extractParagraphWords(paragraph: HTMLElement): number {
  const textNode = paragraph.querySelector<HTMLElement>(".article-paragraph__text");
  return countWords((textNode ?? paragraph).textContent);
}

function isMeaningfulVisit(snapshot: ReadSnapshot): boolean {
  return (
    snapshot.activeSeconds >= 3 ||
    snapshot.wordsRead > 0 ||
    snapshot.maxScrollPct >= 10 ||
    snapshot.highlightedCount > 0 ||
    snapshot.referenceClicks > 0 ||
    snapshot.commented
  );
}

function sendReadReport(payload: ReadReportPayload) {
  const serialized = JSON.stringify(payload);
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    const blob = new Blob([serialized], { type: "application/json" });
    if (navigator.sendBeacon("/api/reads", blob)) return;
  }
  fetch("/api/reads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: serialized,
    keepalive: true,
    credentials: "same-origin",
  }).catch(() => {
    /* Read analytics should never disrupt reading. */
  });
}

function trackUmami(eventName: string, data: Record<string, string | number | boolean>) {
  try {
    window.umami?.track(eventName, data);
  } catch {
    /* Ignore analytics errors if blocked or unavailable. */
  }
}

export function initializeReadAnalytics(options: ReadAnalyticsOptions): ReadAnalyticsController {
  const { slug, body, paragraphs, initialHighlights } = options;

  // Skip preview pages and empty articles.
  if (!slug || window.location.pathname.startsWith("/preview/") || paragraphs.length === 0) {
    return {
      setScrollPercent: () => {},
      setHighlightCount: () => {},
      recordComment: () => {},
      dispose: () => {},
    };
  }

  const visitId = createVisitId();
  const descriptors = paragraphs.map((paragraph, idx) => ({
    index: Number(paragraph.dataset.paragraph) || idx + 1,
    words: extractParagraphWords(paragraph),
  }));
  const tracker = new ReadProgressTracker(descriptors, Date.now());
  tracker.setHighlightCount(initialHighlights);
  tracker.setPageActive(!document.hidden && document.hasFocus(), Date.now());

  const controller = new AbortController();
  const listenerOptions = { signal: controller.signal };
  let sentSkimmedEvent = false;
  let lastSentKey = "";

  function flush(force = false) {
    const snapshot = tracker.snapshot(Date.now());
    if (!isMeaningfulVisit(snapshot)) return;

    if (!sentSkimmedEvent && snapshot.bucket === "skimmed") {
      sentSkimmedEvent = true;
      trackUmami("read_skimmed", {
        slug,
        active_seconds: snapshot.activeSeconds,
        read_pct: snapshot.readPct,
      });
    }

    const dedupeKey = [
      snapshot.wordsRead,
      snapshot.paragraphsRead,
      snapshot.maxScrollPct,
      snapshot.bucket,
      snapshot.highlightedCount,
      snapshot.referenceClicks,
      snapshot.commented ? 1 : 0,
      force ? snapshot.activeSeconds : Math.floor(snapshot.activeSeconds / 15),
    ].join(":");

    if (!force && dedupeKey === lastSentKey) return;
    lastSentKey = dedupeKey;

    sendReadReport({
      visitId,
      slug,
      wordsRead: snapshot.wordsRead,
      totalWords: snapshot.totalWords,
      paragraphsRead: snapshot.paragraphsRead,
      totalParagraphs: snapshot.totalParagraphs,
      maxScrollPct: snapshot.maxScrollPct,
      activeSeconds: snapshot.activeSeconds,
      lastParagraphIdx: snapshot.lastParagraphIdx,
      highlightedCount: snapshot.highlightedCount,
      referenceClicks: snapshot.referenceClicks,
      commented: snapshot.commented,
    });
  }

  function handleMilestones(milestones: ReadMilestone[]) {
    if (milestones.length === 0) return;
    const snapshot = tracker.snapshot(Date.now());
    for (const milestone of milestones) {
      const payload = {
        slug,
        active_seconds: snapshot.activeSeconds,
        read_pct: snapshot.readPct,
      };
      if (milestone === 75) {
        trackUmami("read_75", payload);
        trackUmami("read_finished", payload);
      } else if (milestone !== 100) {
        trackUmami(`read_${milestone}`, payload);
      }
    }
    flush(true);
  }

  function onTick() {
    const crossed = tracker.tick(Date.now());
    handleMilestones(crossed);
  }

  const observer =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            const now = Date.now();
            for (const entry of entries) {
              const element = entry.target as HTMLElement;
              const index = Number(element.dataset.paragraph);
              if (index > 0) tracker.setVisible(index, entry.isIntersecting, now);
            }
          },
          {
            // Count paragraphs sitting in the middle 60% reading zone.
            rootMargin: "-20% 0px -20% 0px",
            threshold: 0,
          },
        )
      : null;

  if (observer) {
    paragraphs.forEach((paragraph) => observer.observe(paragraph));
  }

  const markInteraction = () => tracker.recordInteraction(Date.now());

  document.addEventListener(
    "visibilitychange",
    () => {
      const active = !document.hidden && document.hasFocus();
      tracker.setPageActive(active, Date.now());
      if (document.hidden) flush(true);
    },
    listenerOptions,
  );
  window.addEventListener(
    "focus",
    () => tracker.setPageActive(!document.hidden, Date.now()),
    listenerOptions,
  );
  window.addEventListener("blur", () => tracker.setPageActive(false, Date.now()), listenerOptions);
  window.addEventListener("scroll", markInteraction, { ...listenerOptions, passive: true });
  window.addEventListener("pointerdown", markInteraction, { ...listenerOptions, passive: true });
  window.addEventListener("keydown", markInteraction, { ...listenerOptions, passive: true });
  window.addEventListener("pagehide", () => flush(true), listenerOptions);

  body.addEventListener(
    "click",
    (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("a.ref-trigger")) {
        tracker.recordReferenceClick();
      }
    },
    listenerOptions,
  );

  const intervalId = window.setInterval(onTick, 1_000);

  return {
    setScrollPercent: (percent: number) => {
      tracker.setScrollPercent(percent);
    },
    setHighlightCount: (count: number) => {
      tracker.setHighlightCount(count);
    },
    recordComment: () => {
      tracker.recordComment();
      flush(true);
    },
    dispose: () => {
      flush(true);
      controller.abort();
      observer?.disconnect();
      window.clearInterval(intervalId);
    },
  };
}
