# BRIEF.md: build YTSUBS as a GitHub Pages app

Owner: David Petryca (Google account david@petryca.com, macOS, Safari).
Date of brief: 4 Dec 2026.
Read `CLAUDE.md` (rules) and `STYLE.md` (visual language) with this brief.

---

## 1. Background and goal

David keeps a categorised list of his YouTube subscriptions, because YouTube has no way to group subscriptions. Until now the list was a claude.ai HTML artifact that Claude updated by reading youtube.com/feed/channels in a browser and choosing categories itself. That process is slow, needs a chat session, and cannot run from the page (the artifact sandbox blocks external requests and Google sign-in).

**Goal:** a standalone static web app, hosted on GitHub Pages, that:
- reads the subscriptions directly from the **YouTube Data API v3** (read-only),
- stores categories and assignments in a **private GitHub repo** through the GitHub API,
- lets David manage everything himself: refresh, assign categories, create, rename, delete, recolour and reorder categories, switch colour themes,
- keeps the look of the current app (`reference/current-app.html`, rules in `STYLE.md`).

After launch this app becomes the **single master** of the list. The claude.ai artifact is retired.

---

## 2. Decisions already made (do not reopen without asking)

| Topic | Decision | Rejected alternatives and why |
|---|---|---|
| Data source | YouTube Data API v3 with OAuth, scope `youtube.readonly` only | Browser scraping (slow, fragile); bookmarklet + paste (manual) |
| App type | Static page on **GitHub Pages** | Electron (heavy, signing, npm); local page with `python3 -m http.server` + launchd (needs a server on the Mac); claude.ai artifact (sandbox blocks API and sign-in) |
| Storage | `subscriptions.json` in a **private GitHub repo**, read and written by the page through the GitHub REST API with a fine-grained token limited to that repo | `localStorage` only (easily lost, one browser); local Python save server (needs a server) |
| Launching | Safari **File > Add to Dock** on the Pages URL | AppleScript launcher (not needed without a local server) |
| Channel identity | YouTube **channel ID** | Handle or name (both change) |
| Category identity | Permanent **category ID** | List position (breaks on delete/reorder) |
| New channels | Go to **Uncategorised**; app suggests, user assigns | Automatic assignment |
| Activity ranking | By **date of latest upload** (newest = rank 1) | YouTube's "New activity" order (not available in the API; `order=unread` is undocumented) |
| Reordering | Drag and drop with pointer events + keyboard fallback | HTML5 drag and drop (unreliable on touch) |
| Colour picking | Native `<input type="color">` (macOS Colours panel via "Show Colors…", iOS picker) | Custom picker |
| Themes | Electric, Cyberpunk, Steel; two colours each in a variables block at the top of the CSS | Light/Dark/Auto |
| Font | One global font from Google Fonts, set in a block at the top of the CSS | Fonts hard-coded per rule |
| Row density | Min / Max toggle (Max = avatar + description) | Separate Descriptions switch |

---

## 3. Architecture

### 3.1 Repos
1. **App repo (public)**, e.g. `ytsubs`: the static app, served by GitHub Pages from the default branch root.
2. **Data repo (private)**, e.g. `ytsubs-data`: contains only `subscriptions.json`. Every save is a commit, so the Git history is the undo history and the backup.

Optional: a custom subdomain such as `yt.davidpetryca.com` for the Pages site. Benefit: the app gets its own browser storage instead of sharing `davidpetryca.github.io` storage with other Pages sites. If used, register that origin with Google too.

### 3.2 App files (no build step)
```
index.html
style.css            theme variables block at the very top
js/config.js         Google client ID, default data repo owner/name/path/branch
js/app.js            start-up, state, render
js/youtube.js        Google sign-in and YouTube API calls
js/store.js          GitHub load/save, cache, conflict handling
js/categories.js     category management view
js/dnd.js            pointer-event drag and drop
js/suggest.js        category suggestions
js/ui.js             shared helpers: escaping, dialogs, status line, contrast
tools/migrate.py     one-off: builds the first subscriptions.json from reference/current-app.html
reference/           current app (design reference + data), NOT committed (gitignored)
CLAUDE.md BRIEF.md STYLE.md README.md
```
ES modules loaded with `<script type="module">`. External script: Google Identity Services `https://accounts.google.com/gsi/client` only. Fonts from Google Fonts.

