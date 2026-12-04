# YTSUBS project template

Starting kit for building the YouTube Subscriptions app with Claude Code.

## Contents
| File | Purpose |
|---|---|
| `CLAUDE.md` | Standing rules; Claude Code loads it automatically in every session |
| `BRIEF.md` | The full build task: decisions, architecture, data model, features, migration, setup, phases, acceptance checklist |
| `STYLE.md` | Visual language derived from the current app, theme variables, component rules |
| `reference/current-app.html` | The current claude.ai app as of 4 Dec 2026: design reference and the data to migrate (106 channels, 13 categories) |
| `.gitignore` | Keeps `reference/` and any data file out of the public repo |

## Start
1. Put this folder where you keep projects, e.g. `~/Projects/ytsubs`.
2. `cd ~/Projects/ytsubs && git init`
3. `claude`
4. Prompt: *Read CLAUDE.md, BRIEF.md and STYLE.md, then propose a plan for phase 1.*

Claude Code will guide you through the Google Cloud and GitHub setup when it reaches those phases (BRIEF.md section 7).
