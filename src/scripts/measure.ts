// Dimension lines under each plate report what the browser actually did:
// the rendered size, and which source candidate it loaded and how heavy that was.
const plates = Array.from(document.querySelectorAll<HTMLElement>("[data-plate]"));

const describeLoad = (image: HTMLImageElement) => {
  const source = image.currentSrc;
  if (!source) return "";

  const candidate = (image.getAttribute("srcset") ?? "")
    .split(",")
    .map((entry) => entry.trim().split(/\s+/))
    .find(([url]) => url && new URL(url, location.href).href === source);
  const width = candidate?.[1] ?? "";

  const format = (/[?&]f=(\w+)/.exec(source)?.[1] ?? /\.(\w+)(?:$|\?)/.exec(source)?.[1] ?? "").toUpperCase();
  const entry = performance.getEntriesByName(source)[0] as PerformanceResourceTiming | undefined;
  const bytes = entry?.encodedBodySize ?? 0;
  const weight = bytes > 0 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : "";

  const parts = [[width, format === "WEBP" ? "WebP" : format].filter(Boolean).join(" "), weight].filter(Boolean);
  return parts.length > 0 ? `Loaded ${parts.join(" · ")}` : "";
};

plates.forEach((plate) => {
  const image = plate.querySelector<HTMLImageElement>("img");
  const dimension = plate.querySelector<HTMLElement>("[data-dim]");
  const load = plate.querySelector<HTMLElement>("[data-load]");
  if (!image) return;

  // Sizes come from the observer's own entries, so reporting them never forces a layout.
  const measure = (entries: ResizeObserverEntry[]) => {
    const { width, height } = entries[entries.length - 1].contentRect;
    if (dimension && width > 0) dimension.textContent = `${Math.round(width)} × ${Math.round(height)} px`;
  };

  const report = () => {
    if (load) load.textContent = describeLoad(image);
  };

  new ResizeObserver(measure).observe(image);
  if (image.complete) report();
  // The resource timing entry lands just after the load event.
  image.addEventListener("load", () => window.setTimeout(report, 60));
});

export {};
