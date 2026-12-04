// Category suggestions for uncategorised channels (BRIEF.md 5.5).
// Scores each category by keyword hits in the channel's name, description and topic
// names: case and diacritics ignored, whole words only (a keyword may be a phrase).
// A hit in the name counts double. Highest score above zero wins; a tie gives none.
// Suggestions are only shown, never applied without a click.

import { norm } from "./ui.js";

/** " word word " form: diacritics removed, lower case, every non-letter/digit run as one space. */
const words = s => " " + norm(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";

/** Precompute category keyword patterns once per category list. */
function prepare(categories) {
  return categories.map(c => ({
    id: c.id,
    keys: [...new Set((c.keywords || []).map(words).filter(k => k.trim()))],
  }));
}

let cacheKey = "", prepared = [];

/** Suggested category ID for a channel, or null. */
export function suggest(channel, categories) {
  const key = JSON.stringify(categories.map(c => [c.id, c.keywords]));
  if (key !== cacheKey) { prepared = prepare(categories); cacheKey = key; }

  const name = words(channel.name);
  const rest = words(`${channel.description || ""} ${(channel.topics || []).join(" ")}`);
  let best = null, bestScore = 0, tie = false;
  for (const c of prepared) {
    let score = 0;
    for (const k of c.keys) {
      if (name.includes(k)) score += 2;
      else if (rest.includes(k)) score += 1;
    }
    if (score > bestScore) { best = c.id; bestScore = score; tie = false; }
    else if (score === bestScore && score > 0) tie = true;
  }
  return bestScore > 0 && !tie ? best : null;
}
