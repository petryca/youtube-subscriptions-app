// Start-up, state and rendering: main list, chip rows, refresh, report, settings.

import { $, esc, norm, isHex, fmtDate, fmtDateTime, relTime, today, setStatus, textOn, lowOnGround, resetTheme, choose } from "./ui.js";
import * as store from "./store.js";
import * as yt from "./youtube.js";
import { applyRefresh, refreshMessage } from "./refresh.js";
import * as cats from "./categories.js";
import * as settings from "./settings.js";
import { suggest } from "./suggest.js";

const THEMES = settings.THEMES.map(t => t.id);
const UNCAT = "uncat";

/* ---------- state ---------- */

let data = null;    // the subscriptions.json object
let list = [];      // visible channels: subscribed, not excluded, with computed rank
let openChips = null; // channel ID whose chip row was opened from its tag
let view = "main";    // main | settings | cats | report
const ui = { filter: "all", view: "rank", density: "max", q: "" };

try { Object.assign(ui, JSON.parse(localStorage.getItem("ytsubs.ui") || "{}"), { q: "" }); } catch {}
const saveUi = () => {
  try { localStorage.setItem("ytsubs.ui", JSON.stringify({ filter: ui.filter, view: ui.view, density: ui.density })); } catch {}
};

/* ---------- derived data ---------- */

function isExcluded(id, ch, exclusions) {
  return exclusions.some(x => (x.channelId ? x.channelId === id : norm(x.name) === norm(ch.name)));
}

/** Newest upload first; channels without uploads last; before the first refresh, the legacy rank; then name. */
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
  list.forEach((c, i) => {
    c.rank = i + 1;
    c.sug = c.cat === UNCAT ? suggest(c, data.categories) : null;
  });
}

const catById = id => data.categories.find(c => c.id === id);
const countIn = id => list.filter(c => c.cat === id).length;
const catName = id => (!id || id === UNCAT ? "Uncategorised" : catById(id)?.name ?? "Uncategorised");

/** Fill and text colour for a category (or Uncategorised). */
function paint(id) {
  if (!id || id === UNCAT || !catById(id)) return { cls: "uncat", style: "" };
  const c = catById(id);
  const fill = isHex(c.color) ? c.color : "#808080";
  return { cls: lowOnGround(fill) ? "low" : "", style: `--c:${fill};--t:${textOn(fill)}` };
}

/** A category tag; as a button it opens the chip row of that channel. */
function tag(catId, chId) {
  const p = paint(catId);
  const inner = esc(catName(catId));
  const cls = `tag ${p.cls === "uncat" ? "uncat" : ""}`;
  return chId
    ? `<button type="button" class="${cls} tagb" style="${p.style}" data-pick="${esc(chId)}" aria-expanded="${openChips === chId}" aria-label="Category: ${inner}. Change">${inner}</button>`
    : `<span class="${cls}" style="${p.style}">${inner}</span>`;
}

function channelUrl(c) {
  if (/^UC[\w-]{22}$/.test(c.id)) return "https://www.youtube.com/channel/" + c.id;
  if (c.handle) return "https://www.youtube.com/@" + encodeURIComponent(c.handle.replace(/^@/, ""));
  return "https://www.youtube.com/results?search_query=" + encodeURIComponent(c.name);
}

/* ---------- render: main list ---------- */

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

/** Row of category swatches for assigning one channel. */
function chipRow(c, cols) {
  const chips = data.categories.map(cat => {
    const p = paint(cat.id);
    const on = c.cat === cat.id;
    const sug = c.sug === cat.id;
    return `<button type="button" class="chip${sug ? " sug" : ""}" data-assign="${esc(cat.id)}" data-id="${esc(c.id)}" aria-pressed="${on}" title="${esc(cat.name)}${sug ? " (suggested)" : ""}" aria-label="${esc(cat.name)}${sug ? ", suggested" : ""}"><i class="sw8 ${p.cls}" style="${p.style}"></i><span class="cn">${esc(cat.name)}</span></button>`;
  }).join("");
  return `<tr class="chips" data-for="${esc(c.id)}"><td class="rk"></td><td colspan="${cols - 1}"><div class="chiprow" role="group" aria-label="Assign ${esc(c.name)} to a category">${chips}</div></td></tr>`;
}

