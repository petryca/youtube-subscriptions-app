# STYLE.md: visual language of YTSUBS

Derived from the current app (`reference/current-app.html`). Every screen, including new ones (category management, settings, refresh results, dialogs), follows these rules. When in doubt, copy a pattern that already exists in the reference.

## 1. Concept
**An architect's blueprint sheet.** Precise, quiet, technical: a drawing office, not a dashboard. The page is one framed sheet made of ruled cells that share borders: a title block, a scale bar, a legend, a control strip and a schedule (the channel table). Colour comes from a single ink on a single ground, plus the category tints used as flat fills.

Avoid: rounded corners, shadows, gradients, cards floating on a background, icons from icon sets, emoji in the UI, decorative motion.

## 2. Colour

### 2.1 Theme model
Each theme is **two colours**: a dark `--ground` and a light `--ink`. Every other colour is calculated from them. This block sits at the top of `style.css`, directly after the font block (3.1):

```css
/* =========================================================
   THEMES: edit the two colours per theme. Everything else
   is calculated. Optional per-theme overrides: --dim.
   ========================================================= */
:root,[data-theme=electric]{--ground:#1b3864;--ink:#7aafff}
[data-theme=cyberpunk]{--ground:#1c641b;--ink:#3cd93b}
[data-theme=steel]{--ground:#282c33;--ink:#78849a}

/* calculated (normally no need to edit) */
:root{
  color-scheme:dark;
  --dim:color-mix(in oklch,var(--ink) 66%,var(--ground));
  --line:color-mix(in oklch,var(--ink) 82%,var(--ground));
  --hair:color-mix(in oklch,var(--ink) 35%,var(--ground));
  --hover:color-mix(in oklch,var(--ink) 8%,var(--ground));
  --focus-bg:color-mix(in oklch,var(--ink) 14%,var(--ground));
  --on-ink:color-mix(in oklch,var(--ground) 60%,black);
}
```

Mapping from the reference (which uses fixed rgba values of the Electric ink):

| Token | Use | Reference value (Electric) |
|---|---|---|
| `--ground` | page and sheet background (`--bg`, `--paper` in the reference) | `#1b3864` |
| `--ink` | main text, links, active fills, focus outline | `#7aafff` |
| `--dim` | labels, secondary text, counts, descriptions | `rgba(122,175,255,.66)` |
| `--line` | structural rules: sheet frame, cell borders between sections | `rgba(122,175,255,.82)` |
| `--hair` | hairlines inside sections: table rows, legend cells, segment dividers | `rgba(122,175,255,.35)` |
| `--hover` | row hover background | `rgba(122,175,255,.08)` |
| `--focus-bg` | row background when its link has keyboard focus | `rgba(122,175,255,.14)` |
| `--on-ink` | text on an `--ink` fill (selected legend item, active segment) | `#0b2347` |

Every hard-coded colour in the reference (`#0b2347`, `#0b1a33`, `#7aafff`, `rgba(122,175,255,…)`) must be replaced by these tokens so all themes behave the same.

### 2.2 Themes
| Theme | Ground | Ink | Ink-on-ground contrast |
|---|---|---|---|
| Electric (current) | `#1b3864` | `#7aafff` | 5.2 |
| Cyberpunk | `#1c641b` | `#3cd93b` | 3.9 |
| Steel | `#282c33` | `#78849a` | 3.7 |

Target: ink on ground at least 4.5, `--dim` on ground at least 3. Cyberpunk and Steel miss the target as given. Keep the user's values as the starting point; the theme switcher shows each theme's measured contrast so the user can tune the colours. A theme may set its own `--dim` to lift secondary text.

Theme choice is stored in the data file (`settings.theme`) and mirrored in `localStorage` so the page paints in the right theme before the data loads. Set it as `data-theme` on `<html>`.

### 2.3 Category colours
- Flat fills: legend swatch (22×14 px), scale-bar segment, category tag, group header swatch.
- The 13 current colours share one saturation and lightness (about HSL 55% / 55%) with hue in 25° steps from 0° (red `#cb4e4e`) to 300° (magenta `#cb4ecb`). Default colour for a new category: next unused hue on the same S/L, so new categories sit in the family.
- The user can pick any colour with the native picker (`<input type="color">`).
- Text on a category fill is chosen automatically for contrast: dark (`--on-ink`-like, very dark navy/near black) or light (`--ink`) depending on the fill's luminance, per theme. Never hard-code the text colour per category.
- One stored colour per category works in all themes. If a fill is too close to the ground of a theme (contrast below 1.5 against `--ground`), give its swatch a 1px `--line` outline instead of altering the colour.

## 3. Type

### 3.1 Global font block (top of `style.css`)
The font is set in one place, the first lines of `style.css`, above the theme block (`@import` must come before any other rule):

```css
/* =========================================================
   FONT: one family for the whole app, from Google Fonts.
   To change it: replace the @import URL and --font.
   Keep weights 400, 500 and 600.
   ========================================================= */
@import url("https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&display=swap");
:root{--font:"IBM Plex Mono",ui-monospace,Menlo,monospace}
```

- `body{font:15px/1.5 var(--font)}`; `button,input,select,textarea{font:inherit}`. No other `font-family` anywhere.
- The layout relies on `font-variant-numeric: tabular-nums` for figures, so a proportional font also works; widths of the rank column and controls should be in `em`/`ch`, not tuned to Plex Mono.
- To try another font, e.g. Space Mono or Inter: copy its embed URL from fonts.google.com (weights 400, 500, 600) into `@import`, and put its name first in `--font`.

### 3.2 Scale
- Default family: **IBM Plex Mono**, weights 400, 500, 600.
- Base: 15px / 1.5.

