// Google sign-in (Google Identity Services, token model) and YouTube Data API v3 reads.
//
// READ-ONLY. The only scope ever requested is youtube.readonly, and this module only
// calls list methods (subscriptions.list, channels.list, playlistItems.list).
// The access token (about 1 hour) is kept in localStorage until it expires, so a reload or
// reopening the Dock app within that hour needs no new sign-in. No refresh tokens, no secret.

import { config } from "./config.js";

const SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const API = "https://www.googleapis.com/youtube/v3/";
const CONCURRENCY = 6;

let tokenClient = null;
let token = null;          // { value, expires }
let pending = null;        // { resolve, reject } of the sign-in in progress
let accountName = "";

/* The stored sign-in: { value, expires, name }. Dropped when expired, on sign-out and on a 401. */
const KEY = "ytsubs.google";
function save() {
  try {
    if (token) localStorage.setItem(KEY, JSON.stringify({ ...token, name: accountName }));
    else localStorage.removeItem(KEY);
  } catch {}
}
try {
  const t = JSON.parse(localStorage.getItem(KEY) || "null");
  if (t && typeof t.value === "string" && Date.now() < t.expires) {
    token = { value: t.value, expires: t.expires };
    accountName = typeof t.name === "string" ? t.name : "";
  } else localStorage.removeItem(KEY);
} catch {}

export class YtError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }   // kind: auth | quota | network | api
}

/* ---------- sign-in ---------- */

/** Wait for the GIS script (loaded async in index.html) and create the token client. */
export async function init() {
  if (!config.googleClientId) return false;
  for (let i = 0; i < 100 && !window.google?.accounts?.oauth2; i++) await new Promise(r => setTimeout(r, 100));
  if (!window.google?.accounts?.oauth2) return false;
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: config.googleClientId,
    scope: SCOPE,
    callback: resp => {
      const p = pending; pending = null;
      if (!p) return;
      if (resp.error) return p.reject(new YtError(`Google sign-in failed: ${resp.error_description || resp.error}`, "auth"));
      if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) return p.reject(new YtError("Access to YouTube was not granted.", "auth"));
      token = { value: resp.access_token, expires: Date.now() + (Number(resp.expires_in) - 60) * 1000 };
      p.resolve();
    },
    error_callback: err => {
      const p = pending; pending = null;
      p?.reject(new YtError(err?.type === "popup_closed" ? "Sign-in window closed." : "Sign-in window blocked or failed. Allow pop-ups for this site.", "auth"));
    },
  });
  return true;
}

export const ready = () => !!tokenClient;
export const isSignedIn = () => !!token && Date.now() < token.expires;
export const account = () => (isSignedIn() ? accountName : "");

/**
 * Open the Google sign-in popup. Call it directly inside a click handler, before any
 * await: Safari blocks popups that are not opened by the user gesture itself.
 */
export function signIn() {
  if (!tokenClient) return Promise.reject(new YtError("Google sign-in is not available (script not loaded or no client ID).", "auth"));
  if (isSignedIn()) return Promise.resolve();
  const p = new Promise((resolve, reject) => { pending = { resolve, reject }; });
  tokenClient.requestAccessToken({ prompt: "" });
  return p.then(loadAccountName);
}

export function signOut() {
  if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token.value, () => {});
  token = null;
  accountName = "";
  save();
}

async function loadAccountName() {
  try {
    const r = await get("channels", { part: "snippet", mine: "true" });
    accountName = r.items?.[0]?.snippet?.title || "Signed in";
  } catch {
    accountName = "Signed in";
  }
  save();
}

/* ---------- API ---------- */

let units = 0;

async function get(resource, params) {
  if (!isSignedIn()) throw new YtError("Google sign-in expired. Click Refresh to sign in again.", "auth");
  const url = API + resource + "?" + new URLSearchParams(params);
  let res;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token.value}` } });
  } catch {
    throw new YtError("YouTube unreachable (offline?).", "network");
  }
  units++;
  if (res.ok) return res.json();
  let reason = "";
  try { reason = (await res.json()).error?.errors?.[0]?.reason || ""; } catch {}
  if (res.status === 401) { token = null; save(); throw new YtError("Google sign-in expired. Click Refresh to sign in again.", "auth"); }
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") throw new YtError("YouTube API daily quota used up. Try again tomorrow (quota resets at midnight Pacific time).", "quota");
  const e = new YtError(`YouTube API error ${res.status}${reason ? ` (${reason})` : ""}.`, "api");
  e.status = res.status;
  throw e;
}

/** Run fn over items with limited concurrency. */
async function pool(items, fn, n = CONCURRENCY) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

const topicName = url => {
  try { return decodeURIComponent(url.split("/").pop()).replace(/_/g, " "); } catch { return ""; }
};

/**
 * Fetch all subscribed channels with details and latest upload date.
 * onProgress({ subs: [done, total], channels: [done, total], uploads: [done, total] }).
 * Returns { channels: [{ id, name, handle, description, avatar, topics, latestUpload }], units }.
 */
export async function fetchAll(onProgress = () => {}) {
  units = 0;
  const prog = { subs: [0, 0], channels: [0, 0], uploads: [0, 0] };
  const tick = () => onProgress(prog);

  // 1. subscriptions.list, all pages
  const subs = [];
  let pageToken = "";
  do {
    const r = await get("subscriptions", { part: "snippet", mine: "true", maxResults: "50", ...(pageToken ? { pageToken } : {}) });
    for (const it of r.items || []) {
      const s = it.snippet;
      subs.push({ id: s.resourceId.channelId, name: s.title, description: s.description || "", avatar: s.thumbnails?.default?.url || null });
    }
    prog.subs = [subs.length, r.pageInfo?.totalResults ?? subs.length];
    tick();
    pageToken = r.nextPageToken || "";
  } while (pageToken);

  // 2. channels.list in batches of 50
  const byId = new Map(subs.map(s => [s.id, { ...s, handle: "", topics: [], uploads: null, latestUpload: null }]));
  const ids = [...byId.keys()];
  const batches = [];
  for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
  prog.channels = [0, batches.length];
  tick();
  for (const b of batches) {
    const r = await get("channels", { part: "snippet,contentDetails,topicDetails", id: b.join(","), maxResults: "50" });
    for (const it of r.items || []) {
      const c = byId.get(it.id);
      if (!c) continue;
      const sn = it.snippet || {};
      c.name = sn.title || c.name;
      c.description = sn.description ?? c.description;
      const h = sn.customUrl || "";
      c.handle = h ? (h.startsWith("@") ? h : "@" + h) : "";
      c.avatar = sn.thumbnails?.default?.url || c.avatar;
      c.uploads = it.contentDetails?.relatedPlaylists?.uploads || null;
      c.topics = (it.topicDetails?.topicCategories || []).map(topicName).filter(Boolean);
    }
    prog.channels[0]++;
    tick();
  }

  // 3. playlistItems.list for the newest upload of each channel
  const all = [...byId.values()];
  prog.uploads = [0, all.length];
  tick();
  await pool(all, async c => {
    if (c.uploads) {
      try {
        const r = await get("playlistItems", { part: "contentDetails", playlistId: c.uploads, maxResults: "1" });
        c.latestUpload = r.items?.[0]?.contentDetails?.videoPublishedAt || null;
      } catch (e) {
        if (e.kind !== "api" || e.status !== 404) throw e;   // no uploads playlist: leave null
      }
    }
    prog.uploads[0]++;
    tick();
  });

  return {
    channels: all.map(({ uploads, ...c }) => c),
    units,
  };
}
