# ChainCraft Client Launch Contract

**Status:** Draft v1 (not final). Items marked **TBD** are still open.

This document is for authors of game clients. It describes how ChainCraft starts your client for a game session, what your client receives, and what it must do.

## 1. What a client is

A client is an app that lets players play a ChainCraft game. It speaks the ChainCraft game-server protocol.

- **It does not handle** lobbies, invitations, matchmaking, accounts or results. The ChainCraft platform does all of that.
- **It is started** when a session starts, with everything it needs in the launch URL.
- **It owns** the player experience: layout, visuals, animations, sounds.
- **The game creator chooses one client per game** and configures it for that game. Players do not choose.
- **The client config is opaque.** ChainCraft stores it with the game version and gives it back to your client, but never reads or checks it. You define its format and handle its versions.
- **The server decides everything that affects the game:** legal moves, outcomes and hidden information. Config only affects presentation, so it can never change a result.

Native clients are out of scope for v1. This contract covers web clients only.

## 2. Modes

| Mode | Who | Config UI | Config save | How it opens |
|---|---|---|---|---|
| `playtest` | The game creator, testing an unpublished draft | Enabled | Allowed (with a grant) | In an iframe inside the ChainCraft playtest shell |
| `play` | Players of a published game | Disabled (read-only) | Not allowed | Top-level navigation in the same tab |

The `mode` param only tells your client whether to show the config UI. It is **not** a security boundary. Saves are authorized by the config grant (section 5), and only playtest launches include one.

There is no separate "config" mode. The creator configures the client while playtesting.

## 3. Launch URL

ChainCraft opens your registered launch URL with these parameters added.

```
https://client.example.com/play
  ?v=1
  &mode=playtest
  &server=https://gs.chaincraft.example
  &session=<sessionId>
  &player=<playerId>
  &gameVersion=<gameVersionId>
  &config=<configUrl>
  &definition=<definitionUrl>
  &configSave=<configSaveUrl>
  &assets=<assetUploadUrl>
  &return=<returnUrl>
  #token=<playerToken>&grant=<configGrant>
```

### Query parameters

| Param | Modes | Description |
|---|---|---|
| `v` | all | Contract version. Refuse to start if you don't support it. |
| `mode` | all | `play` or `playtest`. |
| `server` | all | Base URL of the game server (REST and WebSocket). |
| `session` | all | Game-server session id. |
| `player` | all | Id of the player this client instance plays as. |
| `gameVersion` | all | Id of the game version this session is pinned to. |
| `config` | all | URL to GET the client config (section 4). |
| `definition` | all | **TBD.** URL to GET the static game structure: inventories, gamepiece types, actions and effect ids. |
| `configSave` | playtest | URL to PUT the client config (section 5). |
| `assets` | playtest | **TBD.** URL to upload UX assets referenced by the config. |
| `return` | play, optional | Where to send the player when they leave the game, e.g. back to the lobby. Playtest launches never carry it (section 7). |

Treat every URL as opaque. Don't build platform URLs yourself; use the ones you are given.

### Fragment parameters (secrets)

| Param | Modes | Description |
|---|---|---|
| `token` | all | Player token for the game server. Lasts for the whole session. |
| `grant` | playtest | Config write grant (section 5). |

Secrets go in the fragment (`#...`) because browsers never send the fragment to servers or put it in `Referer` headers. Your client must:

1. Read the fragment when it starts.
2. Remove it right away with `history.replaceState`.
3. Never put `token` or `grant` in logs, analytics, error reports or URLs it creates.

The `@chaincraftgames/client-launch` package does the parsing for you: `parseLaunch` validates the parameters and the contract version, reads the fragment and reports the secrets through an `onSecret` callback so you can add them to your log redaction. `stripFragment` removes the fragment. You don't have to use it, but it is the reference implementation of this section.

## 4. Reading config

```
GET <config>
```

- `200`: the body is the JSON your client saved, unchanged. The response has an `ETag` header.
- `204`: this game version has no config for your client.

**Your client must work with no config.** A creator's first playtest always starts that way, so pick sensible defaults (e.g. an automatic layout).

`getConfig` from `@chaincraftgames/client-launch` implements this request. It returns the body and `ETag`, or says there is no config, and never throws. It leaves the body opaque, so parsing and versioning stay with you. You pass the maximum body size.

Config is pinned to the game version, so every session sees the config of the version it was created with. A new published version applies to new sessions only.

## 5. Saving config (playtest only)

```
PUT <configSave>
Authorization: Bearer <grant>
If-Match: <etag from the last GET or PUT>
Content-Type: application/json

<your config JSON>
```

| Response | Meaning |
|---|---|
| `200` | Saved. The response has a new `ETag`. |
| `401` | The grant is missing, invalid or expired. Tell the creator to restart the playtest. |
| `403` | The grant does not cover this game version or client. |
| `412` | Someone else saved first (e.g. another seat of the same playtest). GET again, merge or ask the creator, then retry. |
| `413` | The config is too large. **TBD:** size limit. |

About the grant:

