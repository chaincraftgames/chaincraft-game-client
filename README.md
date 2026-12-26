# chaincraft-client

Reference client for ChainCraft.

The web client that plays one seat of one match. A launcher (ChainCraft's own site, or the dev console below) opens it with a launch URL; the client connects to the game server named in that URL and shows the table, whose turn it is, what to do next, and the moves the server offers.

It has no lobby, no game list, no create or join screen. If it is opened without a valid launch URL it says so and stops.

**Reviewing this repo? Start with [REVIEW_GUIDE.md](REVIEW_GUIDE.md)**: what to read, in what order, what to skip, and where to look for each review focus.

Launch contract: **version 1** (`client-launch-contract.md`, draft v1). Any other `v` is refused with a message.

## Run it

Needs [bun](https://bun.sh) and Node 20+, and the game-server repo checked out **next to this one** (`../game-server`, with `packages/protocol` built: `cd ../game-server && npm install && npm run build`). For now the client takes its wire types from there: `@chaincraftgames/protocol` is a `file:../game-server/packages/protocol` dependency, the same way chaincraft-web takes its engine packages. `bun install` links it (`scripts/link-protocol.ts`, which turns bun's per-file symlinks into one directory link that Next.js can read), and `next.config.ts` sets the parent folder as the Turbopack root so it can follow the link. After the protocol changes, rebuild it in game-server; no reinstall is needed. Restart `bun run dev` when you change `next.config.ts`.

```bash
bun install
bun run dev          # http://127.0.0.1:3700
```

The client alone only opens from a launch URL. To try it on your machine you also need a game server and the dev console:

1. Start a local game server from the game-server checkout beside this repo. Install and build it once (`cd ../game-server && npm install && npm run build`), then, from this folder:

   ```bash
   ENGINE_DIR="$(cd ../game-server && pwd)" GAMES_DIR="$(cd ../game-server/games && pwd)" scripts/dev-engine.sh start
   ```

   `GAMES_DIR` is any folder of game spec files (`.yaml`); the game-server's own `games/` folder includes Go Fish. Use absolute paths, because the script starts the server from `ENGINE_DIR`. The server listens on `127.0.0.1:3790` and allows this client on port 3700. `scripts/dev-engine.sh status` and `stop` check and stop it, and only ever signal the process it started. (`PORT` changes the port; `CLIENT_ORIGINS` changes the allowed client origins.)
2. Run `bun run dev` and open `http://127.0.0.1:3700/dev`.
3. Pick a game, press **Start a match**. The test page is one page with one table: it joins every seat and shows one seat's table at a time, as that player sees it, in the page's own single scroll. **Follow the turn** (on by default) moves the view to the seat whose turn it is, but waits while the seat you are in is in the middle of a move (a card picked, a target to choose) and never acts for you; the seat tabs swap the view whenever you like (a manual swap switches Follow off and drops the unfinished selection on the screen you leave, sending nothing). Every seat stays connected in the background, so a swap opens no new connection. Each seat keeps its own report, selection and hand order; the Details switch is shared. A refresh of the page keeps the match and every seat (per tab, in session storage; **Start a match** clears it, and a match the server no longer has offers **Forget this match**). The page always launches in playtest mode (the client still accepts `mode=play` from any launch URL). Under **Advanced**, **Check the launch link** opens the seat in view by its real launch link in a new tab (that tab holds only that seat's credential), or frames it on the page, to check what `/play` does for a platform that embeds it.

The test page offers only the player counts the chosen game supports, read from the `playerCount` block of the game's spec file in `.dev/games/` (or the folder in `DEV_GAMES_DIR`); with no such file it offers 2 to 4, and a fixed count has nothing to choose. The test page and `/api/dev/*` exist only in development: a production build answers 404 for them.

### Which layout a game gets

One layout per game, chosen in this order: a saved layout in `.dev/configs/` named for the game (`<game id>.json`, or the id without its revision tag), else the game's example layout in `public/examples/` (listed in `public/examples/index.json`), else the automatic layout. The page says which one is in use ("Layout: ..."). Under **Advanced**: **Ignore saved layout** (use the automatic layout) and the game server address.

### Local configs (private)

A layout you do not want in the repository goes in `.dev/configs/<name>.json` (the folder is git-ignored). The test page picks it for the game it is named for and serves it to the client from `/api/dev/local-config/<name>.json`. Only bare `.json` file names are read, from that one folder. Nothing in `.dev/` is bundled or committed.

### Choices and Properties

On a desktop-width window a player's own choices (answers to the server's question, and the Confirm and Cancel of a move in progress) appear inside that player's own hand cell, under the cards, with the question as a short line above them. The hand cell is the player's own zone that others see only as card backs; a layout can name a different zone with `choicesZone` (`docs/CONFIG_FORMAT.md`). A game with no such zone keeps the bar at the bottom of the page, and so does a phone-width window (480 px or narrower), where the bar stays pinned. **Moves** remains the full list of what the server offers. **Properties**, a collapsed panel beside Moves (stacked on a phone), shows the selected piece's name and values; **Details** adds the values the config keeps back; with nothing selected it says so. It is never needed to move.

### Details

The automatic table shows what the server sends to this seat: every zone (empty ones too), every piece, every plain player and game value, counts, whose turn and the available actions. It does not guess from a property's or a zone's name what it means, so a piece is called by its id unless the config names its name property. A config can keep one value or one zone behind the game menu's **Details** switch with `show: false`, name a piece type's name property (`nameProperty`), mark how a zone is piled (`pile`) and say which player property means out of the match (`out`); see `docs/CONFIG_FORMAT.md`. Nothing is deleted: Details shows it again. A zone the server hides from the seat entirely stays behind Details too, since nothing is sent for it.

## Checks

```bash
bun run typecheck
bun run lint
bun run test         # reads nothing outside this repo
bun run build
```

## How it works

| Part | Where |
| --- | --- |
| Launch URL parsing, fragment stripping, token handling | `src/lib/launch.ts` |
| Config loading (`config` URL: 200 loads, 204 or anything else means none) | `src/lib/config.ts`, format in `docs/CONFIG_FORMAT.md` |
| Server connection, reconnect with backoff, "seat no longer valid" (every wire type is imported from `@chaincraftgames/protocol`; none is copied here) | `src/lib/play/transport.ts` |
| Credential removal for anything logged or reported | `src/lib/play/redact.ts` |
| The page (launch handling only) | `src/app/play/page.tsx`, `src/components/play/match.tsx` |
| One seat's table (shared by `/play` and the test page) | `src/components/play/seat-table.tsx`, `seat-chrome.tsx` |
| The tables (automatic table, layout table, grids, prompts, Moves) | `src/components/table/` |
| Every color, font, border and spacing value | `src/theme.css` (see `THEME.md`) |
| Test page (dev console, seat connections, Follow rule, saved match) | `src/app/dev/`, `src/components/play/playtest-table.tsx`, `src/components/table/seat-host.tsx`, `src/lib/dev-match.ts`, `src/lib/play/follow.ts`, `src/lib/dev-layout.ts`, `public/examples/`, `scripts/dev-engine.sh` |

Rules the client keeps:

- The token comes in the URL fragment, is removed from the address bar at once, and is never logged or put in a URL or report. A refresh of the same window resumes from that window's own session storage (best effort; nothing is kept across launches).
- The game server address comes only from the launch `server` parameter.
- Who may put the client in an iframe is the `CLIENT_FRAME_ANCESTORS` environment value: origins separated by spaces or commas (for example `https://*.chaincraft.example`), sent as `Content-Security-Policy: frame-ancestors 'self' <origins>`. The contract's exact origin list is still to be set, so nothing set frames only the client's own origin, and a value that is not an origin is dropped with a warning. The client sets no `X-Frame-Options`.
- The config is read at most `MAX_CONFIG_BYTES` (2 MB, counted in bytes as the body arrives; the contract's own limit is still to be set).
- With no config (no `config` parameter, a 204, or a bad file) the client still works: it draws an automatic table from what the server sends.
- `mode=playtest` shows a "Playtest" tag, offers no config screen and never saves. `src/components/play/playtest-seam.tsx` is the one marked place a playtest config screen would go.
- The client shows what the server sends to its seat and nothing more. It applies no game rules of its own.

## Not included

Lobby, game list, create or join screens, saved states, replays, scenarios, authoring tools, Arrange, Draw layout and config saving.

## License

Apache License 2.0. See `LICENSE`.

The bundled font, Geist Mono (`src/fonts/GeistMono-latin.woff2`), is Copyright 2024 The Geist Project Authors and is under the SIL Open Font License 1.1. The license text is in `src/fonts/OFL.txt`.
