# YTSUBS

A personal web app that keeps YouTube subscriptions in categories (YouTube has no native grouping).

- **App:** https://petryca.github.io/youtube-subscriptions-app/
- **Data:** `subscriptions.json` in the private repo `petryca/ytsubs-data`. Every save is a commit, so the repo history is the undo history and the backup.
- **YouTube access:** read-only (`youtube.readonly`). The app never subscribes, unsubscribes or changes anything on YouTube.

Plain HTML, CSS and JavaScript (ES modules). No framework, no build step, no npm. Hosted on GitHub Pages; all logic runs in the browser.

## Using it

| Action | Where |
|---|---|
| Read subscriptions from YouTube | **Refresh** (signs in with Google when needed; about 1 hour per sign-in) |
| Assign a category | Click a chip under an Uncategorised row, or click any category tag to open its chips |
| Accept suggestions | **Assign all suggestions** above the list (suggestions come from category keywords) |
| Create, rename, recolour, reorder, delete categories | **Categories** |
| Theme, exclusions, removed channels, backup | **Settings** |

Changes save to GitHub about 3 seconds after the last edit. The status line shows Saved, Saving, Unsaved changes or the error. If the file changed elsewhere in the meantime, the app asks: load theirs or keep mine.

### Customising the look
The first lines of `style.css`:
- **Font:** one Google Fonts `@import` and `--font`. Replace both to change the font for the whole app.
- **Themes:** two colours per theme (`--ground`, `--ink`). Everything else is calculated. Settings shows the measured contrast of each theme.

## Setup

### 1. Google Cloud (done once)
1. Project `YTSUBS` at https://console.cloud.google.com.
2. APIs & Services: enable **YouTube Data API v3**.
3. OAuth consent screen: user type **Internal** (petryca.com Workspace), scope `.../auth/youtube.readonly`.
4. Credentials: OAuth client ID, **Web application**. Authorised JavaScript origins: `https://petryca.github.io` and `http://localhost:8765`. No redirect URI.
5. The client ID is in `js/config.js` (public by design; there is no client secret).

### 2. GitHub
1. This repo (public), with Pages: Settings > Pages > Deploy from a branch > `master`, folder `/ (root)`.
2. Private repo `ytsubs-data` containing `subscriptions.json`.
3. Fine-grained token at https://github.com/settings/personal-access-tokens: only `ytsubs-data`, permission **Contents: Read and write**, with an expiry. Paste it into the app under Settings. When it expires, create a new one and paste it again.

The token is kept in the browser's `localStorage` only and sent only to `api.github.com`.

The Google access token (read-only, about 1 hour) is also kept in `localStorage` until it expires, so reloading or reopening the Dock app within the hour needs no new sign-in. Settings > Sign out ends it at once.

### 3. Mac: Dock app
1. Open the app URL in Safari, then **File > Add to Dock**.
2. Open the Dock app once and paste the GitHub token in Settings (a Dock app has its own storage, separate from Safari).
3. Click Refresh to sign in with Google.

## Development

```sh
python3 -m http.server 8765
```

Open http://localhost:8765.

- `ytsubs-data/` (gitignored) is the local clone of the data repo. Without a token, the app shows it read-only.
- http://localhost:8765/?sandbox loads that local file and allows every change in memory without saving anything. Use it to try things out.
- `tools/migrate.py` built the first `subscriptions.json` from the old claude.ai app (`reference/`, gitignored). It is a one-off and refuses to overwrite without `--force`.

### Files

| File | Purpose |
|---|---|
| `index.html` | The sheet: title block, views, dialogs |
| `style.css` | Font and theme blocks at the top, then all components |
| `js/app.js` | Start-up, state, main list, chip rows, refresh flow, report |
| `js/store.js` | GitHub load and save, cache, conflicts, sandbox |
| `js/youtube.js` | Google sign-in and YouTube API reads |
| `js/refresh.js` | Merging a YouTube fetch into the data (added, back, removed, renamed) |
| `js/categories.js` | Category management |
| `js/dnd.js` | Pointer and keyboard reordering |
| `js/suggest.js` | Category suggestions from keywords |
| `js/settings.js` | Theme switcher, exclusions, removed channels |
| `js/ui.js` | Escaping, dates, colour and contrast, dialogs, status line |
| `js/config.js` | Google client ID and the default data repo |
| `icons/`, `manifest.webmanifest` | Favicon and Dock / Home Screen icons (Electric colours), drawn by `tools/make_icons.py` |

Project rules for Claude Code are in `CLAUDE.md`, the build brief in `BRIEF.md`, the visual language in `STYLE.md`.
