// Merge a fresh YouTube fetch into the data file (BRIEF.md 5.2 and 6).
// Pure data logic, no DOM: applyRefresh mutates `data` and returns a report.

import { norm } from "./ui.js";

const nfc = s => String(s ?? "").normalize("NFC");
/** Handle key for matching: decoded, lower case, without @. */
function handleKey(h) {
  let s = nfc(h).trim();
  try { s = decodeURIComponent(s); } catch {}
  return s.replace(/^@/, "").toLowerCase();
}

/**
 * @param data     the subscriptions.json object (mutated)
 * @param fetched  [{ id, name, handle, description, avatar, topics, latestUpload }]
 * @param today    "YYYY-MM-DD"
 * @param now      ISO time for lastRefresh
 */
export function applyRefresh(data, fetched, today, now) {
  const chans = data.channels;
  const exclusions = (data.settings ??= {}).exclusions ??= [];
  const visibleCount = () => Object.entries(chans).filter(([id, c]) => c.subscribed !== false && !excludedId(id, c)).length;
  const excludedId = (id, c) => exclusions.some(x => (x.channelId ? x.channelId === id : norm(x.name) === norm(c.name)));

  const report = {
    before: visibleCount(),
    after: 0,
    fetched: fetched.length,
    added: [], back: [], removed: [], renamed: [], matched: [], notFound: [], excluded: [],
  };

  // Exclusions: drop excluded channels from the result and fill in their IDs.
  const kept = [];
  for (const ch of fetched) {
    const x = exclusions.find(x => (x.channelId ? x.channelId === ch.id : norm(x.name) === norm(ch.name)));
    if (x) {
      x.channelId = ch.id;
      report.excluded.push({ name: ch.name });
    } else kept.push(ch);
  }

  // Legacy entries from the migration: index by handle and by exact name.
  const legacy = new Map(Object.entries(chans).filter(([k]) => k.startsWith("legacy:")));
  const byHandle = new Map(), byName = new Map();
  for (const [k, c] of legacy) {
    if (c.handle) byHandle.set(handleKey(c.handle), k);
    byName.set(nfc(c.name).trim(), k);
  }

  const seen = new Set();
  for (const yt of kept) {
    seen.add(yt.id);
    let c = chans[yt.id];

    // First refresh after migration: re-key a legacy entry to the channel ID.
    if (!c && legacy.size) {
      const k = (yt.handle && byHandle.get(handleKey(yt.handle))) || byName.get(nfc(yt.name).trim());
      if (k && legacy.has(k)) {
        c = chans[k];
        delete chans[k];
        legacy.delete(k);
        chans[yt.id] = c;
        report.matched.push({ id: yt.id, name: yt.name, oldName: c.name, category: c.category ?? null, by: yt.handle && byHandle.get(handleKey(yt.handle)) === k ? "handle" : "name" });
        c.name = yt.name;
        c.handle = yt.handle;
      }
    }

    if (!c) {
      chans[yt.id] = c = { name: yt.name, handle: yt.handle, category: null, subscribed: true, firstSeen: today, removedAt: null };
      report.added.push({ id: yt.id, name: yt.name });
    } else {
      if (c.subscribed === false) {
        c.subscribed = true;
        c.removedAt = null;
        report.back.push({ id: yt.id, name: yt.name, category: c.category ?? null });
      }
      if (c.name !== yt.name || (c.handle || "") !== (yt.handle || "")) {
        report.renamed.push({ id: yt.id, oldName: c.name, name: yt.name, oldHandle: c.handle || "", handle: yt.handle || "" });
        c.name = yt.name;
        c.handle = yt.handle;
      }
    }

    c.description = yt.description;
    c.avatar = yt.avatar;
    c.topics = yt.topics;
    c.latestUpload = yt.latestUpload;
    delete c.legacyRank;   // ranking now comes from latestUpload
  }

  // Legacy entries nobody matched: report and mark removed.
  for (const [k, c] of legacy) {
    if (c.subscribed === false) continue;
    c.subscribed = false;
    c.removedAt = today;
    report.notFound.push({ id: k, name: c.name, handle: c.handle, category: c.category ?? null });
  }

  // Subscribed channels missing from YouTube: unsubscribed since the last refresh.
  for (const [id, c] of Object.entries(chans)) {
    if (id.startsWith("legacy:") || seen.has(id) || c.subscribed === false || excludedId(id, c)) continue;
    c.subscribed = false;
    c.removedAt = today;
    report.removed.push({ id, name: c.name, category: c.category ?? null });
  }

  data.lastRefresh = now;
  report.after = visibleCount();
  return report;
}

/** Short commit message: "Refresh: +2 −1 ~1". */
export function refreshMessage(r) {
  const parts = [];
  if (r.added.length) parts.push(`+${r.added.length}`);
  if (r.back.length) parts.push(`back ${r.back.length}`);
  if (r.removed.length + r.notFound.length) parts.push(`−${r.removed.length + r.notFound.length}`);
  if (r.renamed.length) parts.push(`~${r.renamed.length}`);
  if (r.matched.length) parts.push(`matched ${r.matched.length}`);
  return "Refresh" + (parts.length ? ": " + parts.join(" ") : ": no changes");
}
