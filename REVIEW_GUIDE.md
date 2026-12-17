# Review guide

This is a reference client for ChainCraft games. It is about 140 files, but most of them are presentation. The parts that matter for the launch contract, the protocol and what a player is allowed to see are few and listed here, in the order to read them.

## What the client does

One page, `/play`. A launch URL (contract v1) says which server, match and seat. The client:

1. reads the launch URL and the token in its fragment, and removes the fragment at once;
2. loads the config the URL names (optional);
3. opens a WebSocket as that seat and keeps it open;
4. draws the table from the seat's own projected state, and sends the player's answers to the server's prompts.

It applies no game rules. What can be played is whatever the server's prompt offers. With no config it draws an automatic table from what the server sends; a config can add a layout, names and labels (`docs/CONFIG_FORMAT.md`).

## Architecture in one paragraph

`launch.ts` and `config.ts` turn the URL into a `Launch` and an optional `ClientConfig`. `transport.ts` owns the socket for one seat: it parses frames (`frames.ts` checks them), keeps a `SeatState` (view, prompt, turn, messages, errors) and reconnects. `seat-table.tsx` takes that state and draws a table: the automatic one (`generic-table.ts` builds a model, `components/table/generic-table.tsx` draws it) or the layout one (`place.ts` places zones by the layout, `components/table/board.tsx` draws it). Prompts become the choices list in `moves.tsx` (`prompt.ts` reads the prompt). `log.ts` and `log-lines.ts` build the report a player can copy. Every color, font and size is in `src/theme.css`.

## Reading order

Have the launch contract open (`client-launch-contract.md`, draft v1; it is not in this repo). Then:

| Step | File | Why |
| --- | --- | --- |
| 1 | `src/lib/launch.ts`, `src/app/play/page.tsx` | Launch parsing, fragment stripping, token handling and refresh recovery. |
| 2 | `src/lib/config.ts`, `docs/CONFIG_FORMAT.md` | Config loading (status codes, byte limit), the format, and what a config may say. |
| 3 | `src/lib/play/transport.ts`, `src/lib/play/frames.ts` | The connection: sync, protocol version check, unknown and malformed frames, re-sync (close and reopen), reconnect and backoff, seat-gone codes. |
| 4 | `src/lib/play/seat.ts`, `src/components/table/use-seat.ts`, `src/components/play/match.tsx` | The seat for this window and the framed-page message (development only). |
| 5 | `src/components/play/seat-table.tsx` | Joins state, config, table and choices. |
| 6 | `src/lib/play/place.ts`, `src/lib/play/generic-table.ts`, `src/lib/play/piece-name.ts`, `src/lib/play/technical.ts` | What is shown and what it is called. Everything here is read from the seat's view or the config; nothing is guessed from names. |
| 7 | `src/lib/play/handles.ts` and the three places that name pieces (`place.ts` pieceTitle, `properties.ts` and `seat-table.tsx` selectedName, `moves.tsx` and `table-choices.ts` option labels) | Concealed pieces: see "Hidden information" below. |
| 8 | `src/lib/play/prompt.ts`, `src/components/table/moves.tsx` | The server's prompt turned into choices, and the answer sent back. |
| 9 | `src/lib/play/layout.ts` | The layout format and its validation. |
| 10 | `src/theme.css`, `THEME.md` | The only place for color, type and spacing. |

## Tests that show the rules

Run `bun test src` (about 150 tests, under a second).

| Test file | What it pins down |
| --- | --- |
| `launch.test.ts` | Fragment stripping, token kept only in the window's session storage, a reload resumes. |
| `config.test.ts` | 200, 204 and failures, no credentials on the request, the size limit counted in bytes while reading. |
| `reconnect.test.ts` | Backoff, seat-gone codes, unknown and malformed frames, protocol version mismatch. |
| `frames.test.ts` | Frame checks and how the report records them. |
| `hidden.test.ts` | A concealed piece's id or name never reaches the table, labels, Properties or the report, with and without a layout. |
| `technical.test.ts` | Names, values and zones come from the config; nothing is guessed from property or zone names. |
| `frame-ancestors.test.ts` | The framing policy and its origin list. |
| `table.test.ts`, `seat-table.test.ts` | Table models, selection, Properties, the seat message. |
| `redact.test.ts` | Credentials never appear in anything logged or reported. |

## What to skip