### 3.3 Sign-in and tokens
- **Google:** Google Identity Services *token model* (`google.accounts.oauth2.initTokenClient`) with scope `https://www.googleapis.com/auth/youtube.readonly`. Access token lives in memory only (valid about 1 hour); "Sign in with Google" is needed once per session before a refresh. No refresh tokens, no client secret.
- **GitHub:** fine-grained personal access token, repository access = the data repo only, permission **Contents: read and write**, nothing else. Entered in Settings, stored in `localStorage`, sent only to `api.github.com`. Show clearly when it is missing, invalid or expired.
- Note: a Safari Dock web app has its own storage, separate from Safari. The token and the theme cache must be entered once inside the Dock app. The data itself is in GitHub, so nothing else differs.

---

## 4. Data model: `subscriptions.json`

```json
{
  "version": 1,
  "updated": "2026-12-04T09:15:00+01:00",
  "lastRefresh": "2026-12-04T09:14:31+01:00",
  "settings": {
    "theme": "electric",
    "exclusions": [
      {"name": "Chaffy", "channelId": null},
      {"name": "Smells Like Almonds", "channelId": null}
    ]
  },
  "categories": [
    {"id": "cat_science", "name": "Science & Space", "color": "#cb4e4e", "keywords": ["science", "space", "astronomy", "physics"]}
  ],
  "channels": {
    "UCHnyfMqiRRG1u-2MsSQLbXA": {
      "name": "Veritasium",
      "handle": "@veritasium",
      "description": "An element of truth…",
      "avatar": "https://yt3.ggpht.com/…=s88-c-k-c0x00ffffff-no-rj",
      "topics": ["Knowledge", "Science"],
      "latestUpload": "2026-12-02T15:00:05Z",
      "category": "cat_science",
      "subscribed": true,
      "firstSeen": "2026-12-04",
      "removedAt": null
    }
  }
}
```

Rules:
- `categories` is an ordered array: its order is the display order (legend, scale bar, group view, chip rows).
- `channel.category` is a category ID or `null` (= Uncategorised).
- Channels you unsubscribe from are kept with `subscribed: false` and `removedAt` set, so their category returns if you subscribe again. They are hidden from all views except a "Removed" list in Settings, where they can be purged.
- `rank` is not stored; it is computed from `latestUpload` (newest first, ties by name, channels without uploads last).
- Exclusions match by `channelId` once known; until then by exact name (case-insensitive), and the first refresh fills in the ID.
- Unknown fields must be preserved on save (forward compatibility).

---

## 5. Features

### 5.1 Main view (port of the current app)
Keep everything the current app does, in the same layout (see `STYLE.md` and the reference):
- Title block: logo + `YTSUBS`, metrics: Channels, Categories, Last refresh (date). Add a fourth cell or a control for: Refresh, Categories, Settings (as cells in the same grid language).
- Scale bar: one segment per category in category order, width by count, click to filter. Uncategorised appears as its own segment when it has channels.
- Legend: "All categories" + each category with count, click to filter, click again to clear.
- Control strip (sticky): search across name, handle and description with Czech/Slovak diacritics ignored; views **By activity**, **By category**, **A to Z** (Czech collation `localeCompare(…, "cs")`); **Min / Max** density toggle (replaces the current Descriptions switch); result count.
- **Min / Max toggle:** a two-button segmented control (`Min` | `Max`, `aria-pressed`), styled like the view control.
  - **Min:** compact rows without avatar and without description (rank, name, handle, latest upload, category).
  - **Max:** rows with the avatar and the 2-line description.
  - Search always covers descriptions, in both modes. Default: Max. Remembered per device.
- Table: rank (3 digits), avatar (Max only), name (link to `https://www.youtube.com/channel/<ID>` or `/@handle`, new tab), handle, description (Max only, 2 lines), category tag. In "By category" view, group headers instead of the tag column.
- New: **latest upload** shown subtly under the name or in its own narrow column, as relative time ("3 d", "5 wk") with the full date in a `title`.
- New: on each row, a way to change the category: clicking the tag opens the chip row (see 5.3) inline.
- Remember filter, view and Min / Max per device (`localStorage`).

