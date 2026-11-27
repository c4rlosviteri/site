// The page's specification: five tokens held as attributes on <html>.
// Controls write an attribute, the stylesheet does the rest, and the readouts report what the browser computed.
type TokenName = "accent" | "stock" | "density" | "contrast" | "grid";

const root = document.documentElement;
const inputs = Array.from(document.querySelectorAll<HTMLInputElement>("[data-spec-input]"));
const stockToggle = document.querySelector<HTMLButtonElement>("[data-stock-toggle]");
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const names: TokenName[] = ["accent", "stock", "density", "contrast", "grid"];
const accentNames: Record<string, string> = { red: "Signal red", cobalt: "Cobalt", green: "Green" };

// Resolve any CSS colour to sRGB by letting the browser paint it.
const canvas = document.createElement("canvas");
canvas.width = canvas.height = 1;
const context = canvas.getContext("2d", { willReadFrequently: true });

const toRgb = (color: string): [number, number, number] | null => {
  if (!context || !color) return null;
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = "#000";
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
};

const luminance = ([r, g, b]: [number, number, number]) => {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

const ratio = (foreground: string, background: string) => {
  const a = toRgb(foreground);
  const b = toRgb(background);
  if (!a || !b) return null;
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  // Round down, so a readout never claims more contrast than there is.
  return `${(Math.floor(((light + 0.05) / (dark + 0.05)) * 10) / 10).toFixed(1)}:1`;
};

const token = (name: string) => getComputedStyle(root).getPropertyValue(name).trim();

const setReadout = (name: string, text: string | null) => {
  if (!text) return;
  document.querySelectorAll<HTMLElement>(`[data-readout="${name}"]`).forEach((slot) => {
    slot.textContent = text;
  });
};

const updateReadouts = () => {
  const accent = token("--accent");
  setReadout("accent-name", accentNames[root.dataset.accent ?? "red"] ?? null);
  setReadout("accent-value", accent);

  const onAccent = ratio(token("--on-accent"), accent);
  setReadout("accent", onAccent && `Ink on colour ${onAccent}`);

  const onStock = ratio(token("--ink"), token("--stock"));
  setReadout("stock", onStock && `Ink on stock ${onStock}`);

  const secondary = ratio(token("--muted"), token("--stock"));
  setReadout("contrast", secondary && `Muted text on stock ${secondary}`);

  const section = document.querySelector<HTMLElement>(".section");
  if (section) setReadout("density", `Section space ${Math.round(parseFloat(getComputedStyle(section).paddingTop))} px`);

  const overlay = document.querySelector<HTMLElement>(".grid-overlay");
  if (overlay) {
    const gap = Math.round(parseFloat(getComputedStyle(overlay).columnGap));
    setReadout("grid", `${token("--cols")} columns · ${gap} px gutter`);
  }
};

// Readouts measure computed styles, so they wait for an idle moment instead of forcing layout mid-interaction.
let pending = 0;
const scheduleReadouts = () => {
  if (pending) return;
  const run = () => {
    pending = 0;
    const stock = toRgb(token("--stock"));
    if (stock) themeColor?.setAttribute("content", `rgb(${stock.join(" ")})`);
    updateReadouts();
  };
  pending = typeof window.requestIdleCallback === "function"
    ? window.requestIdleCallback(run, { timeout: 300 })
    : window.setTimeout(run, 60);
};

const sync = () => {
  inputs.forEach((input) => {
    input.checked = root.dataset[input.dataset.specInput as TokenName] === input.value;
  });
  stockToggle?.setAttribute("aria-pressed", String(root.dataset.stock === "carbon"));
  scheduleReadouts();
};

const save = () => {
  try {
    localStorage.setItem("spec", JSON.stringify(Object.fromEntries(names.map((name) => [name, root.dataset[name]]))));
  } catch {
    // Storage can be unavailable; the specification still applies for this visit.
  }
};

const apply = (name: TokenName, value: string) => {
  root.dataset[name] = value;
  save();
  sync();
};

// A stock change repaints the whole page, so the new stock wipes across like a sheet being laid down.
const applyStock = (value: string) => {
  const startTransition = (document as Document & {
    startViewTransition?: (callback: () => void) => { finished: Promise<void> };
  }).startViewTransition?.bind(document);

  if (!startTransition || reducedMotion.matches) {
    apply("stock", value);
    return;
  }

  root.dataset.stockSwitching = "";
  startTransition(() => apply("stock", value))
    .finished.catch(() => undefined)
    .finally(() => delete root.dataset.stockSwitching);
};

inputs.forEach((input) => {
  input.addEventListener("change", () => {
    if (!input.checked) return;
    const name = input.dataset.specInput as TokenName;
    if (name === "stock") applyStock(input.value);
    else apply(name, input.value);
  });
});

stockToggle?.addEventListener("click", () => applyStock(root.dataset.stock === "carbon" ? "paper" : "carbon"));

// On phones the settings stay folded until asked for, so they never stand between a visitor and the work.
const panel = document.querySelector<HTMLElement>("[data-spec]");
const panelToggle = document.querySelector<HTMLButtonElement>("[data-spec-toggle]");
panelToggle?.addEventListener("click", () => {
  const open = panel?.toggleAttribute("data-open") ?? false;
  panelToggle.setAttribute("aria-expanded", String(open));
});

sync();

window.addEventListener("resize", scheduleReadouts, { passive: true });

export {};
