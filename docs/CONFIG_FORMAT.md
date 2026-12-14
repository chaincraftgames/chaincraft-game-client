# Client config format (version 1)

The client reads one JSON document from the launch URL's `config` parameter. The loader knows URLs only, never file paths.

- `GET <config>` with no cookies or credentials. **200** with this JSON loads it. **204**, a missing `config` parameter, a failed request, a non-JSON body, a body over 2 MB or a wrong format all mean "no config": the client draws an automatic table from what the server sends.
- Whatever part of the document is invalid is left out, the rest is used, and the client says nothing to the player.

```json
{
  "format": "chaincraft-client-config",
  "version": 1,
  "layout": { },
  "display": { },
  "appearance": { },
  "grids": { },
  "rules": "Plain text on how the game is played."
}
```

All five parts are optional.

| Part | What it is |
| --- | --- |
| `layout` | Regions and zones of the table, which zones to draw as backs or counts, piece titles and subtitles, standard card faces, optional table gestures (`tableActions`, `setupActions`), status labels, value panels. A layout gives the table a card drag (drag a card onto a target, or a piece onto another). |
| `display` | The game's own words: its name, labels and descriptions for inventories and actions, and how each inventory is shown. |
| `appearance` | Presentation: `classColors` (value to hex color) with `classProperty` (the piece property whose value picks the color; without it no piece is colored), `modeProperty`, `edits`, `compactZones`. |
| `grids` | Declared grids, by inventory: which piece properties are the column and the row, the size, which action inputs answer the column and row, and what to show on a cell. |

The `rules` part is plain text, a string of at most 20,000 characters; line breaks are kept. The menu shows a **Rules** item only when the config has it. Anything else (not a string, empty, too long) is left out.

A zone in a layout's `regions` (`{ "inventory", "owner", "label", ... }`) may carry `pile`: `"stack"` draws its face-down pieces as one tight pile (the top card with a few barely showing behind it) with the count beside it, `"fan"` spreads them side by side. Without `pile`, a zone that reads as a draw pile (an inventory named deck, draw pile or stock) is a stack and any other face-down zone is as it was. The automatic table (no layout) draws a closed draw pile as a stack too. `pile` only changes how the zone is drawn; what is in it is whatever the game's seat view says.

A layout may name `choicesZone` (a string: the key of one of the player's own zones in the layout). On a desktop-width window that zone's cell holds the player's choices (answers to the server's question, Confirm and Cancel) under its cards. Without it the client uses the player's own zone that other seats see only as card backs, or the readable table's place whose role is "hand". With no such zone, or on a phone-width window, the choices stay in the bar at the bottom. It changes where the choices are drawn, nothing the game sends.

Every zone a layout places is always drawn, even with nothing in it: an empty one is a dashed, card-sized area carrying the zone's name, so it can be seen and dropped on. Only the automatic table leaves out a zone that holds nothing for a player.

A `tableActions` or `setupActions` entry may carry `confirmLabel`, the words on its confirm button ("Play it"); without it the button reads "Confirm <action>".

In `display`, a property of a piece type, of `state.player` or of `state.game` may carry `show`: `true` shows the value on the automatic table, `false` keeps it behind the menu's Details switch. Without it the client decides from the value and its name (`src/lib/play/technical.ts`); a value whose purpose is unclear stays behind Details.

`public/examples/` holds three example configs for the test page. The layout part is the `chaincraft-play-layout/1` format; its field-by-field description is still to be written for this client (open item).
