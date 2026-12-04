// Data storage: localStorage cache + subscriptions.json in the private GitHub data repo.
//
// Flow: show the cached copy at once, then load the file from GitHub and keep its sha.
// Every change is debounced (3 s) and saved as one commit with the previous sha.
// A sha mismatch (409/422) is never merged silently: the user chooses theirs or mine.
// The GitHub token lives in localStorage only and is sent only to api.github.com.

import { config } from "./config.js";
import { setStatus } from "./ui.js";

const API = "https://api.github.com";
const K = { cache: "ytsubs.data", repo: "ytsubs.repo", token: "ytsubs.token" };
const SAVE_DELAY = 3000;
const IS_LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
/** Development only: http://localhost:8765/?sandbox edits the local data file in memory, never saves. */
const SANDBOX = IS_LOCAL && new URLSearchParams(location.search).has("sandbox");

/* ---------- state ---------- */

let data = null;          // the whole file as an object (unknown fields are kept)
let sha = null;           // blob sha of the file this data is based on
let rev = 0;              // bumped on every change
let savedRev = 0;         // rev that is safely on GitHub
let messages = [];        // commit message parts not yet saved
let timer = null;
let saving = false;
let readOnly = "";        // reason, or "" when saving is possible
let baseline = null;      // canonical JSON of the version on GitHub, to skip saves that change nothing
let holdUntil = 0;        // saves wait until this time (undo period)

/** The data without its volatile "updated" stamp, for comparing versions. */
const canonical = d => JSON.stringify({ ...d, updated: undefined });

const hooks = { data: () => {}, conflict: async () => "theirs" };

/** App callbacks: onData(data) after any replacement or change; onConflict(info) → "theirs" | "mine". */
export function connect({ onData, onConflict }) {
  if (onData) hooks.data = onData;
  if (onConflict) hooks.conflict = onConflict;
}

export const getData = () => data;
export const isDirty = () => rev !== savedRev;
export const readOnlyReason = () => readOnly;

/* ---------- settings: repo and token ---------- */

export function getRepo() {
  try { return { ...config.dataRepo, ...JSON.parse(localStorage.getItem(K.repo) || "{}") }; }
  catch { return { ...config.dataRepo }; }
}
export function setRepo(r) {
  localStorage.setItem(K.repo, JSON.stringify({ owner: r.owner.trim(), repo: r.repo.trim(), path: r.path.trim(), branch: r.branch.trim() }));
}
export const hasToken = () => !!localStorage.getItem(K.token);
export function setToken(t) {
  if (t) localStorage.setItem(K.token, t.trim());
  else localStorage.removeItem(K.token);
}
const repoKey = r => `${r.owner}/${r.repo}/${r.path}@${r.branch}`;

/* ---------- cache ---------- */

function readCache() {
  try {
    const c = JSON.parse(localStorage.getItem(K.cache) || "null");
    if (!c) return null;
    if (isValidData(c)) return { data: c };   // phase 1 format: the bare data object
    return isValidData(c.data) ? c : null;
  } catch { return null; }
}

function writeCache() {
  if (SANDBOX) return;
  try {
    localStorage.setItem(K.cache, JSON.stringify({ data, sha, dirty: isDirty(), messages, repo: repoKey(getRepo()) }));
  } catch { /* storage full or blocked: memory still works */ }
}

export function isValidData(d) {
  return !!d && typeof d === "object" && Array.isArray(d.categories) && !!d.channels && typeof d.channels === "object";
}

/* ---------- GitHub API ---------- */

class GhError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const encPath = p => p.split("/").map(encodeURIComponent).join("/");

