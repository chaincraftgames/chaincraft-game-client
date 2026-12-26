# @chaincraftgames/dev-launcher

A local stand-in for the ChainCraft platform, for developing a game client without access to the platform. It does the platform's side of the client launch contract: it creates a session, seats the players, serves and accepts the client config, and opens a playtest shell with your client in one frame per seat, as the platform's playtest does.

The shell shows a live log of what your client does. It is a development tool, not a conformance test.

## Run

Start a game server, then:

```sh
npx chaincraft-dev-launcher --client http://localhost:5173/play --game <gameId>
```

| Option | Default | |
|---|---|---|
| `--client <url>` | required | Your client's launch URL |
| `--game <id>` | required | Game id on the game server |
| `--server <url>` | `http://127.0.0.1:3790` | Game server |
| `--seats <n>` | `2` | 1 to 16 |
| `--mode <mode>` | `playtest` | `playtest` or `play` |
| `--config <file>` | none | JSON served as your client's config; without it `GET` answers `204` |
| `--write` | off | Write configs your client saves back to `--config` |
| `--port <n>` | `3799` | Port of the launcher |
| `--no-open` | off | Don't open the shell in a browser |

## The shell

`http://127.0.0.1:3799/` shows:

- **playtest:** one iframe per seat, with the platform's frame attributes (`sandbox="allow-scripts allow-same-origin allow-forms"`, `allow="fullscreen; autoplay; clipboard-write"`, `referrerpolicy="no-referrer"`). Seat chips choose which frames are visible (Cmd/Shift-click to add, number keys while the shell has focus). Hidden frames stay loaded. As on the platform, a framed seat gets no `return`.
- **play:** a link per seat. Play mode is a top-level launch, not framed, and carries a `return` to `/return`.
- A live event log.

The shell holds the seat tokens, so it is served only to `127.0.0.1` or `localhost` on the launcher's port, never to other origins, and can't be framed.

## What it does

- `GET /config` answers `204`, or the `--config` file with an `ETag`.
- `PUT /config` checks `Authorization: Bearer <grant>` (random per run) and `If-Match`, and answers `200` with a new `ETag`, `401`, `412`, `413` or `400` (not JSON).
- `GET /return` (play mode) records that your client sent the player back.
- Every request is checked for a seat token or the grant in its URL or `Referer`. A hit is logged as a contract violation, and the command exits with 1.

Press Ctrl-C to end the session and see a summary of what happened and what your client never did.

## What it can't see

Check these by hand:

- The fragment (`#token=...`) is gone from the address bar once your client has started. Use a seat's "Open in tab": a frame has no address bar.
- No token or grant reaches logs, analytics or requests to other origins.
- Your client works with no config.
- Each seat plays as its own player.

## License

Apache-2.0