function row(c, grouped, cols) {
  const latest = c.latestUpload
    ? `<span title="${esc(fmtDateTime(c.latestUpload))}">${esc(relTime(c.latestUpload))}</span>`
    : "";
  const chips = c.cat === UNCAT || openChips === c.id;
  return `<tr data-id="${esc(c.id)}"${chips ? ' class="haschips"' : ""}>
    <td class="rk">${String(c.rank).padStart(3, "0")}</td>
    <td class="nm"><div class="nmw">${avatar(c)}<div>
      <a href="${esc(channelUrl(c))}" target="_blank" rel="noopener">${esc(c.name)}</a>
      <span class="hd2">${esc(c.handle)}</span>
      ${c.description ? `<span class="ds">${esc(c.description)}</span>` : ""}
      ${grouped ? "" : `<span class="ct2">${tag(c.cat, c.id)}</span>`}
    </div></div></td>
    <td class="hd">${esc(c.handle)}</td>
    <td class="lt">${latest}</td>
    ${grouped ? "" : `<td class="ct">${tag(c.cat, c.id)}</td>`}
  </tr>${chips ? chipRow(c, cols) : ""}`;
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

  const uncat = rows.filter(c => c.cat === UNCAT);
  const withSug = uncat.filter(c => c.sug).length;
  const bar = uncat.length
    ? `<tr class="sugbar"><td colspan="${cols}"><div><span>${uncat.length} uncategorised · ${withSug ? `${withSug} with a suggestion (outlined chip)` : "no suggestions"}</span>${withSug ? `<button type="button" class="btn" id="assignAll">Assign all suggestions</button>` : ""}</div></td></tr>`
    : "";

  if (grouped) {
    $("out").innerHTML = bar + order().map(id => {
      const g = rows.filter(c => c.cat === id);
      if (!g.length) return "";
      const p = paint(id);
      return `<tr class="gh"><td colspan="${cols}"><i class="sw8 ${p.cls}" style="${p.style}"></i>${esc(catName(id))}<small>${g.length}</small></td></tr>${g.map(c => row(c, true, cols)).join("")}`;
    }).join("");
  } else {
    if (ui.view === "name") rows = [...rows].sort((a, b) => a.name.localeCompare(b.name, "cs"));
    $("out").innerHTML = bar + rows.map(c => row(c, false, cols)).join("");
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
  updateRefreshButton();
  if (view === "cats") cats.render();
  if (view === "settings") settings.render();
}

/* ---------- events: list ---------- */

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

$("out").addEventListener("click", e => {
  const pick = e.target.closest("[data-pick]");
  if (pick) {
    const id = pick.dataset.pick;
    openChips = openChips === id ? null : id;
    const inCell = !!pick.closest(".ct2");
    renderTable();
    // Keep focus on the same tag after re-render.
    const sel = `tr[data-id="${CSS.escape(id)}"] ${inCell ? ".ct2 " : "td.ct "}[data-pick]`;
    $("out").querySelector(sel)?.focus();
    return;
  }
  const chip = e.target.closest("[data-assign]");
  if (chip) assign(chip.dataset.id, chip.dataset.assign);
  if (e.target.closest("#assignAll")) assignAll();
});

async function assignAll() {
  const todo = list.filter(c => c.cat === UNCAT && c.sug);
  if (!todo.length) return;
  const ok = await choose({
    title: `Assign ${todo.length} suggestion${todo.length === 1 ? "" : "s"}?`,
    text: [
      `${todo.length} uncategorised channel${todo.length === 1 ? "" : "s"} will move to the suggested category:`,
      ...todo.slice(0, 12).map(c => `${c.name} → ${catName(c.sug)}`),
      ...(todo.length > 12 ? [`and ${todo.length - 12} more.`] : []),
    ],
    choices: [{ label: "Assign", value: true, primary: true }, { label: "Cancel", value: false }],
    cancel: false,
  });
  if (!ok) return;
  store.change(d => { for (const c of todo) d.channels[c.id].category = c.sug; },
    `Assign ${todo.length} channel${todo.length === 1 ? "" : "s"} by suggestion`);
}

// Escape closes a chip row that was opened from a tag.
$("out").addEventListener("keydown", e => {
  if (e.key !== "Escape" || !openChips) return;
  const id = openChips;
  openChips = null;
  renderTable();
  $("out").querySelector(`tr[data-id="${CSS.escape(id)}"] [data-pick]`)?.focus();
});

function assign(id, catId) {
  const ch = data?.channels[id];
  if (!ch || !catById(catId)) return;
  if (ch.category === catId) { openChips = null; renderTable(); return; }
  const wasUncat = !catById(ch.category);
  // Remember where the keyboard was, to continue with the next uncategorised row.
  const rowsBefore = [...$("out").querySelectorAll("tr.chips")];
  const pos = rowsBefore.findIndex(r => r.dataset.for === id);
  openChips = null;
  const ok = store.change(d => { d.channels[id].category = catId; }, `Assign ${ch.name} to ${catName(catId)}`);
  if (!ok) return;
  const rowsAfter = [...$("out").querySelectorAll("tr.chips")];
  const target = wasUncat ? rowsAfter[Math.min(pos, rowsAfter.length - 1)] : null;
  (target?.querySelector(".chip") || $("out").querySelector(`tr[data-id="${CSS.escape(id)}"] [data-pick]`))?.focus();
}

// Broken avatar image: fall back to the first letter (error events do not bubble, so capture).
$("out").addEventListener("error", e => {
  const img = e.target;
  if (img.tagName !== "IMG") return;
  const box = img.parentElement;
  box.textContent = box.dataset.l || "?";
  box.setAttribute("aria-hidden", "true");
}, true);

/* ---------- views: main list / settings / report ---------- */

function showView(v) {
  view = v;
  $("vMain").hidden = v !== "main";
  $("vSettings").hidden = v !== "settings";
  $("vReport").hidden = v !== "report";
  $("vCats").hidden = v !== "cats";
  $("nSettings").setAttribute("aria-pressed", v === "settings");
  $("nCats").setAttribute("aria-pressed", v === "cats");
  if (v === "cats") { cats.opened(); $("catT").scrollIntoView({ block: "nearest" }); }
  if (v === "settings") { fillRepoForm(); updateAccount(); settings.render(); $("setT").scrollIntoView({ block: "nearest" }); }
  if (v === "report") { $("repT").focus({ preventScroll: true }); $("repT").scrollIntoView({ block: "nearest" }); }
}
$("nSettings").addEventListener("click", () => showView(view === "settings" ? "main" : "settings"));
$("nCats").addEventListener("click", () => showView(view === "cats" ? "main" : "cats"));
$("repClose").addEventListener("click", () => showView("main"));
// The title goes back to the list without reloading (keeps sandbox and unsaved state); modified clicks open normally.
$("home").addEventListener("click", e => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
  e.preventDefault();
  showView("main");
  window.scrollTo(0, 0);
});