- The platform issues it only to the current owner of the game, for that game's draft version and that client.
- It is short-lived. **TBD:** the exact lifetime and whether it can be renewed without restarting the playtest.
- Saving changes only the draft. Players see the change after the creator publishes.

`saveConfig` from `@chaincraftgames/client-launch` sends this request and maps the response codes above to `unauthorized`, `forbidden`, `conflict`, `too-large` or `failed`. It never throws and never puts the grant in its result.

### UX assets (TBD)

Images, sounds and other files used by your config are uploaded to `<assets>` with the grant. Each upload returns a URL that you store in your config. Use only URLs on ChainCraft's asset host in config that players will load. Gamepiece art (card fronts, backs and so on) belongs to the game definition, not the client config.

## 6. Talking to the game server

Connect with the `server`, `session`, `player` and `token` values:

- **WebSocket:** `<server>/sessions/<session>/ws?playerId=<player>&playerToken=<token>`
- **REST:** `<server>/sessions/<session>/...` with `Authorization: Bearer <token>`

Message formats are defined by the `@chaincraftgames/protocol` package. Import every wire type from it rather than writing your own.

- The server sends its `PROTOCOL_VERSION` (an integer) in `sync.protocolVersion`. Compare it with the `PROTOCOL_VERSION` your client was built against. A mismatch means your client may misread messages.
- `PROTOCOL_VERSION` changes only on breaking wire changes. New optional fields and new message types that clients may ignore don't change it, so ignore message types and fields you don't know.

- **Reconnecting:** open a new WebSocket. The server sends a `sync` message with the current state and any pending prompt.
- **End of game:** the server sends `complete` and records the outcome itself. Your client does not report results. It may show the outcome and a link to `return`.

## 7. Embedding requirements

### Playtest: iframe

The playtest shell loads your client in one or more iframes, one per seat when the creator plays several seats. The shell also shows the playtest tools (transcript, flags, debug view) beside your client. Your client must:

- Allow framing by ChainCraft origins, e.g. `Content-Security-Policy: frame-ancestors https://*.chaincraft.example`. **TBD:** the exact origin list.
- Not depend on third-party cookies or on storage that persists across launches. Browsers partition storage inside iframes, so everything your client needs comes from the launch params and the config.
- Run correctly as several instances side by side in the same page, each with its own `player` and `token`. Instances of your client in one shell page share your origin's storage (including `sessionStorage`), so key anything you store by `session` and `player`.

The shell sets these on each iframe:

- `sandbox="allow-scripts allow-same-origin allow-forms"`. There is no `allow-top-navigation` or `allow-popups`: your client can't navigate the shell or open windows.
- `allow="fullscreen; autoplay; clipboard-write"`. **TBD:** confirm the list.
- `referrerpolicy="no-referrer"`.

Playtest launches carry no `return`. Following it would load ChainCraft inside your iframe; the shell has its own control to end the playtest.

### Play: top-level

Players reach the game by a link or redirect in the same tab, not a pop-up, because pop-up blockers stop windows that a user didn't directly open. Use `return` to send players back.

## 8. Transcripts

In playtest, the game server records a transcript of every session for the creator. Your client doesn't need to do anything for this. The creator's notes ("this looks wrong here") are captured by the playtest shell, not by your client.

## 9. Registering a client

For now, registering means an entry in ChainCraft's client registry (`clients.ts` in chaincraft-web), added through a reviewed pull request. The platform only launches registered, enabled clients, and only frames their listed origins. To be listed, provide:

- Name, description and owner contact.
- Launch URL.
- Supported launch contract versions (`v`).
- Supported game-server protocol versions.
- The origins your client is served from.
- **Optional, later:** a license requirement. A client may require creators to hold a license (e.g. an NFT) before using it. ChainCraft will check the license; your client won't need to.

## 10. Developing without the platform

You don't need access to ChainCraft to build a client. `@chaincraftgames/dev-launcher` is a local stand-in for the platform. Start a game server, then run:

```sh
npx chaincraft-dev-launcher --client http://localhost:5173/play --game <gameId> --seats 2
```

It does the platform's side of this contract:

- creates a session and seats the players on the game server;
- builds a launch URL for each seat (with `buildLaunchUrl` from `@chaincraftgames/client-launch`) and opens your client from a local shell page, in one iframe per seat for `playtest` or as a link per seat for `play`;
- serves `config` and accepts saves on `configSave`, with ETags and a random grant (`--config <file>` supplies a config, `--write` saves what your client sends back to that file);
- logs what your client does: config fetched, save accepted or rejected, return used. It reports a contract violation, and exits with 1, if a token or grant shows up in a request's URL or `Referer`.

It is **not a conformance test.** It can't see inside your client, so check these by hand:

- the fragment is gone from the address bar once your client has started;
- no token or grant reaches your logs, analytics or any other origin;
- your client works with no config;
- several seats work side by side, each as its own player.

Options and details are in the package README.

## 11. Open items

- `definition`: the shape of the static game structure and how it is served.
- Effect ids on game-server state-change events, so clients can tie animations to specific effects.
- Config grant lifetime and renewal.
- Config size limit; asset upload API, limits and allowed types.
- The exact iframe `allow` list and ChainCraft origin list.
