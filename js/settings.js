// Settings sections: theme switcher with measured contrast, exclusions, removed channels.
// (GitHub and Google connections are wired in app.js.)

import { $, esc, norm, fmtDate, contrast, choose } from "./ui.js";
import * as store from "./store.js";

export const THEMES = [
  { id: "electric", name: "Electric" },
  { id: "cyberpunk", name: "Cyberpunk" },
  { id: "steel", name: "Steel" },
];

let ctx = null;   // { getData, tag(catId), applyTheme(id) }

/* ---------- theme ---------- */

/** Resolve any CSS colour (also color-mix, oklch) to [r,g,b] 0–1 by painting one canvas pixel. */
const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
function resolve(css) {
  cv.clearRect(0, 0, 1, 1);
  cv.fillStyle = "#000";
  cv.fillStyle = css;
  cv.fillRect(0, 0, 1, 1);
  const [r, g, b] = cv.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

/**
 * Measure a theme as the browser actually renders it: switch <html> to the theme for a
 * moment (no paint happens in between), read the computed colours, switch back.
 * This includes per-theme --dim overrides.
 */
function measure(themeId) {
  const html = document.documentElement;
  const prev = html.dataset.theme;
  const probe = document.createElement("span");
  probe.hidden = true;
  document.body.append(probe);
  html.dataset.theme = themeId;
  const read = v => { probe.style.color = `var(${v})`; return resolve(getComputedStyle(probe).color); };
  const ground = read("--ground"), ink = read("--ink"), dim = read("--dim");
  if (prev) html.dataset.theme = prev; else delete html.dataset.theme;
  probe.remove();
  return { ink: contrast(ink, ground), dim: contrast(dim, ground) };
}

function renderThemes() {
  const current = ctx.getData()?.settings?.theme || document.documentElement.dataset.theme || "electric";
  $("themeList").innerHTML = THEMES.map(t => {
    const m = measure(t.id);
    const inkOk = m.ink >= 4.5, dimOk = m.dim >= 3;
    return `<label class="thm">
      <input type="radio" name="theme" value="${t.id}" class="vh"${t.id === current ? " checked" : ""}>
      <span class="tsample" data-theme="${t.id}" aria-hidden="true">Aa<small>Aa</small></span>
      <span class="tinfo"><b>${esc(t.name)}</b>
        <span class="${inkOk ? "" : "warn"}">Ink ${m.ink.toFixed(1)}${inkOk ? "" : " · below 4.5"}</span>
        <span class="${dimOk ? "" : "warn"}">Dim ${m.dim.toFixed(1)}${dimOk ? "" : " · below 3"}</span>
      </span>
    </label>`;
  }).join("");
}

function pickTheme(e) {
  const id = e.target.value;
  if (!THEMES.some(t => t.id === id)) return;
  ctx.applyTheme(id);
  // Saved in the data file; without a token it applies on this device only.
  if (!store.readOnlyReason()) store.change(d => { (d.settings ??= {}).theme = id; }, `Theme: ${id}`);
}

/* ---------- exclusions ---------- */

/** Turn input (name, channel URL, UC… ID or @handle) into an exclusion entry. */
function parseExclusion(raw) {
  const s = raw.trim();
  if (!s) return null;
  const data = ctx.getData();
  const id = (s.match(/(?:youtube\.com\/channel\/)?(UC[\w-]{22})\b/) || [])[1];
  if (id) return { name: data.channels[id]?.name || id, channelId: id };
  const handle = (s.match(/(?:youtube\.com\/)?(@[^/?#\s]+)/) || [])[1];
  if (handle) {
    let h = handle;
    try { h = decodeURIComponent(h); } catch {}
    const hit = Object.entries(data.channels).find(([, c]) => norm(c.handle) === norm(h));
    if (hit && !hit[0].startsWith("legacy:")) return { name: hit[1].name, channelId: hit[0] };
    if (hit) return { name: hit[1].name, channelId: null };
    return { error: `No stored channel has the handle ${h}. Enter its name or channel URL instead.` };
  }
  return { name: s, channelId: null };
}

function renderExclusions() {
  const ex = ctx.getData()?.settings?.exclusions || [];
  const ro = !!store.readOnlyReason();
  $("exList").innerHTML = ex.length
    ? ex.map((x, i) => `<li class="xrow">
        <span class="xname">${esc(x.name)}</span>
        <span class="xid">${x.channelId ? esc(x.channelId) : "matched by name until the next refresh"}</span>
        <button type="button" class="btn" data-ex="${i}"${ro ? " disabled" : ""}>Remove<span class="vh"> ${esc(x.name)}</span></button>
      </li>`).join("")
    : `<li class="xrow empty-row">No exclusions.</li>`;
  for (const el of $("exAdd").elements) el.disabled = ro;
}

function addExclusion(e) {
  e.preventDefault();
  const x = parseExclusion($("exInput").value);
  const msg = $("exMsg");
  if (!x) return;
  if (x.error) { msg.textContent = x.error; msg.hidden = false; return; }
  const ex = ctx.getData().settings?.exclusions || [];
  if (ex.some(y => (x.channelId && y.channelId === x.channelId) || norm(y.name) === norm(x.name))) {
    msg.textContent = `${x.name} is already excluded.`; msg.hidden = false; return;
  }
  msg.hidden = true;
  store.change(d => { ((d.settings ??= {}).exclusions ??= []).push(x); }, `Exclude ${x.name}`);
  $("exInput").value = "";
  $("exInput").focus();
}

function removeExclusion(btn) {
  const i = Number(btn.dataset.ex);
  const x = ctx.getData().settings.exclusions[i];
  if (!x) return;
  store.change(d => { d.settings.exclusions.splice(i, 1); }, `Remove exclusion ${x.name}`);
  ($("exList").querySelector("button") || $("exInput")).focus();
}

/* ---------- removed channels ---------- */

const removedList = () => Object.entries(ctx.getData()?.channels || {})
  .filter(([, c]) => c.subscribed === false)
  .map(([id, c]) => ({ id, ...c }))
  .sort((a, b) => (b.removedAt || "").localeCompare(a.removedAt || "") || a.name.localeCompare(b.name, "cs"));

function renderRemoved() {
  const rm = removedList();
  const ro = !!store.readOnlyReason();
  $("rmBody").innerHTML = rm.length
    ? rm.map(c => `<tr>
        <td>${esc(c.name)} <span class="dim">${esc(c.handle || "")}</span></td>
        <td class="ct">${ctx.tag(c.category)}</td>
        <td class="lt">${esc(c.removedAt ? fmtDate(c.removedAt) : "")}</td>
        <td class="act"><button type="button" class="btn" data-purge="${esc(c.id)}"${ro ? " disabled" : ""}>Purge<span class="vh"> ${esc(c.name)}</span></button></td>
      </tr>`).join("")
    : `<tr><td class="empty" colspan="4">No removed channels.</td></tr>`;
  $("rmAll").disabled = ro || !rm.length;
  $("rmAll").textContent = rm.length ? `Purge all ${rm.length}` : "Purge all";
}

async function purge(ids) {
  const data = ctx.getData();
  const names = ids.map(id => data.channels[id]?.name).filter(Boolean);
  if (!names.length) return;
  const ok = await choose({
    title: names.length === 1 ? `Purge “${names[0]}”?` : `Purge ${names.length} removed channels?`,
    text: "Their category assignment is forgotten: if you subscribe again, they return as Uncategorised. Older versions stay in the data repo history.",
    choices: [{ label: "Purge", value: true, primary: true }, { label: "Cancel", value: false }],
    cancel: false,
  });
  if (!ok) return;
  store.change(d => { for (const id of ids) delete d.channels[id]; },
    names.length === 1 ? `Purge removed channel ${names[0]}` : `Purge ${names.length} removed channels`);
  ($("rmBody").querySelector("button") || $("rmAll")).focus();
}

/* ---------- init / render ---------- */

export function render() {
  if (!ctx.getData()) return;
  renderThemes();
  renderExclusions();
  renderRemoved();
}

export function init(context) {
  ctx = context;
  $("themeList").addEventListener("change", pickTheme);
  $("exAdd").addEventListener("submit", addExclusion);
  $("exList").addEventListener("click", e => { const b = e.target.closest("[data-ex]"); if (b) removeExclusion(b); });
  $("rmBody").addEventListener("click", e => { const b = e.target.closest("[data-purge]"); if (b) purge([b.dataset.purge]); });
  $("rmAll").addEventListener("click", () => purge(removedList().map(c => c.id)));
}