- `src/components/ui/`, `src/components/kit/`, `src/fonts/`: the UI kit and fonts, copied in as they are.
- `src/app/dev/`, `src/app/api/dev/`, `src/components/play/playtest-table.tsx`, `src/components/table/seat-host.tsx`, `src/lib/dev-*.ts`, `scripts/`, `public/examples/`: the test page and its helpers. They do not exist in a production build (the routes return 404).
- Drag, card-first play and grids (`table-dnd.tsx`, `table-drag.ts`, `table-intent.ts`, `touch-reorder.ts`, `grid*.ts`, `declared-grid.ts`, `piece-drop.ts`, `select-play.ts`, `use-*.ts`) and appearance, arrange, life markers: presentation features that only change what is drawn and what is offered from the server's own list. They can be reviewed later and separately.

## Where to look, by review focus

- **Contract compliance:** `launch.ts` (parameters, versions, fragment), `config.ts` (statuses, size), `next.config.ts` and `src/lib/frame-ancestors.ts` (framing), `match.tsx` (`return`), `transport.ts` (sync, `complete`, reconnect).
- **Hidden information:** `isConcealed` (place.ts:152) and `HIDDEN_CARD` in `place.ts`, `handles.ts` (opaque DOM handles), then every place that names or marks a piece: `pieceTitle`, `selectedName`, the option labels in `moves.tsx` and `table-choices.ts`, `data-piece` in `board.tsx` and `generic-table.tsx`, and `learnPieces` in `log.ts`. `hidden.test.ts` is the checklist. The config never overrides concealment.
- **Protocol use:** every wire type is imported from `@chaincraft/protocol`. `transport.ts` is the only file that touches the socket and the only one that calls the server over REST (its `request` helper; `query.ts` uses it for the read-only query, and the test page uses it to create and join matches). The one other network call is the config GET in `config.ts`.
- **Security and privacy:** `redact.ts` (secrets out of logs and reports), `launch.ts` (token), `next.config.ts` (Referrer-Policy and frame-ancestors).
- **No game knowledge in the client:** `technical.ts`, `piece-name.ts`, `generic-table.ts`. Search the code for property or zone names; there should be none.

## Questions for the protocol

What the client cannot get from the protocol today, and so cannot show without a config:

1. Which player-facing properties of a piece, a player and the game are meant to be shown. Today every plain value is shown unless the config says otherwise.
2. A piece's display name (a property to use, or a field on the piece type).
3. A zone's role: shown or internal, and whether its face-down pieces are a pile. The projection says who may see a zone, not what it is for.
4. Which player property means "out of the match".
5. Resync without closing the socket, or a snapshot request (P1), the connection constants (P2), `PromptAnswer` (P3) and `PlayerStatus` (P4), as in Eric's list.

## What the table-compaction pass changed (CARD 1654)

Eight small commits after `e46dec3`, one per item, each reviewable alone (`git log e46dec3..`). All of it is presentation; nothing reads or infers game rules, and the hidden-information paths are unchanged.

- **Dev toolbar** (`dev-console.tsx`, `playtest-table.tsx`): once a match runs, setup folds into one row (title, seat switcher, Follow the turn, New match, menu). Technical text sits under Advanced. Test page only; the `data-dev-*` hooks are kept.
- **`appearance.compactZones`** (`seat-table.tsx`): now sets compact when present. A hidden zone is drawn from its count only ("N hidden pieces"). Format text in `docs/CONFIG_FORMAT.md`.
- **Engine messages** (`latest-messages.tsx`): newest line clamped to one line, with "+N earlier" and an expand toggle. Nothing is dropped.
- **Bottom block** (`seat-table.tsx`, `table-parts.tsx`, `strip-slot.tsx`): turn chip plus Moves / Properties / Rules toggles in one row; not sticky on phones. The strip slot keeps a height floor so a selection does not make the row jump.
- **Flat Board regions** (`board.tsx`, `table-regions.tsx`, `table-parts.tsx` `RegionBlock` / `BoardSurface`): the default for every Board layout. Small inset labels; the drop outline, hit area and about 8px of room for the selection glow are kept.
- **Selection row** (`selection-strip.tsx`, `piece-actions.tsx`): confirm and Cancel sit left, next to the choices.
- **`slimEmpty` zone option** (`layout.ts`, `place.ts`, `board.tsx`): opt-in per zone; an empty zone shrinks to a bar that is still a full-width drop target. New key, so it needs Eric's blessing (`docs/CONFIG_FORMAT.md`).
- **Go Fish example and layout honesty** (`public/examples/go-fish-board.json`, `layout.ts` `checkLayout`, `config.ts`, `dev-layout.ts`): the example lacked `gameId`, so the layout was dropped silently while the test page said it was in use. It is fixed, and the test page now says when a layout was not used, and why. `parseLayout` accepts and rejects exactly what it did before; `checkLayout` only adds the reason.