### 5.2 Refresh from YouTube
Button **Refresh**. Flow:
1. Ensure a Google access token (prompt sign-in if needed).
2. `subscriptions.list` `part=snippet`, `mine=true`, `maxResults=50`, follow `nextPageToken` to the end. Collect `snippet.resourceId.channelId`, `snippet.title`, `snippet.description`, `snippet.thumbnails`.
3. `channels.list` in batches of 50 IDs, `part=snippet,contentDetails,topicDetails`: `snippet.customUrl` (handle), `snippet.thumbnails.default.url` (88 px avatar), `contentDetails.relatedPlaylists.uploads`, `topicDetails.topicCategories` (Wikipedia URLs; keep the last path segment, decoded, as topic names).
4. For each channel: `playlistItems.list` `part=contentDetails`, `playlistId=<uploads>`, `maxResults=1` → `contentDetails.videoPublishedAt` as `latestUpload`. Run with limited concurrency (about 6 at a time). A channel with no uploads or a 404 gets `latestUpload: null`.
5. Compare with stored data **by channel ID**:
   - new ID → add with `category: null` (Uncategorised), `firstSeen` today; if it exists with `subscribed:false` → set back to subscribed and **keep its old category** ("Back" list);
   - stored subscribed ID missing from YouTube → `subscribed:false`, `removedAt` today;
   - name or handle changed → update, list as renamed;
   - always update description, avatar, topics, latestUpload;
   - drop excluded channels from the result (and fill in their IDs).
6. Save, then show a **refresh report** panel: Added (n, with suggestions), Back (n, with restored category), Removed (n, with their category), Renamed (old → new), totals before/after, API units used.
7. Show progress in the status line during the refresh ("Subscriptions 150/212 · Channels 3/5 · Uploads 87/212").

Quota: about `ceil(N/50)` + `ceil(N/50)` + `N` units per refresh (about 115 units for 106 channels) against 10,000 per day. Handle `quotaExceeded`, `401` (re-prompt sign-in) and network errors with a clear message and no partial save.

### 5.3 Uncategorised and assigning
- **Uncategorised** is a built-in pseudo-category: shown first in legend and scale bar with a count badge when not empty, hidden when empty. Cannot be renamed, deleted or reordered.
- Each Uncategorised row shows a **chip row** with all categories as colour swatches (with names on hover/focus, and visible names in a wider layout). One click assigns and the row moves to its category. The **suggested** chip (5.5) is marked.
- "Assign all suggestions" button for the Uncategorised list, with a confirmation that names how many channels it affects.
- The same chip row is available on any channel to re-categorise.

### 5.4 Category management
A view of the same sheet (same title block, rules, type), opened from the header.
- **List** of categories in display order: drag handle, swatch, name, channel count, keywords, actions.
- **Create:** name + colour (default: next hue in the palette family, see `STYLE.md` 2.3) + optional keywords. Names unique, case-insensitive, trimmed, not empty, not "Uncategorised".
- **Rename:** inline edit; Enter saves, Escape cancels. Assignments are unaffected (IDs do not change).
- **Change colour:** native `<input type="color">` (macOS shows the Colours panel via "Show Colors…"). Text on the fill is chosen automatically for contrast.
- **Keywords:** comma-separated, used only for suggestions.
- **Delete:** in-page confirmation stating how many channels move to Uncategorised. After deleting, an **Undo** bar for 15 seconds; the save waits until the undo period ends. Older mistakes can be recovered from the data repo history.
- **Reorder: drag and drop.** Pointer events (mouse, trackpad, touch), with a visible drop indicator, auto-scroll near the edges, and **keyboard reordering** (focus the handle, Space to pick up, arrow keys to move, Space to drop, Escape to cancel) with an `aria-live` announcement. Order is saved and used everywhere.
- Category IDs: generated once (`cat_` + short random string), never reused.

### 5.5 Suggestions
For an uncategorised channel, score each category by keyword hits in the channel's name, description and topic names (case-insensitive, diacritics ignored, whole-word match). Highest score wins if it is above zero; ties → no suggestion. Suggestions are only highlighted, never applied without a click. Migration seeds sensible keywords for the 13 existing categories (editable).

### 5.6 Themes
- Themes: **Electric** (default, current colours), **Cyberpunk**, **Steel**, exactly as defined in `STYLE.md` 2.1 and 2.2.
- Theme switcher in Settings (and optionally a compact control in the header): each option shows a sample (ground + ink) and its **measured contrast** (ink on ground, and dim on ground), flagged when below 4.5 / 3.
- Choice saved in `settings.theme` and cached in `localStorage` (applied before first paint by a tiny inline script in `<head>`).
- All colours come from the variables; no hard-coded theme colours anywhere else.

