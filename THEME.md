# Theme

All of the client's look comes from **one file: `src/theme.css`**. No other file in `src/` names a color, a font or a size for the look (a color a game's own config supplies, such as a class color, is game data and is the exception).

The file has two parts.

- **Part 1, tokens.** Plain `:root` and `.dark` custom properties, all prefixed `--cc-`. Same names and values as chaincraft-web's community pages (`community.css`), so the part can be shared as it stands.
- **Part 2, Tailwind mapping.** An `@theme inline` block that turns the tokens into utilities (`bg-cc-surface`, `text-cc-ink`, `border-cc-line`, `shadow-cc-sm`, `font-cc`). This part is the client's own and is not shared.

## Tokens

| Token | Controls |
| --- | --- |
| `--cc-bg` | Page background and inset fields |
| `--cc-surface` | Panels, cards, buttons, menus |
| `--cc-ink` | All text and every outline |
| `--cc-muted` | Secondary text |
| `--cc-line` | Inner dividers, quiet borders, empty slots, the neutral class color |
| `--cc-hover` | Hover fill |
| `--cc-tint` | "Look here" fill: pending, text selection, damage markers |
| `--cc-primary`, `--cc-primary-hover`, `--cc-on-primary` | Primary button fill, its hover, and the text on it |
| `--cc-focus` | Keyboard focus ring |
| `--cc-shadow`, `--cc-shadow-strong` | The hard offset shadow colors |
| `--cc-grid` | The faint page grid lines |
| `--cc-orange` | Attention: whose turn, offered pieces, errors (borders and fills) |
| `--cc-purple` | Targets and "can be placed here" markers |
| `--cc-green` | Good news (healing) and the default selected-card color |
| `--cc-lilac` | Extra accent (selected-card choice) |
| `--cc-on-bright`, `--cc-on-purple` | Text on orange/green/lilac fills, and on purple |
| `--cc-warn-text` | Orange dark enough to read as small text on white (client only) |
| `--cc-select` | The selected card's border and glow (client only) |
| `--cc-card-paper`, `--cc-card-ink`, `--cc-card-red`, `--cc-card-back`, `--cc-card-back-lines` | The physical cards: face paper, ink, red suits, the face-down back and its pattern. A card keeps these in light and dark (client only) |
| `--cc-border` | Thickness of every outline |
| `--cc-radius` | Corner radius (0: square corners everywhere) |
| `--cc-shadow-xs` / `-sm` / `-md` / `-lift` / `-up` | Shadow sizes: small controls, buttons, panels, card hover, the bar pinned to the bottom edge |
| `--cc-font` | The one font family (Geist Mono) |
| `--cc-fs-body`, `-small`, `-tag`, `-h2`, `-h1` | Type sizes |
| `--cc-control-h`, `--cc-control-h-sm` | Touch target height for buttons and inputs |
| `--cc-gap`, `--cc-pad`, `--cc-max` | Space between table parts, panel padding, widest page column |

The `.dark` block carries the dark values. The client does not switch itself to dark; a host that adds the class `dark` to `<html>` gets it.

## Fonts

Geist Mono is bundled in `src/fonts/` and loaded through `next/font` with the variable `--font-geist-mono-face`, the same name chaincraft-web uses, so a build needs no network. Odudo and Poppins are not used.

## Matching chaincraft-web

The values were read from chaincraft-web's community pages (git 5f1f873, branch `community-pages`): light grey page with a faint 44px grid, 2px ink outlines, square corners, hard offset shadows, Geist Mono at 14px, bold labels, brand fills that are the same in light and dark, 44px touch targets.

## Could chaincraft-web share this file?

**Yes, Part 1 can be shared as it is.** chaincraft-web already has these tokens in `src/components/community/community.css` (lines 38 to 70) under the same `--cc-` names. What it has today besides that (read only, not changed):

- `src/app/globals.css`: the app's generic tokens (`--background`, `--primary` ...), a fixed brand palette, `@theme inline` mapping.
- `src/components/community/community.css`: the `--cc-*` tokens above, plus community-only classes.
- `src/components/arcade/arcade.css` (842 lines): the app shell's own variables, all scoped under `.arcade`.
- `src/lib/fonts.ts`: Odudo, Geist, Geist Mono, with the `*-face` variable names.
- No `tailwind.config`, no shared design package, and no `src/components/ui` folder.

To share: move community.css's `:root`/`.dark` block into the shared file (as Part 1 here), have each app keep its own `@theme inline` mapping, and keep these rules:

1. Only the `--cc-` prefix; never override unprefixed names (`--primary`, `--ink`, `--paper` are in use in the web app with other values).
2. Plain `:root` and `.dark` only. No `@theme`, `@import` or `@font-face` in the shared file.
3. Each app loads Geist Mono itself under `--font-geist-mono-face`.
4. Each app toggles `.dark` on `<html>` the same way.
5. The page-grid rule and the focus ring rule stay in each app (they name shell classes).
6. One owner, copied one way. An `@import` across repo folders is fragile (Turbopack root limits); copy the file or publish it as a small package.

Part 1 holds six client-only tokens (`--cc-warn-text`, `--cc-select`, the five `--cc-card-*`) that chaincraft-web does not have yet; they are additions to the namespace and collide with nothing.
