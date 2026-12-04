// Data loading and caching. Phase 1: localStorage cache + local sample file.
// Phase 3 adds GitHub load/save, debounced writes and conflict handling.

import { config } from "./config.js";

const CACHE_KEY = "ytsubs.data";

export function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch {
    // Storage full or blocked: the app still works from memory.
  }
}

/** Load the gitignored local data file (development only). Returns null when absent. */
export async function loadLocalSample() {
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return null;
  try {
    const res = await fetch(config.devSample, { cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Basic shape check so a broken file cannot crash rendering. */
export function isValidData(d) {
  return d && typeof d === "object" && Array.isArray(d.categories) && d.channels && typeof d.channels === "object";
}