### 5.6a Global font
- One font for the whole app, configured in the block at the very top of `style.css` (see `STYLE.md` 3.1): a Google Fonts `@import` (served from fonts.googleapis.com / fonts.gstatic.com) and a `--font` variable. Changing the font means editing those two lines only.
- No other `font-family` declaration anywhere in the CSS or HTML; everything inherits `var(--font)`.
- Default: IBM Plex Mono 400/500/600 (as now).

### 5.7 Avatars
Shown in **Max** mode only (5.1). Use `snippet.thumbnails.default.url` from the API (88 px) shown at 32 px, `loading="lazy"`, `referrerpolicy="no-referrer"`, `alt=""`. Fallback on error: the first letter of the name in the style of `STYLE.md`. URLs refresh on every refresh.

### 5.8 Settings
Same sheet language. Sections:
- **Connections:** Google sign-in status (account shown after sign-in) with Sign in / Sign out; GitHub data repo (owner, repo, path, branch, prefilled from `config.js`), token field (password input), **Test connection** button.
- **Theme** (5.6).
- **Exclusions:** list with add/remove (by name or channel URL/ID).
- **Removed channels:** list with their former category and date, Purge (with confirmation).
- **Backup:** "Download JSON" (exports the current data file) as an extra local backup.

### 5.9 Saving and loading
- On start: show the cached copy from `localStorage` immediately (marked "cached" in the status line), then load `subscriptions.json` from GitHub (`GET /repos/{owner}/{repo}/contents/{path}`), keep its `sha`, re-render.
- On change: debounce 3 seconds, then `PUT` the file with the previous `sha` and a short commit message describing the change ("Assign 3 channels", "Rename category Tech & Mac", "Refresh: +2 −1 ~1"). UTF-8 safe Base64 (TextEncoder).
- Status line: Saved · Saving… · Unsaved changes · Error (with reason). Warn on `beforeunload` when unsaved.
- **Conflict** (sha mismatch, `409`/`422`): fetch the latest file and show a choice: load theirs (discard mine) or keep mine (overwrite). Never merge silently.
- No token or no repo configured: the app still opens read-only from the cache and points to Settings.

---

## 6. Migration of the current list

The current data is in `reference/current-app.html` between `/*DATA-START*/` and `/*DATA-END*/`:
- `RETRIEVED` (date of last read), `CATS` (13 × `[name, colour]`, index = position), `SUBS` (106 × `[name, handleUrlEncoded, categoryIndex, activityRank, description]`).

Steps:
1. `tools/migrate.py` (Python 3 standard library only) parses the block and writes the first `subscriptions.json` with:
   - 13 categories with new permanent IDs, the same names, colours and order, plus seed keywords;
   - 106 channels keyed temporarily as `legacy:<decoded handle in lower case>` with name, handle (`@` + decoded), description and category ID;
   - exclusions Chaffy and Smells Like Almonds; theme `electric`.
   David commits this file to the private data repo (or the script does it after asking).
2. On the **first refresh**, each YouTube channel is matched to a `legacy:` entry by handle (case-insensitive, URL-decoded, with and without `@`), then by exact name; matched entries are re-keyed to the channel ID and keep their category. Legacy entries left unmatched are reported ("not found on YouTube") and marked removed. YouTube channels left unmatched become new (Uncategorised).
3. The refresh report for this first run lists all matches, so David can check that every category survived.

Category order and colours (index → name, colour):
0 Science & Space `#cb4e4e` · 1 Philosophy & Psychology `#cb824e` · 2 History & Archaeology (English) `#cbb64e` · 3 History (Czech and Slovak) `#accb4e` · 4 Mysteries & Dark Stories `#77cb4e` · 5 AI & AI Tools `#4ecb58` · 6 Tech & Mac `#4ecb8c` · 7 News, Politics & Geopolitics `#4ecbc0` · 8 Interviews & Podcasts (CZ/SK) `#4ea1cb` · 9 Business, Investing & Real Estate `#4e6dcb` · 10 Aviation, Rail & Engineering `#624ecb` · 11 Travel & Prague `#974ecb` · 12 Music & Ambience `#cb4ecb`.

