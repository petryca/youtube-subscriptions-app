// Start-up, state and rendering of the main view.

import { $, esc, norm, isHex, fmtDate, fmtDateTime, relTime, setStatus, textOn, lowOnGround, resetTheme, choose } from "./ui.js";
import * as store from "./store.js";

const THEMES = ["electric", "cyberpunk", "steel"];
const UNCAT = "uncat";

/* ---------- state ---------- */

let data = null;    // the subscriptions.json object
let list = [];      // visible channels: subscribed, not excluded, with computed rank
const ui = { filter: "all", view: "rank", density: "max", q: "" };

try { Object.assign(ui, JSON.parse(localStorage.getItem("ytsubs.ui") || "{}"), { q: "" }); } catch {}
const saveUi = () => {
  try { localStorage.setItem("ytsubs.ui", JSON.stringify({ filter: ui.filter, view: ui.view, density: ui.density })); } catch {}
};

/* ---------- derived data ---------- */

function isExcluded(id, ch, exclusions) {
  return exclusions.some(x => (x.channelId ? x.channelId === id : norm(x.name) === norm(ch.name)));
}

/** Newest upload first; before the first refresh, the legacy rank; then name. */
function byActivity(a, b) {
  const ta = a.latestUpload ? Date.parse(a.latestUpload) : NaN;
  const tb = b.latestUpload ? Date.parse(b.latestUpload) : NaN;
  if (!isNaN(ta) || !isNaN(tb)) {
    if (isNaN(ta)) return 1;
    if (isNaN(tb)) return -1;
    if (ta !== tb) return tb - ta;
  } else {
    const ra = a.legacyRank ?? Infinity, rb = b.legacyRank ?? Infinity;
    if (ra !== rb) return ra - rb;
  }
  return a.name.localeCompare(b.name, "cs");
}

function derive() {
  const exclusions = data.settings?.exclusions ?? [];
  const catIds = new Set(data.categories.map(c => c.id));
  list = Object.entries(data.channels)
    .filter(([id, ch]) => ch.subscribed !== false && !isExcluded(id, ch, exclusions))
    .map(([id, ch]) => ({
      ...ch,
      id,
      name: ch.name ?? "",
      handle: ch.handle ?? "",
      description: ch.description ?? "",
      cat: catIds.has(ch.category) ? ch.category : UNCAT,
    }))
    .sort(byActivity);
  list.forEach((c, i) => { c.rank = i + 1; });
}

const catById = id => data.categories.find(c => c.id === id);
const countIn = id => list.filter(c => c.cat === id).length;

/** Fill and text colour for a category (or Uncategorised). */
function paint(id) {
  if (id === UNCAT) return { cls: "uncat", style: "" };
  const c = catById(id);
  const fill = isHex(c?.color) ? c.color : "#808080";
  return { cls: lowOnGround(fill) ? "low" : "", style: `--c:${fill};--t:${textOn(fill)}` };
}

const catName = id => (id === UNCAT ? "Uncategorised" : catById(id)?.name ?? "");

function channelUrl(c) {
  if (/^UC[\w-]{22}$/.test(c.id)) return "https://www.youtube.com/channel/" + c.id;
  if (c.handle) return "https://www.youtube.com/@" + encodeURIComponent(c.handle.replace(/^@/, ""));
  return "https://www.youtube.com/results?search_query=" + encodeURIComponent(c.name);
}

/* ---------- render ---------- */

function renderMetrics() {
  $("mN").textContent = list.length;
  $("mC").textContent = data.categories.length;
  $("mR").textContent = data.lastRefresh ? fmtDate(data.lastRefresh) : "Never";
}

/** Categories in display order, with Uncategorised first when it has channels. */
function order() {
  const ids = data.categories.map(c => c.id);
  return countIn(UNCAT) ? [UNCAT, ...ids] : ids;
}

function renderScaleAndLegend() {
  const ids = order();
  const strip = $("strip");
  strip.className = "scale" + (ui.filter !== "all" ? " sel" : "");
  strip.innerHTML = ids.map(id => {
    const n = countIn(id), p = paint(id);
    return n ? `<span data-f="${esc(id)}" data-n="${n}" class="${p.cls === "uncat" ? "uncat " : ""}${ui.filter === id ? "on" : ""}" style="flex:${n};${p.style}" title="${esc(catName(id))}: ${n}"></span>` : "";
  }).join("");

  $("legend").innerHTML =
    `<button type="button" class="lg" data-f="all" aria-pressed="${ui.filter === "all"}"><i class="sw8 none"></i>All categories<small>${list.length}</small></button>` +
    ids.map(id => {
      const n = countIn(id), p = paint(id), un = id === UNCAT;
      return `<button type="button" class="lg" data-f="${esc(id)}" aria-pressed="${ui.filter === id}"><i class="sw8 ${p.cls}" style="${p.style}"></i>${esc(catName(id))}<small${un ? ' class="badge"' : ""}>${n}</small></button>`;
    }).join("");
}

