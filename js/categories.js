// Category management view: create, rename, recolour, keywords, delete with undo, reorder.

import { $, esc, norm, isHex, choose } from "./ui.js";
import * as store from "./store.js";
import { sortable } from "./dnd.js";

const UNDO_MS = 15000;
let ctx = null;          // { getData, countOf }
let undo = null;         // { timer, tick, restore, message }

/* ---------- helpers ---------- */

const grip = `<svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><g fill="currentColor"><circle cx="2" cy="2" r="1.5"/><circle cx="8" cy="2" r="1.5"/><circle cx="2" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="2" cy="14" r="1.5"/><circle cx="8" cy="14" r="1.5"/></g></svg>`;

function newId(cats) {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  const used = new Set(cats.map(c => c.id));
  let id;
  do {
    const r = crypto.getRandomValues(new Uint8Array(6));
    id = "cat_" + Array.from(r, b => abc[b % abc.length]).join("");
  } while (used.has(id));
  return id;
}

/** Hue (0–360) of a hex colour, or NaN for greys. */
function hueOf(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 1e-6) return NaN;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return "#" + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
}

/** Default colour for a new category: the first free hue of the palette family (25° steps, S/L 55%). */
export function nextColour(cats) {
  const hues = cats.map(c => hueOf(c.color)).filter(h => !isNaN(h));
  const dist = h => Math.min(...hues.map(x => Math.min(Math.abs(x - h), 360 - Math.abs(x - h))), 360);
  for (let h = 0; h < 360; h += 25) if (dist(h) >= 12.5) return hslHex(h, 55, 55);
  // All palette steps taken: use the middle of the largest gap between the existing hues.
  const s = [...hues].sort((a, b) => a - b);
  let mid = 0, gap = -1;
  s.forEach((h, i) => {
    const next = i + 1 < s.length ? s[i + 1] : s[0] + 360;
    if (next - h > gap) { gap = next - h; mid = (h + gap / 2) % 360; }
  });
  return hslHex(mid, 55, 55);
}

function validName(name, cats, exceptId) {
  const n = name.trim();
  if (!n) return "The name cannot be empty.";
  if (norm(n) === "uncategorised" || norm(n) === "uncategorized") return "“Uncategorised” is reserved.";
  if (cats.some(c => c.id !== exceptId && norm(c.name.trim()) === norm(n))) return `A category named “${n}” already exists.`;
  return "";
}

const parseKeywords = s => [...new Set(s.split(",").map(k => k.trim().toLowerCase()).filter(Boolean))];

function message(text, ok = false) {
  const m = $("catMsg");
  m.textContent = text;
  m.dataset.state = ok ? "ok" : "error";
  m.hidden = !text;
}

const announce = text => { $("liveCats").textContent = text; };

/* ---------- render ---------- */

export function render() {
  const data = ctx.getData();
  if (!data) return;
  const ro = !!store.readOnlyReason();

  // Keep focus on the same field of the same row across re-renders.
  const a = document.activeElement;
  const keep = a && $("catList").contains(a) ? { id: a.closest("[data-id]")?.dataset.id, f: a.dataset.f } : null;

  $("catList").innerHTML = data.categories.map((c, i) => {
    const col = isHex(c.color) ? c.color : "#808080";
    const nm = esc(c.name);
    return `<li class="crow" data-id="${esc(c.id)}">
      <button type="button" class="grip" data-f="grip" aria-pressed="false" aria-label="Reorder ${nm}, position ${i + 1} of ${data.categories.length}" aria-describedby="catHelp"${ro ? " disabled" : ""}>${grip}</button>
      <label class="cc"><span class="vh">Colour of ${nm}</span><input type="color" data-f="color" value="${col}"${ro ? " disabled" : ""}></label>
      <input class="cname" data-f="name" value="${nm}" aria-label="Name" spellcheck="false" autocomplete="off"${ro ? " disabled" : ""}>
      <span class="cnt" title="Channels">${ctx.countOf(c.id)}</span>
      <input class="ckw" data-f="keywords" value="${esc((c.keywords || []).join(", "))}" aria-label="Keywords for ${nm}" placeholder="keywords, comma separated" spellcheck="false" autocomplete="off"${ro ? " disabled" : ""}>
      <button type="button" class="btn cdel" data-f="delete"${ro ? " disabled" : ""}>Delete<span class="vh"> ${nm}</span></button>
    </li>`;
  }).join("");

  $("catRo").hidden = !ro;
  for (const el of $("catNew").elements) el.disabled = ro;

  if (keep?.id) $("catList").querySelector(`[data-id="${CSS.escape(keep.id)}"] [data-f="${keep.f}"]`)?.focus();
}

/* ---------- actions ---------- */

const rowOf = el => el.closest("[data-id]");
const catOf = el => ctx.getData().categories.find(c => c.id === rowOf(el)?.dataset.id);

function rename(input) {
  const c = catOf(input);
  if (!c) return;
  const name = input.value.trim();
  if (name === c.name) { input.value = c.name; return; }
  const err = validName(name, ctx.getData().categories, c.id);
  if (err) { message(err); input.value = c.name; return; }
  message("");
  const old = c.name;
  store.change(d => { d.categories.find(x => x.id === c.id).name = name; }, `Rename category ${old} to ${name}`);
}

function setKeywords(input) {
  const c = catOf(input);
  if (!c) return;
  const kw = parseKeywords(input.value);
  if (kw.join(",") === (c.keywords || []).join(",")) { input.value = kw.join(", "); return; }
  store.change(d => { d.categories.find(x => x.id === c.id).keywords = kw; }, `Edit keywords of ${c.name}`);
}