Where to look live: `/dev`, start Go Fish (it uses the example layout) and any game that has no layout at all (the automatic table); a game with a layout of its own in `.dev/configs/` shows the same surface. Check a drag to play, a tap to select and target, the seat switch with Follow the turn, and that the opponent hand shows only a count. Do the same at 390 wide.

## Known limitations

- Re-sync is close and reopen (the server has no sync request).
- A duplicated browser tab with a stored token plays the same seat twice. Nothing is restricted yet.
- Launch and token handling (`launch.ts`, `launchUrlFor`) is moving to the launcher package on main, so it is left as it was in this PR: the stored token is not yet cleared when a match completes, and its comments still say the token stays in memory.
- `@chaincraft/protocol` is a `file:` link to `../game-server/packages/protocol`, so the repo does not build on its own until the package is published.
- The test page's default engine address and the `frame-ancestors` origin list (the contract's TBD) are placeholders.
- The `fromPlayer` check, the `promptId === undefined` branches and the handling of string REST error bodies stay until the protocol changes that make them unnecessary.

## Setting up from a clean clone (checked on 2026-12-17 at the commit this guide ships with)

What worked from a fresh clone with no `.dev` folder, and what it needs that is not in this repo:

- `bun install --frozen-lockfile` (no lockfile change), then `bun run test`, `bun run typecheck`, `bun run lint` and `bun run build` all pass. A production build answers 404 for `/dev` and `/api/dev/*`, 200 for `/play`, and sends `Referrer-Policy: no-referrer` and `frame-ancestors 'self'`.
- Needs a sibling `../game-server` checkout with its `@chaincraft/protocol` package built (the first step of its `npm run build`). Without it `bun install` cannot link the package.
- A game server to play against. The game-server repo's own build needs `../game-builder` (the `gamedef` and `compiler` packages) and `../chaincraft-runtime` checked out and built first (without them `tsc` fails with TS2307). Its `games/` folder is a symlink into `../game-builder/packages/gamedef/examples`, so the example games (Go Fish and others) come from game-builder, not from game-server. Any folder of `.yaml` game files works as `GAMES_DIR`.
- The test page's default engine address is `http://127.0.0.1:3790` and `bun run dev` is fixed to port 3700. For other ports, start the client with `./node_modules/.bin/next dev --port <n> --hostname 127.0.0.1`, start the engine with `CLIENT_ORIGINS=http://127.0.0.1:<n>` and `PORT=<engine port>` (give `PORT` to `scripts/dev-engine.sh stop` too, or it checks port 3790), and type the engine address under **Advanced** on the test page, then press **Load games**.
- Go Fish with its committed example layout, and a game with no layout (automatic table), both played from a clean clone this way.

## Acceptance review (CARD 1655)

- **Config checking** (`src/lib/config.ts`, `src/lib/play/clean.ts`, `src/tests/config-crash.test.tsx`): `display` and `grids` are checked value by value, a wrong value is left out with a note, and a grid is limited to 100 by 100. The shape tables `DISPLAY` and `GRIDS` in `config.ts` list the keys the client reads. When `GameDisplay` or `GridDecl` gains a key, add it there too, or a config's value for it is dropped.
- **Check live on `/play`:** the page has no test-page controls, the token is gone from the address after load, a reload keeps the seat, and a framed seat (`/dev` > Advanced > **Show framed**) plays the same.
- **Game title and player names** are ids on `/play` (the launch link does not pass names). The title is the game id with its revision tag dropped.
- **A finished game after a reload** shows no result: the sync frame carries no outcome.
- **Tapping a hand card** in a game whose prompt is a list of numbers only selects the card (its values show under Properties); the numbers stay in the choice row.
- **Long values** in an automatic table card can wrap out of the card, so a name can look empty there; Properties shows it whole.
- **Text-faced dice** are not drawn (a die whose face is a string has no face shown, and a face-down one reads as a hidden card).
- **Art:** there is no image support (card art, card backs, portraits, board backgrounds, tile art, frames). Color and shape come from `src/theme.css` and the config's `appearance.classColors`.