function renderControls() {
  for (const b of document.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", b.dataset.view === ui.view);
  for (const b of document.querySelectorAll("[data-density]")) b.setAttribute("aria-pressed", b.dataset.density === ui.density);
  document.body.classList.toggle("min", ui.density === "min");
  // No upload dates before the first refresh: hide the empty Latest column.
  document.body.classList.toggle("nolatest", !list.some(c => c.latestUpload));
}

function avatar(c) {
  const letter = esc((Array.from(c.name.trim())[0] || "?").toUpperCase());
  if (c.avatar && /^https:\/\//.test(c.avatar)) {
    return `<span class="av" data-l="${letter}"><img src="${esc(c.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer" width="32" height="32"></span>`;
  }
  return `<span class="av" aria-hidden="true">${letter}</span>`;
}

function row(c, grouped) {
  const p = paint(c.cat);
  const tag = `<span class="tag ${p.cls === "uncat" ? "uncat" : ""}" style="${p.style}">${esc(catName(c.cat))}</span>`;
  const latest = c.latestUpload
    ? `<span title="${esc(fmtDateTime(c.latestUpload))}">${esc(relTime(c.latestUpload))}</span>`
    : "";
  return `<tr>
    <td class="rk">${String(c.rank).padStart(3, "0")}</td>
    <td class="nm"><div class="nmw">${avatar(c)}<div>
      <a href="${esc(channelUrl(c))}" target="_blank" rel="noopener">${esc(c.name)}</a>
      <span class="hd2">${esc(c.handle)}</span>
      ${c.description ? `<span class="ds">${esc(c.description)}</span>` : ""}
      ${grouped ? "" : `<span class="ct2">${tag}</span>`}
    </div></div></td>
    <td class="hd">${esc(c.handle)}</td>
    <td class="lt">${latest}</td>
    ${grouped ? "" : `<td class="ct">${tag}</td>`}
  </tr>`;
}

function renderTable() {
  const grouped = ui.view === "group";
  const cols = grouped ? 4 : 5;
  $("th").innerHTML = `<tr><th class="rk">No.</th><th>Channel</th><th class="hd">Handle</th><th class="lt">Latest</th>${grouped ? "" : `<th class="ct">Category</th>`}</tr>`;

  const q = norm(ui.q.trim());
  let rows = list.filter(c =>
    (ui.filter === "all" || c.cat === ui.filter) &&
    (!q || norm(`${c.name} ${c.handle} ${c.description}`).includes(q)));

  $("count").textContent = rows.length === list.length ? `${rows.length} shown` : `${rows.length} of ${list.length}`;

  if (!rows.length) {
    $("out").innerHTML = `<tr><td class="empty" colspan="${cols}">${list.length ? "No channel matches." : "No channels yet."}</td></tr>`;
    return;
  }

  if (grouped) {
    $("out").innerHTML = order().map(id => {
      const g = rows.filter(c => c.cat === id);
      if (!g.length) return "";
      const p = paint(id);
      return `<tr class="gh"><td colspan="${cols}"><i class="sw8 ${p.cls}" style="${p.style}"></i>${esc(catName(id))}<small>${g.length}</small></td></tr>${g.map(c => row(c, true)).join("")}`;
    }).join("");
  } else {
    if (ui.view === "name") rows = [...rows].sort((a, b) => a.name.localeCompare(b.name, "cs"));
    $("out").innerHTML = rows.map(c => row(c, false)).join("");
  }
}

function render() {
  if (!data) return;
  if (ui.filter !== "all" && !(ui.filter === UNCAT ? countIn(UNCAT) : catById(ui.filter))) ui.filter = "all";
  renderMetrics();
  renderScaleAndLegend();
  renderControls();
  renderTable();
}

/* ---------- theme ---------- */

function applyTheme(name) {
  const t = THEMES.includes(name) ? name : "electric";
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("ytsubs.theme", t); } catch {}
  resetTheme();
}

/* ---------- data in ---------- */

