# CLAUDE.md: YTSUBS (YouTube Subscriptions app)

Standing rules for every Claude Code session in this project. The build task is in `BRIEF.md`; the visual rules are in `STYLE.md`. Read all three before writing code.

## What this project is
A personal web app that keeps David Petryca's YouTube subscriptions in categories (YouTube has no native grouping). It replaces a claude.ai HTML artifact. The current app is preserved in `reference/current-app.html`: it is the design reference and the source of the data to migrate.

## Hard rules
1. **Read-only access to YouTube.** Request the OAuth scope `https://www.googleapis.com/auth/youtube.readonly` and nothing else. Never call any YouTube API method that inserts, updates or deletes (no `subscriptions.insert`, `subscriptions.delete`, etc.). Never subscribe, unsubscribe or change anything on the YouTube account.
2. **No framework, no build step, no npm.** Plain HTML, CSS and JavaScript (ES modules loaded natively by the browser are fine). No bundler, no transpiler, no package.json. A small UMD library from cdnjs or jsDelivr only if it does real work and the user approves it first.
3. **Static hosting only.** The app is served by GitHub Pages. There is no server of our own. All logic runs in the browser.
4. **Data lives in a private GitHub repo**, not in the app repo. Never commit `subscriptions.json`, personal data, tokens or client secrets to the public app repo. The Google OAuth client ID may be committed (it is public by design for browser apps).
5. **Secrets.** The GitHub fine-grained token is entered by the user in the app's settings and kept in `localStorage` only. Never log it, print it, put it in a URL or commit it.
6. **Escape everything from outside.** Channel names, descriptions, handles and any API text are untrusted: render with `textContent` or escape `& < > " '` before building HTML strings.
7. **Follow `STYLE.md`.** New screens (category management, settings, refresh results, dialogs) use the same visual language as the main page. Do not introduce a second style.
8. **User-editable settings stay at the top of `style.css`**, in this order: the font block (one Google Fonts `@import` + `--font`), then the theme block (two colours per theme). No other `font-family` or theme colour anywhere, so the user can change both by hand.

## Data rules
- Channels are identified by **YouTube channel ID** (`UC...`), never by display name or handle (both change).
- Categories are identified by a **permanent category ID** (for example `cat_k3x9`), never by their position in the list.
- Exclusions (channels never listed): **Chaffy**, **Smells Like Almonds**. Stored in the data file so they can be edited.
- Unknown or new channels go to **Uncategorised**. The app may suggest a category; only the user assigns one.

## Working style
- The user is an experienced front-end developer and designer (HTML, CSS, some JS) on macOS with Safari as the main browser. Explain decisions briefly; do not over-explain basics.
- Propose a plan before large changes. Build in the phases listed in `BRIEF.md` and stop for review at the end of each phase.
- Before declaring a phase done, run it in a browser (Safari behaviour matters) and check the acceptance list in `BRIEF.md`.
- Writing style in UI copy and docs: concise, sentence case, metric units, **no em dashes**.
- Use Git with small, clearly described commits. Do not push without asking.