/* ---------- Google sign-in ---------- */

function updateAccount() {
  const name = yt.account();
  $("gAcct").textContent = name || (yt.ready() ? "Not signed in" : "Google sign-in not available");
  $("account").textContent = name || "Not signed in";
  $("gIn").disabled = !yt.ready() || yt.isSignedIn();
  $("gOut").disabled = !yt.isSignedIn();
}

$("gIn").addEventListener("click", () => {
  yt.signIn()   // opened directly in the click: Safari blocks popups opened later
    .then(() => { updateAccount(); setStatus("Signed in to Google", "ok"); })
    .catch(e => { updateAccount(); setStatus(e.message, "error"); });
});
$("gOut").addEventListener("click", () => { yt.signOut(); updateAccount(); setStatus("Signed out of Google"); });

/* ---------- refresh ---------- */

let refreshing = false;

function updateRefreshButton() {
  const b = $("nRefresh");
  b.disabled = refreshing || !yt.ready() || !data;
  b.title = !yt.ready() ? "Google sign-in not available" : store.readOnlyReason() ? "Needs the GitHub token (Settings)" : "";
  b.textContent = refreshing ? "Refreshing…" : "Refresh";
}

const progressText = p =>
  `Subscriptions ${p.subs[0]}/${p.subs[1] || "…"} · Channels ${p.channels[0]}/${p.channels[1] || "…"} · Uploads ${p.uploads[0]}/${p.uploads[1] || "…"}`;

$("nRefresh").addEventListener("click", () => {
  if (refreshing || !data) return;
  if (store.readOnlyReason()) { setStatus("Refresh needs the GitHub token to save. Add it in Settings.", "error"); return; }
  // Start the sign-in synchronously inside the click (Safari popup rule), then continue.
  const signing = yt.isSignedIn() ? Promise.resolve() : yt.signIn();
  runRefresh(signing);
});