function setData(d) {
  data = d;
  applyTheme(d.settings?.theme);
  derive();
  render();
}

/* ---------- events ---------- */

function pickFilter(e) {
  const el = e.target.closest("[data-f]");
  if (!el) return;
  const f = el.dataset.f;
  ui.filter = ui.filter === f && f !== "all" ? "all" : f;
  saveUi();
  render();
}

$("legend").addEventListener("click", pickFilter);
$("strip").addEventListener("click", pickFilter);
document.querySelector(".ctl").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.view) ui.view = b.dataset.view;
  else if (b.dataset.density) ui.density = b.dataset.density;
  else return;
  saveUi();
  render();
});
$("q").addEventListener("input", e => { ui.q = e.target.value; renderTable(); });

// Broken avatar image: fall back to the first letter (error events do not bubble, so capture).
$("out").addEventListener("error", e => {
  const img = e.target;
  if (img.tagName !== "IMG") return;
  const box = img.parentElement;
  box.textContent = box.dataset.l || "?";
  box.setAttribute("aria-hidden", "true");
}, true);

/* ---------- views: main list / settings ---------- */

let view = "main";
function showView(v) {
  view = v;
  $("vMain").hidden = v !== "main";
  $("vSettings").hidden = v !== "settings";
  $("nSettings").setAttribute("aria-pressed", v === "settings");
  if (v === "settings") { fillRepoForm(); $("setT").scrollIntoView({ block: "nearest" }); }
}
$("nSettings").addEventListener("click", () => showView(view === "settings" ? "main" : "settings"));

/* ---------- settings: GitHub connection ---------- */

function fillRepoForm() {
  const r = store.getRepo();
  $("gOwner").value = r.owner;
  $("gRepo").value = r.repo;
  $("gPath").value = r.path;
  $("gBranch").value = r.branch;
  $("gToken").value = "";
  $("gToken").placeholder = store.hasToken() ? "Saved (hidden). Type to replace." : "github_pat_…";
  $("gForget").disabled = !store.hasToken();
}

const formRepo = () => ({ owner: $("gOwner").value.trim(), repo: $("gRepo").value.trim(), path: $("gPath").value.trim(), branch: $("gBranch").value.trim() });

function showResult(lines, ok) {
  const box = $("gResult");
  box.replaceChildren(...[].concat(lines).map(t => Object.assign(document.createElement("p"), { textContent: t })));
  box.dataset.state = ok ? "ok" : "error";
  box.hidden = false;
}

$("repoForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (store.isDirty()) { showResult("Unsaved changes are still being saved. Try again in a few seconds.", false); return; }
  store.setRepo(formRepo());
  const t = $("gToken").value.trim();
  if (t) store.setToken(t);
  fillRepoForm();
  showResult("Saved. Loading the data file…", true);
  const ok = await store.reconnect();
  showResult(ok ? "Saved and loaded from GitHub." : $("stText").textContent, !!ok);
});

$("gTest").addEventListener("click", async () => {
  showResult("Testing…", true);
  const res = await store.testConnection(formRepo(), $("gToken").value.trim());
  showResult(res.lines, res.ok);
});

$("gForget").addEventListener("click", async () => {
  const ok = await choose({
    title: "Remove the GitHub token?",
    text: "The app stays usable read-only from the cached copy. You can paste the token again at any time.",
    choices: [{ label: "Remove token", value: true, primary: true }, { label: "Cancel", value: false }],
    cancel: false,
  });
  if (!ok) return;
  store.setToken("");
  fillRepoForm();
  await store.reconnect();
  showResult("Token removed from this browser.", true);
});

$("dlJson").addEventListener("click", () => store.download());

/* ---------- start ---------- */

store.connect({
  onData: setData,
  onConflict: info => choose({
    title: "The data file changed on GitHub",
    text: [
      "Someone (or this app in another window) saved the file after this copy was loaded.",
      info ? `Latest commit: "${info.message}"${info.date ? `, ${fmtDateTime(info.date)}` : ""}.` : "",
      "Load theirs discards the changes made here. Keep mine overwrites the file on GitHub; the other version stays in the repo history.",
    ].filter(Boolean),
    choices: [
      { label: "Load theirs", value: "theirs", primary: true },
      { label: "Keep mine", value: "mine" },
    ],
  }),
});

renderControls();
store.init().then(() => {
  if (!data) $("out").innerHTML = `<tr><td class="empty" colspan="5">No data loaded. Open Settings and connect the data repo.</td></tr>`;
});