| Role | Size | Weight | Notes |
|---|---|---|---|
| App title (`YTSUBS`) | `clamp(26px,3.6vw,40px)` | 600 | line-height 1.05, letter-spacing -.01em |
| Title-block values (counts) | `clamp(22px,2.6vw,30px)` | 500 | tabular numbers |
| Title-block text value (date) | 16px | 500 | |
| Group header | 16px | 600 | |
| Inputs | 16px | 400 | 16px prevents zoom on iOS |
| Body, table | 15px (14px under 700px) | 400 / 500 for names | |
| Controls, legend, buttons | 14px (13px under 700px) | 400 | |
| Labels (`.lbl`), table headers | 13px | 500 | UPPERCASE, letter-spacing .04em, `--dim` |
| Secondary (handles, descriptions, counts) | 13–14px | 400 | `--dim` |

- Numbers: `font-variant-numeric: tabular-nums`. Ranks are zero-padded to 3 digits (`001`) and right-aligned.
- Descriptions clamp to 2 lines, max 75ch.
- Copy: sentence case, short. Uppercase only for `.lbl` labels and table headers. No em dashes.

## 4. Layout and structure
- **The sheet:** max width 1240px, centred, margin `clamp(12px,3vw,40px)` (0 below 1240px), 1px `--line` frame, background `--ground`.
- **Cells share borders.** Sections are separated by 1px `--line`; items inside a section by 1px `--hair`. Never double borders, never gaps between cells.
- **No radius anywhere** (only the logo glyph has rounded corners). No shadows.
- **Order of sections:** title block → scale bar → legend → control strip (sticky) → schedule (table) → footer.

### Components (from the reference)
- **Title block (`.tb`):** grid `2.4fr 1fr 1fr 1fr`; title cell with logo + `YTSUBS`; metric cells each with `.lbl` over a value. Under 760px the title cell spans the full row above three metric cells.
- **Logo:** the outlined play-button glyph (46×32 viewBox, 1.5 stroke, `currentColor`), 48–72px wide.
- **Scale bar (`.scale`):** 34px high, one flex segment per category with `flex: count`, count printed at left inside the segment. Clicking a segment filters; when filtered, other segments fade to .25 opacity.
- **Legend (`.legend`):** auto-fill grid, min 230px columns; each item a button: 22×14 swatch, name, count in `--dim`. Selected item: `--ink` fill with `--on-ink` text.
- **Control strip (`.ctl`):** sticky at top, 48px high cells divided by `--line`: search input, segmented control, switch, count. Under 900px the search takes its own full-width row.
- **Segmented control (`.seg`):** buttons divided by `--hair`; active button `--ink` fill, `--on-ink` text, `aria-pressed`.
- **Switch (`.sw`):** square 38×20 track with 1px `--line` border, square 14px knob, `--dim` off, `--ink` on, `role="switch"`. In the new app the Descriptions switch is replaced by the **Min / Max** segmented control (same pattern as `.seg`); keep the switch style for on/off settings.
- **Min / Max rows:** Min = one-line rows (name with handle, no avatar, no description), padding as the reference table. Max = avatar at left of the name cell, description under the name (2 lines). Row height changes only through content, not padding.
- **Table:** full width, collapsed borders; headers as labels; row hairlines; vertical hairlines between columns; the whole row is the link to the channel (stretched link); hover `--hover`; focus `--focus-bg`.
- **Category tag (`.tag`):** padding 2px 10px, 13px, weight 500, category fill, auto text colour, square.
- **Group header row:** 16px/600, swatch, name, count in `--dim`, `--line` underline.
- **Empty state:** centred `--dim` text, 40px vertical padding.
- **Footer:** two cells, `.lbl` over 13px text.

### New components (same language)
- **Buttons:** rectangular cells, 44px minimum target, 1px `--line` border when standalone, transparent fill; primary/active state `--ink` fill with `--on-ink` text. No rounded or pill buttons.
- **Avatars:** square 32px (28px under 700px) channel image to the left of the name, 1px `--hair` frame, no rounding. Fallback: the first letter on a `--hair` fill.
- **Badges (counts like "Uncategorised (4)"):** inline count in a 1px `--line` box or `--ink` fill; tabular numbers.
- **Category chips row (for assigning):** the 22×14 swatches as buttons (min 44×44 target), suggested chip marked with a 2px `--ink` outline, assigned chip filled state.
- **Drag handle:** a 6-dot grip drawn in CSS or inline SVG in `--dim`, cursor `grab`; the dragged row lifts by switching to `--focus-bg` and a 1px `--ink` outline, the drop gap shows as a 2px `--ink` rule.
- **Dialogs and confirmations:** built into the page (not `alert`/`confirm`), drawn as a sheet section or a framed panel over a `--ground` scrim at 80%, same borders and labels.
- **Status line** (save state, refresh progress): one row cell with `.lbl` and text, `--dim` normally, `--ink` for success, a warm accent from the category palette (the red hue) for errors.
- **Settings and category management** are sections of the same sheet (switched by a segmented control or the header), not separate-looking pages.

## 5. Interaction
- Focus: `outline: 2px dashed var(--ink); outline-offset: 2px` on `:focus-visible`.
- Motion: only small state changes (opacity .2s, knob .15s, drop indicator). All off under `prefers-reduced-motion`.
- Targets 44px minimum on touch; inputs 16px.
- Filters, view and Min / Max remembered per device in `localStorage`.

## 6. Breakpoints
1240 (sheet goes edge to edge), 1000 (handle column folds under the name), 900 (control strip wraps), 760 (title block wraps), 700 (smaller paddings and type).