async function runRefresh(signing) {
  refreshing = true;
  updateRefreshButton();
  try {
    setStatus("Signing in to Google…");
    await signing;
    updateAccount();
    setStatus("Reading YouTube…");
    const res = await yt.fetchAll(p => setStatus(progressText(p)));
    let report = null;
    // Only now, with the complete result, is anything changed (no partial saves).
    const ok = store.change(
      d => { report = applyRefresh(d, res.channels, today(), store.isoNow()); },
      () => refreshMessage(report),
    );
    if (!ok) return;
    report.units = res.units;
    store.flush();
    renderReport(report);
    showView("report");
  } catch (e) {
    setStatus(e.message || "Refresh failed.", "error");
    updateAccount();
  } finally {
    refreshing = false;
    updateRefreshButton();
  }
}

/* ---------- refresh report ---------- */

function repTable(title, items, cols) {
  if (!items.length) return "";
  return `<div class="sub"><span class="lbl">${esc(title)} (${items.length})</span></div>
    <table class="rep"><thead><tr>${cols.map(c => `<th${c.cls ? ` class="${c.cls}"` : ""}>${esc(c.head)}</th>`).join("")}</tr></thead>
    <tbody>${items.map(it => `<tr>${cols.map(c => `<td${c.cls ? ` class="${c.cls}"` : ""}>${c.cell(it)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

function renderReport(r) {
  const name = it => esc(it.name);
  const cat = it => tag(it.category);
  const facts = [
    ["Before", r.before], ["After", r.after], ["From YouTube", r.fetched],
    ["Excluded", r.excluded.length ? `${r.excluded.length}: ${r.excluded.map(x => x.name).join(", ")}` : 0],
    ["API units used", r.units],
  ];
  $("repBody").innerHTML =
    `<div class="form">${facts.map(([k, v]) => `<span class="fl">${esc(k)}</span><div class="fv"><span class="ro">${esc(v)}</span></div>`).join("")}</div>` +
    (r.added.length + r.back.length + r.removed.length + r.renamed.length + r.notFound.length + r.matched.length === 0
      ? `<p class="empty">No changes since the last refresh.</p>` : "") +
    repTable("Added: in Uncategorised", r.added, [
      { head: "Channel", cell: name },
      { head: "Suggestion", cls: "ct", cell: it => { const s = data.channels[it.id] && suggest(data.channels[it.id], data.categories); return s ? tag(s) : `<span class="dim">none</span>`; } },
    ]) +
    repTable("Back: category restored", r.back, [{ head: "Channel", cell: name }, { head: "Category", cls: "ct", cell: cat }]) +
    repTable("Removed: unsubscribed", r.removed, [{ head: "Channel", cell: name }, { head: "Category", cls: "ct", cell: cat }]) +
    repTable("Renamed", r.renamed, [
      { head: "Before", cell: it => `${esc(it.oldName)} <span class="dim">${esc(it.oldHandle)}</span>` },
      { head: "Now", cell: it => `${esc(it.name)} <span class="dim">${esc(it.handle)}</span>` },
    ]) +
    repTable("Old list: not found on YouTube", r.notFound, [
      { head: "Channel", cell: it => `${esc(it.name)} <span class="dim">${esc(it.handle)}</span>` },
      { head: "Category", cls: "ct", cell: cat },
    ]) +
    repTable("Old list: matched", r.matched, [
      { head: "Channel", cell: name },
      { head: "By", cell: it => esc(it.by) },
      { head: "Category", cls: "ct", cell: cat },
    ]);
}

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
  updateRefreshButton();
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
  updateRefreshButton();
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

cats.init({ getData: () => data, countOf: id => countIn(id) });
settings.init({ getData: () => data, tag: id => tag(id), applyTheme: id => { applyTheme(id); if (data) render(); } });
renderControls();
updateAccount();
yt.init().then(() => { updateAccount(); updateRefreshButton(); });
store.init().then(() => {
  updateRefreshButton();
  if (!data) $("out").innerHTML = `<tr><td class="empty" colspan="5">No data loaded. Open Settings and connect the data repo.</td></tr>`;
});