---

## 7. Setup David has to do (guide him step by step when you reach it)

**Google Cloud**
1. Create a project (e.g. "YTSUBS") at console.cloud.google.com.
2. Enable **YouTube Data API v3**.
3. OAuth consent screen: user type External (or Internal if petryca.com is a Google Workspace domain), app name YTSUBS, scope `youtube.readonly`, add david@petryca.com as a **test user**. Staying in Testing mode is fine for this sign-in flow (the 7-day expiry in Testing mode affects refresh tokens, which this app does not use).
4. Credentials → OAuth client ID → **Web application**; Authorised JavaScript origins: the Pages origin (`https://<username>.github.io` or the custom subdomain) and, for development, `http://localhost:8765`. No redirect URI needed for the token model. Put the client ID in `js/config.js`.

**GitHub**
1. Public repo `ytsubs` for the app; enable Pages (deploy from branch, root).
2. Private repo `ytsubs-data` with `subscriptions.json` from the migration.
3. Fine-grained token: only `ytsubs-data`, Contents read and write, with an expiry; paste it into the app's Settings.
4. Optional custom domain: CNAME record `yt` → `<username>.github.io`, set in Pages settings, enforce HTTPS.

**Mac**
- Open the Pages URL in Safari → **File > Add to Dock**. Open the Dock app once, enter the GitHub token in Settings, sign in with Google.
- Local development: `python3 -m http.server 8765` in the app folder, open `http://localhost:8765`.

---

## 8. Build phases (stop for review after each)

1. **Scaffold and design port.** Files from 3.2, theme variables block, all three themes, port of the main view rendering from a local sample of the migrated JSON. Must look like the reference in Electric.
2. **Migration script** and the first `subscriptions.json` (written outside the app repo).
3. **GitHub storage:** Settings connections, load with cache, debounced save, status line, conflict handling, Download JSON.
4. **YouTube refresh:** sign-in, the four-step fetch, diff, refresh report, Uncategorised, chip rows, avatars, latest upload, legacy matching.
5. **Category management:** create, rename, colour, keywords, delete with undo, drag-and-drop and keyboard reordering.
6. **Suggestions, theme switcher with contrast, exclusions and removed-channels lists.**
7. **Deploy:** GitHub Pages, Google origins, Dock app test, README with the setup steps.

---

## 9. Acceptance checklist

- [ ] Electric theme is visually the same as `reference/current-app.html` (layout, type, rules, colours); Cyberpunk and Steel change only the two theme colours and what is calculated from them.
- [ ] No hard-coded theme colour outside the variables block.
- [ ] Font changed by editing only the font block at the top of `style.css`; no other `font-family` anywhere.
- [ ] Min shows no avatars or descriptions; Max shows both; search finds descriptions in both modes; choice remembered.
- [ ] Only `youtube.readonly` is ever requested; no write calls to YouTube exist in the code.
- [ ] A refresh fetches all subscriptions (count equals YouTube's), applies exclusions, and reports added, back, removed and renamed correctly.
- [ ] Migration keeps all 106 channels' categories (checked in the first refresh report).
- [ ] New channels land in Uncategorised; one click assigns; suggestions only highlight.
- [ ] Categories: create, rename, recolour (native picker), keywords, delete (channels to Uncategorised, undo works), reorder by drag (mouse and touch) and by keyboard; order shows everywhere.
- [ ] Data saves to the private repo with readable commit messages; conflict is detected and offered as a choice; cached copy shows when offline.
- [ ] Token never appears in URLs, logs or the public repo; `reference/` and data are not in the public repo.
- [ ] Works in Safari (macOS) incl. as a Dock web app, and is usable on an iPhone width (360 px).
- [ ] Keyboard: everything reachable, visible dashed focus, drag reordering possible without a mouse.
- [ ] All external text is escaped; no `innerHTML` with unescaped data.
- [ ] `prefers-reduced-motion` respected.

---

## 10. After launch (for David, outside Claude Code)
- Update the claude.ai project "YouTube Subscriptions": the app at the Pages URL is the master; the HTML artifact is retired (keep or delete it).
- Optional later: ask Claude in chat to suggest categories for a difficult batch by pasting the Uncategorised list, then assign them in the app.
