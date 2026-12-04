// Shared helpers: escaping, DOM, text, dates, status line, colour and contrast.

export const $ = id => document.getElementById(id);

/** Escape untrusted text for use in HTML strings (content and attributes). */
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Lower case, Czech/Slovak (and all other) diacritics removed: for search and matching. */
export const norm = s => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const isHex = c => /^#[0-9a-f]{6}$/i.test(c ?? "");

/* ---------- dates ---------- */

const DAY = 864e5;

/** "4 Dec 2026". Date-only strings are read as calendar dates (no time-zone shift). */
export function fmtDate(iso) {
  if (!iso) return "";
  const dateOnly = iso.length === 10;
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", ...(dateOnly ? { timeZone: "UTC" } : {}) });
}

export function fmtDateTime(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Compact relative age: "27 min", "5 h", "3 d", "5 wk", "4 mo", "2 yr". */
export function relTime(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (isNaN(t)) return "";
  const d = Math.max(0, now - t) / DAY;
  if (d < 1 / 1440) return "now";
  if (d < 1 / 24) return Math.floor(d * 1440) + " min";
  if (d < 1) return Math.floor(d * 24) + " h";
  if (d < 14) return Math.floor(d) + " d";
  if (d < 61) return Math.floor(d / 7) + " wk";
  if (d < 365) return Math.floor(d / 30.44) + " mo";
  return Math.floor(d / 365.25) + " yr";
}

/** Today as YYYY-MM-DD in local time. */
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ---------- status line ---------- */

/** state: "" (neutral, --dim), "ok" (--ink), "error" (alert colour). */
export function setStatus(text, state = "") {
  $("stText").textContent = text;
  $("status").dataset.state = state;
}

/* ---------- colour ----------
   The theme defines --ground and --ink as plain hex; CSS derives the rest with
   color-mix(in oklch, …). To pick readable text on category fills we need the
   same derived colours in JS, so the OKLCH mix is reproduced here. */

const hexToRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const toLin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp01 = x => Math.min(1, Math.max(0, x));

function rgbToOklch([r, g, b]) {
  [r, g, b] = [r, g, b].map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  return [L, C, C < 1e-4 ? NaN : Math.atan2(B, A)]; // NaN hue = achromatic ("none")
}

function oklchToRgb([L, C, h]) {
  const A = isNaN(h) ? 0 : C * Math.cos(h), B = isNaN(h) ? 0 : C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(c => clamp01(toGam(c)));
}

/** Same as CSS color-mix(in oklch, a p, b): p is the share of a (0–1). Shorter hue arc. */
export function mix(a, b, p) {
  const [L1, C1, h1] = rgbToOklch(typeof a === "string" ? hexToRgb(a) : a);
  const [L2, C2, h2] = rgbToOklch(typeof b === "string" ? hexToRgb(b) : b);
  let h;
  if (isNaN(h1)) h = h2;
  else if (isNaN(h2)) h = h1;
  else {
    let d = h2 - h1;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    h = h1 + d * (1 - p);
  }
  return oklchToRgb([L1 * p + L2 * (1 - p), C1 * p + C2 * (1 - p), h]);
}

export function luminance(c) {
  const [r, g, b] = (typeof c === "string" ? hexToRgb(c) : c).map(toLin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours (hex or [r,g,b] 0–1). */
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The current theme's base and derived colours, read from the CSS variables. */
let themeCache = null;
export function theme() {
  if (themeCache) return themeCache;
  const cs = getComputedStyle(document.documentElement);
  const ground = cs.getPropertyValue("--ground").trim();
  const ink = cs.getPropertyValue("--ink").trim();
  themeCache = {
    ground, ink,
    onInk: mix(ground, [0, 0, 0], 0.6),
    dim: mix(ink, ground, 0.66),
  };
  return themeCache;
}
export const resetTheme = () => { themeCache = null; };

/** CSS value for text on a category fill: whichever of --on-ink / --ink reads better. */
export function textOn(fill) {
  const t = theme();
  return contrast(fill, t.onInk) >= contrast(fill, t.ink) ? "var(--on-ink)" : "var(--ink)";
}

/** True when a fill is too close to the ground and its swatch needs an outline. */
export const lowOnGround = fill => contrast(fill, theme().ground) < 1.5;

/* ---------- dialogs ----------
   Native <dialog> with showModal(): focus is trapped and the page behind is inert.
   Drawn as a framed sheet panel over the --scrim (see STYLE.md). */

/**
 * Ask the user to choose. choices: [{ label, value, primary }].
 * cancel: value returned on Escape; when undefined, Escape is ignored (a choice is required).
 */
export function choose({ title, text = [], choices, cancel }) {
  return new Promise(resolve => {
    const dlg = document.createElement("dialog");
    dlg.className = "dlg";
    const id = "dlg" + Math.random().toString(36).slice(2, 7);
    dlg.setAttribute("aria-labelledby", id);

    const head = document.createElement("div");
    head.className = "sh";
    const h = document.createElement("h2");
    h.id = id;
    h.textContent = title;
    head.append(h);

    const body = document.createElement("div");
    body.className = "dlgb";
    for (const t of [].concat(text)) {
      const p = document.createElement("p");
      p.textContent = t;
      body.append(p);
    }

    const acts = document.createElement("div");
    acts.className = "acts";
    let result = cancel;
    for (const c of choices) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn" + (c.primary ? " pri" : "");
      b.textContent = c.label;
      b.addEventListener("click", () => { result = c.value; dlg.close(); });
      acts.append(b);
    }

    dlg.addEventListener("cancel", e => { if (cancel === undefined) e.preventDefault(); });
    dlg.addEventListener("close", () => { dlg.remove(); resolve(result); });
    dlg.append(head, body, acts);
    document.body.append(dlg);
    dlg.showModal();
  });
}
