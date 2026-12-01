/** Mounted and disposed with the article's reading controller. */
export function initializeReferences(root: HTMLElement, signal: AbortSignal) {
  const covers = root.querySelectorAll<HTMLCanvasElement>("[data-deferred-cover]");
  if (covers.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          // The shared cover renderer observes this attribute and mounts the tile.
          entry.target.setAttribute("data-zc", "cover");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "200px" },
    );
    covers.forEach((canvas) => observer.observe(canvas));
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  }
  if (!root.querySelector(".reference")) return;
  const options = { signal };
  let active: HTMLElement | null = null;
  let pinned = false;
  let timer = 0;
  let restoring = false;
  const mobile = matchMedia("(max-width:720px)");
  const hover = matchMedia("(hover:hover)");
  document.documentElement.classList.add("refs-ready");
  const wrapper = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>(".reference") : null;
  function position() {
    if (!active || mobile.matches) return;
    const box = active.querySelector<HTMLElement>(".source-box");
    const number = active.querySelector(".ref-number")?.getBoundingClientRect();
    const column = active.closest("p,li,h2,h3,h4,blockquote")?.getBoundingClientRect();
    if (!box || !number || !column) return;
    const width = Math.min(320, column.width);
    box.style.width = `${width}px`;
    box.style.left = `${Math.max(column.left, Math.min(number.left - 28, column.right - width))}px`;
    box.style.top = `${number.bottom + 8}px`;
  }
  function close(restore = false) {
    clearTimeout(timer);
    if (!active) return;
    const link = active.querySelector<HTMLAnchorElement>(".ref-trigger");
    active.removeAttribute("data-open");
    link?.setAttribute("aria-expanded", "false");
    active = null;
    pinned = false;
    if (restore) {
      restoring = true;
      link?.focus({ preventScroll: true });
      restoring = false;
    }
  }
  function open(ref: HTMLElement) {
    clearTimeout(timer);
    if (active === ref) return;
    close();
    active = ref;
    ref.dataset.open = "";
    ref.querySelector(".ref-trigger")?.setAttribute("aria-expanded", "true");
    position();
  }
  root.addEventListener(
    "pointerover",
    (event) => {
      const ref = wrapper(event.target);
      if (ref && hover.matches && !mobile.matches && (!pinned || active === ref)) open(ref);
    },
    options,
  );
  root.addEventListener(
    "pointerout",
    (event) => {
      if (
        hover.matches &&
        !mobile.matches &&
        !pinned &&
        active &&
        wrapper(event.target) === active &&
        wrapper(event.relatedTarget) !== active
      ) {
        timer = window.setTimeout(() => close(), 300);
      }
    },
    options,
  );
  root.addEventListener(
    "focusin",
    (event) => {
      const ref = wrapper(event.target);
      if (ref && !restoring) open(ref);
    },
    options,
  );
  root.addEventListener(
    "focusout",
    (event) => {
      if (
        active &&
        !pinned &&
        wrapper(event.target) === active &&
        wrapper(event.relatedTarget) !== active
      )
        close();
    },
    options,
  );
  document.addEventListener(
    "click",
    (event) => {
      const { target } = event;
      if (!(target instanceof Element)) return;
      const ref = wrapper(target);
      if (!ref || !root.contains(ref)) {
        close();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0)
        return;
      if (target.closest(".ref-trigger")) {
        event.preventDefault();
        if (ref === active && pinned) close();
        else {
          open(ref);
          pinned = true;
        }
      } else if (target.closest("button")) close(true);
      else if (target.closest(".source-footer")) {
        root.querySelector("[data-lit]")?.removeAttribute("data-lit");
        const href = target.closest("a")?.hash;
        if (!href) return;
        root.querySelector(href)?.setAttribute("data-lit", "");
        close();
      }
    },
    options,
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && active) {
        event.preventDefault();
        event.stopImmediatePropagation();
        close(true);
      }
      if (
        event.key === " " &&
        event.target instanceof HTMLElement &&
        event.target.matches(".ref-trigger")
      ) {
        event.preventDefault();
        event.target.click();
      }
    },
    { signal, capture: true },
  );
  let touchStart: number | null = null;
  root.addEventListener(
    "touchstart",
    (event) => {
      const { target } = event;
      touchStart =
        mobile.matches &&
        target instanceof Element &&
        target.closest(".source-box")?.scrollTop === 0
          ? event.touches[0].clientY
          : null;
    },
    { signal, passive: true },
  );
  root.addEventListener(
    "touchend",
    (event) => {
      if (touchStart !== null && event.changedTouches[0].clientY - touchStart > 60) close(true);
      touchStart = null;
    },
    options,
  );
  window.addEventListener("resize", position, options);
  window.addEventListener("scroll", position, { signal, passive: true });
  signal.addEventListener(
    "abort",
    () => {
      close();
      document.documentElement.classList.remove("refs-ready");
    },
    { once: true },
  );
}
