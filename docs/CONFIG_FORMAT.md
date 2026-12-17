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
| `appearance` | Presentation: `classColors` (value to hex color) with `classProperty` (the piece property whose value picks the color; without it no piece is colored), `modeProperty`, `edits`, `compactZones` (zones drawn as a count strip with a chevron to open them; a non-empty list also turns the compact board on; a hidden zone is drawn from its count only). |
| `grids` | Declared grids, by inventory: which piece properties are the column and the row, the size, which action inputs answer the column and row, and what to show on a cell. |

The `rules` part is plain text, a string of at most 20,000 characters; line breaks are kept. The menu shows a **Rules** item only when the config has it. Anything else (not a string, empty, too long) is left out.

A zone in a layout's `regions` (`{ "inventory", "owner", "label", ... }`) may carry `pile`: `"stack"` draws its face-down pieces as one tight pile (the top card with a few barely showing behind it) with the count beside it, `"fan"` spreads them side by side. Without `pile` the zone is drawn as it always was; the client never takes a zone for a draw pile from its name. `pile` only changes how the zone is drawn; what is in it is whatever the game's seat view says.

A zone may also carry `slimEmpty: true`: while it holds nothing it is drawn as one slim dashed bar with the zone's name instead of the card-sized area. The zone's region stays the whole drop target (a piece can be dropped anywhere in it, and its size does not change as a piece is lifted or targeted), so only the empty zone's own drawing gets smaller; once it holds a piece it is drawn as any zone is. Without `slimEmpty` an empty zone is the card-sized area described below.

A layout may name `choicesZone` (a string: the key of one of the player's own zones in the layout). On a desktop-width window that zone's cell holds the player's choices (answers to the server's question, Confirm and Cancel) under its cards. Without it the client uses the player's own zone that other seats see only as card backs, or the readable table's place whose role is "hand". With no such zone, or on a phone-width window, the choices stay in the bar at the bottom. It changes where the choices are drawn, nothing the game sends.

Every zone a layout places is always drawn, even with nothing in it: an empty one is a dashed, card-sized area carrying the zone's name, so it can be seen and dropped on. The automatic table also draws every zone the server sends, empty ones included; the only zone it keeps behind the menu's Details switch is one the server hides from the seat entirely (nothing is sent for it, not even a count) or one the config marks `show: false` (below).

A `tableActions` or `setupActions` entry may carry `confirmLabel`, the words on its confirm button ("Play it"); without it the button reads "Confirm <action>".

## What the config says about names and what to show

The client does not guess from a property's or a zone's name what it means. It shows what the server sends to the seat, and the config says everything else. Every entry below is presentation: **the config never overrides what the engine conceals.** A piece the seat cannot read is drawn and spoken as "Hidden card" whatever the config says, and its id and name never reach the page, the labels, Properties or the game report.

| Entry | Where | What it does | Without it |
| --- | --- | --- | --- |
| `pieceTitle` | layout, `{ "<piece type>": "<property>" }` | the property whose value names pieces of that type | see `nameProperty` |
| `nameProperty` | `display.pieceTypes.<type>` | the same, for the automatic table; a layout's table uses it too unless `pieceTitle` names the type | a piece is called by its id |
| `show: false` | a property under `display.pieceTypes.<type>.properties`, `display.state.player` or `display.state.game` | keeps the value behind the menu's Details switch | the value is shown |
| `show: false` | `display.inventories.<id>` | keeps the zone behind Details on the automatic table | the zone is a place on the table (empty or not) |
| `pile` | `display.inventories.<id>` (`"stack"` or `"fan"`) | how the automatic table draws the zone's face-down pieces | backs in a row |
| `out: true` | a property under `display.state.player` | while the property is true the player is out of the match | no player is out |

A value is shown when it can be written as plain text (text, a number, true or false, written as yes or no). Anything else, and empty text, has no plain-text form and is left out.

`public/examples/` holds three example configs for the test page. The layout part is the `chaincraft-play-layout/1` format; its field-by-field description is still to be written for this client (open item).