function setColour(input) {
  const c = catOf(input);
  if (!c || !isHex(input.value) || input.value.toLowerCase() === c.color.toLowerCase()) return;
  const col = input.value.toLowerCase();
  store.change(d => { d.categories.find(x => x.id === c.id).color = col; }, `Change colour of ${c.name}`);
}

async function remove(btn) {
  const c = catOf(btn);
  if (!c) return;
  const n = ctx.countOf(c.id);
  const ok = await choose({
    title: `Delete “${c.name}”?`,
    text: n ? `${n} channel${n === 1 ? "" : "s"} will move to Uncategorised. You can undo for 15 seconds.` : "No channels are in this category. You can undo for 15 seconds.",
    choices: [{ label: "Delete", value: true, primary: true }, { label: "Cancel", value: false }],
    cancel: false,
  });
  if (!ok) return;
  finishUndo(); // an earlier undo period ends now

  const data = ctx.getData();
  const index = data.categories.findIndex(x => x.id === c.id);
  const snapshot = structuredClone(data.categories[index]);
  const assigned = Object.entries(data.channels).filter(([, ch]) => ch.category === c.id).map(([id]) => id);
  const msg = `Delete category ${c.name} (${assigned.length} channel${assigned.length === 1 ? "" : "s"} to Uncategorised)`;

  store.hold(UNDO_MS);
  store.change(d => {
    d.categories.splice(index, 1);
    for (const id of assigned) d.channels[id].category = null;
  }, msg);

  const restore = () => store.change(d => {
    d.categories.splice(Math.min(index, d.categories.length), 0, snapshot);
    for (const id of assigned) if (d.channels[id] && d.channels[id].category == null) d.channels[id].category = snapshot.id;
  }, null);

  showUndo(`Deleted “${c.name}”. ${assigned.length} channel${assigned.length === 1 ? "" : "s"} moved to Uncategorised.`, restore, msg);
  $("undoBtn").focus();
}

function showUndo(text, restore, msg) {
  const end = Date.now() + UNDO_MS;
  $("undoText").textContent = text;
  $("undoBar").hidden = false;
  const tick = () => { $("undoBtn").textContent = `Undo (${Math.max(0, Math.ceil((end - Date.now()) / 1000))} s)`; };
  tick();
  undo = { restore, msg, tick: setInterval(tick, 1000), timer: setTimeout(finishUndo, UNDO_MS) };
}

/** End the undo period without undoing: the save may go ahead. */
function finishUndo() {
  if (!undo) return;
  clearInterval(undo.tick);
  clearTimeout(undo.timer);
  undo = null;
  $("undoBar").hidden = true;
  store.release();
}

function doUndo() {
  if (!undo) return;
  const u = undo;
  u.restore();
  store.dropMessage(u.msg);
  finishUndo();
  announce("Delete undone.");
  message("Delete undone.", true);
}

function create(e) {
  e.preventDefault();
  const data = ctx.getData();
  const name = $("ncName").value.trim();
  const err = validName(name, data.categories);
  if (err) { message(err); $("ncName").focus(); return; }
  const col = isHex($("ncColour").value) ? $("ncColour").value.toLowerCase() : nextColour(data.categories);
  const cat = { id: newId(data.categories), name, color: col, keywords: parseKeywords($("ncKeywords").value) };
  if (!store.change(d => { d.categories.push(cat); }, `Create category ${name}`)) return;
  message(`Created “${name}”.`, true);
  announce(`Category ${name} created.`);
  $("catNew").reset();
  $("ncColour").value = nextColour(ctx.getData().categories);
  $("ncName").focus();
}

function reorder(from, to) {
  const id = ctx.getData().categories[from]?.id;
  store.change(d => {
    const [c] = d.categories.splice(from, 1);
    d.categories.splice(to, 0, c);
  }, "Reorder categories");
  $("catList").querySelector(`[data-id="${CSS.escape(id)}"] .grip`)?.focus();
}

/* ---------- init ---------- */

export function init(context) {
  ctx = context;
  const list = $("catList");

  list.addEventListener("keydown", e => {
    const f = e.target.dataset.f;
    if (f !== "name" && f !== "keywords") return;
    if (e.key === "Enter") { e.preventDefault(); e.target.blur(); }
    if (e.key === "Escape") {
      const c = catOf(e.target);
      e.target.value = f === "name" ? c.name : (c.keywords || []).join(", ");
      message("");
    }
  });
  // Blur (also triggered by Enter) saves; Escape has already restored the value.
  list.addEventListener("focusout", e => {
    if (e.target.dataset.f === "name") rename(e.target);
    if (e.target.dataset.f === "keywords") setKeywords(e.target);
  });
  list.addEventListener("change", e => { if (e.target.dataset.f === "color") setColour(e.target); });
  list.addEventListener("click", e => { const b = e.target.closest('[data-f="delete"]'); if (b) remove(b); });

  sortable(list, {
    item: "li",
    handle: ".grip",
    name: el => catOf(el)?.name ?? "Category",
    onReorder: reorder,
    announce,
  });

  $("catNew").addEventListener("submit", create);
  $("undoBtn").addEventListener("click", doUndo);
}

/** Called when the view opens. */
export function opened() {
  message("");
  const data = ctx.getData();
  if (data && !$("ncName").value) $("ncColour").value = nextColour(data.categories);
  render();
}