async function gh(method, url, { token = localStorage.getItem(K.token), body, accept } = {}) {
  let res;
  try {
    res = await fetch(API + url, {
      method,
      cache: "no-store", // the contents API sends max-age=60; a stale read would fake a conflict
      headers: {
        Accept: accept || "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GhError(0, "GitHub unreachable (offline?)");
  }
  if (res.ok) return accept?.includes("raw") ? res.text() : res.json();
  throw new GhError(res.status, explain(res));
}

function explain(res) {
  switch (res.status) {
    case 401: return "GitHub token invalid or expired. Update it in Settings.";
    case 403: return res.headers.get("x-ratelimit-remaining") === "0"
      ? "GitHub rate limit reached. Try again later."
      : "The token lacks permission. It needs Contents: read and write on the data repo.";
    case 404: return "Repo, branch or file not found, or the token has no access to the repo.";
    case 409: case 422: return "The file changed on GitHub since it was loaded.";
    default: return `GitHub error ${res.status}.`;
  }
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

const contentsUrl = r => `/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}/contents/${encPath(r.path)}`;

async function fetchFile(r = getRepo(), token) {
  const ref = `?ref=${encodeURIComponent(r.branch)}`;
  const meta = await gh("GET", contentsUrl(r) + ref, { token });
  if (Array.isArray(meta) || meta.type !== "file") throw new GhError(0, "The data path is not a file.");
  // Files over 1 MB come without content: fetch the raw bytes separately.
  const text = meta.encoding === "base64" && meta.content
    ? b64decode(meta.content)
    : await gh("GET", contentsUrl(r) + ref, { token, accept: "application/vnd.github.raw+json" });
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new GhError(0, "The data file is not valid JSON."); }
  if (!isValidData(parsed)) throw new GhError(0, "The data file does not look like subscriptions.json.");
  return { data: parsed, sha: meta.sha };
}

async function lastCommit(r = getRepo()) {
  try {
    const q = `?path=${encodeURIComponent(r.path)}&sha=${encodeURIComponent(r.branch)}&per_page=1`;
    const [c] = await gh("GET", `/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}/commits${q}`);
    return c ? { message: c.commit.message.split("\n")[0], date: c.commit.committer?.date } : null;
  } catch { return null; }
}

/* ---------- load ---------- */

function replace(d, s) {
  data = d;
  sha = s;
  baseline = canonical(d);
  messages = [];
  rev = savedRev = 0;
  writeCache();
  hooks.data(data);
}

/** Start-up: cached copy first, then GitHub (or the local dev file when no token). */
export async function init() {
  if (SANDBOX) {
    const local = await loadLocalSample();
    if (local) replace(local, null);
    setStatus(local ? "Sandbox: changes are not saved" : "Sandbox: no local data file", local ? "" : "error");
    return;
  }
  const cached = readCache();
  const sameRepo = cached && (!cached.repo || cached.repo === repoKey(getRepo()));
  if (cached) {
    data = cached.data;
    sha = sameRepo ? cached.sha ?? null : null;
    messages = sameRepo && cached.dirty ? cached.messages ?? [] : [];
    rev = sameRepo && cached.dirty ? 1 : 0;
    savedRev = 0;
    hooks.data(data);
    setStatus(isDirty() ? "Cached copy · unsaved changes" : "Cached copy");
  }

  if (!hasToken()) {
    readOnly = "No GitHub token. Add it in Settings.";
    const local = await loadLocalSample();
    if (local) replace(local, null);
    setStatus(data ? `Read-only (${local ? "local file" : "cached"}): add a token in Settings` : "No data: connect the repo in Settings", data ? "" : "error");
    return;
  }

  readOnly = "";
  await loadRemote();
}

/** Load the file from GitHub; with unsaved local changes, resume or ask. */
export async function loadRemote() {
  setStatus("Loading from GitHub…");
  let remote;
  try {
    remote = await fetchFile();
  } catch (e) {
    setStatus(data ? `${e.message} Showing cached copy.` : e.message, "error");
    return false;
  }
  if (isDirty() && data) {
    if (remote.sha === sha) { scheduleSave(0); return true; }   // nobody else wrote: resume saving
    await resolveConflict(remote);
    return true;
  }
  replace(remote.data, remote.sha);
  setStatus("Loaded from GitHub", "ok");
  return true;
}

/** Development only: the gitignored local clone of the data repo, served by the dev server. */
async function loadLocalSample() {
  if (!IS_LOCAL) return null;
  try {
    const res = await fetch(config.devSample, { cache: "no-store" });
    if (!res.ok) return null;
    const d = await res.json();
    return isValidData(d) ? d : null;
  } catch { return null; }
}

/* ---------- change and save ---------- */

/** Apply a change: fn(data) mutates the data; message is a short commit message part (or a function returning one). */
export function change(fn, message) {
  if (!data) return false;
  if (readOnly) { setStatus(`Read-only: ${readOnly}`, "error"); return false; }
  fn(data);
  rev++;
  if (typeof message === "function") message = message(data);
  if (message) messages.push(message);
  writeCache();
  hooks.data(data);
  setStatus("Unsaved changes");
  scheduleSave();
  return true;
}

function scheduleSave(delay = SAVE_DELAY) {
  clearTimeout(timer);
  timer = setTimeout(save, delay);
}

/** Save now instead of waiting for the debounce. */
export function flush() { if (isDirty()) scheduleSave(0); }

/** Keep saves waiting for ms (for example an undo period). release() ends the wait early. */
export function hold(ms) { holdUntil = Date.now() + ms; }
export function release() { holdUntil = 0; if (isDirty()) scheduleSave(); }

/** Remove a pending commit message part (for example after an undo). */
export function dropMessage(m) {
  const i = messages.lastIndexOf(m);
  if (i >= 0) messages.splice(i, 1);
}

function commitMessage(parts) {
  const uniq = [...new Set(parts)];
  if (!uniq.length) return "Update data";
  if (uniq.length === 1) return uniq[0];
  const list = uniq.map(m => "- " + m).join("\n");
  if (uniq.every(m => m.startsWith("Assign "))) return `Assign ${uniq.length} channels\n\n${list}`;
  return `${uniq[0]} and ${uniq.length - 1} more change${uniq.length > 2 ? "s" : ""}\n\n${uniq.map(m => "- " + m).join("\n")}`;
}

export function isoNow() {
  const d = new Date(), off = -d.getTimezoneOffset(), p = n => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const local = new Date(d.getTime() + off * 6e4).toISOString().slice(0, 19);
  return `${local}${off >= 0 ? "+" : "-"}${p(off / 60)}:${p(off % 60)}`;
}

async function save() {
  if (SANDBOX) { setStatus("Sandbox: changes are not saved"); return; }
  if (!isDirty() || saving || readOnly) return;
  const wait = holdUntil - Date.now();
  if (wait > 0) { scheduleSave(wait + 50); setStatus("Unsaved changes (waiting for undo period)"); return; }
  if (canonical(data) === baseline) {
    // Net result equals the version on GitHub (for example a change and its undo): nothing to commit.
    savedRev = rev;
    messages = [];
    writeCache();
    setStatus("Saved", "ok");
    return;
  }
  saving = true;
  setStatus("Saving…");
  const r = getRepo();
  const parts = messages.slice();
  const atRev = rev;
  data.updated = isoNow();
  const snapshot = canonical(data);
  const body = {
    message: commitMessage(parts),
    content: b64encode(JSON.stringify(data, null, 2) + "\n"),
    branch: r.branch,
    ...(sha ? { sha } : {}),
  };
  try {
    const res = await gh("PUT", contentsUrl(r), { body });
    sha = res.content.sha;
    baseline = snapshot;
    savedRev = atRev;
    messages = messages.slice(parts.length); // keep parts added during the save
    writeCache();
    setStatus(isDirty() ? "Unsaved changes" : "Saved", isDirty() ? "" : "ok");
  } catch (e) {
    if (e.status === 409 || e.status === 422) {
      saving = false;
      await resolveConflict();
      return;
    }
    setStatus(`Not saved: ${e.message}`, "error");
  } finally {
    saving = false;
  }
  if (isDirty()) scheduleSave();
}

async function resolveConflict(remote) {
  setStatus("The file changed on GitHub", "error");
  try {
    remote = remote || await fetchFile();
  } catch (e) {
    setStatus(`Not saved: ${e.message}`, "error");
    return;
  }
  const info = await lastCommit();
  const choice = await hooks.conflict(info);
  if (choice === "mine") {
    sha = remote.sha;
    messages.push("Overwrite with local version");
    scheduleSave(0);
  } else {
    replace(remote.data, remote.sha);
    setStatus("Loaded the version from GitHub. Local changes discarded.", "ok");
  }
}

window.addEventListener("beforeunload", e => {
  if (!SANDBOX && (isDirty() || saving)) { e.preventDefault(); e.returnValue = ""; }
});

/* ---------- settings helpers ---------- */

/** Check the given repo settings and token without saving them. Returns lines for the user. */
export async function testConnection(r, token) {
  const t = token || localStorage.getItem(K.token);
  if (!t) return { ok: false, lines: ["No token entered."] };
  const lines = [];
  try {
    const repo = await gh("GET", `/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}`, { token: t });
    lines.push(`Repo ${repo.full_name} found (${repo.private ? "private" : "PUBLIC: make it private"}).`);
    const f = await fetchFile(r, t);
    const n = Object.values(f.data.channels).filter(c => c.subscribed !== false).length;
    lines.push(`${r.path} on ${r.branch}: ${n} channels, ${f.data.categories.length} categories.`);
    lines.push("Write access is confirmed by the first save.");
    return { ok: true, lines };
  } catch (e) {
    lines.push(e.message);
    return { ok: false, lines };
  }
}

/** After repo settings or token change: reconnect and reload. */
export async function reconnect() {
  if (!hasToken()) {
    readOnly = "No GitHub token. Add it in Settings.";
    setStatus("Read-only: add a token in Settings");
    return false;
  }
  readOnly = "";
  rev = savedRev; messages = []; sha = null; // settings changed: start clean from the repo
  return loadRemote();
}

/** Save the current data as a local JSON file. */
export function download() {
  if (!data) return;
  const blob = new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `subscriptions-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
