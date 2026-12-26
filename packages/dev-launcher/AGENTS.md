# AGENTS.md

A local stand-in for the ChainCraft platform's side of the client launch contract (`docs/client-launch-contract.md` at the repo root).

- Build launch URLs only with `buildLaunchUrl` from `@chaincraftgames/client-launch`. Never duplicate contract code here.
- Never change it to suit the reference client.
- Never log or print a token or grant except inside the printed launch URLs. Leak events name the secret by label only.
- `@chaincraftgames/protocol` is a `devDependency` for types only (`import type`).

## Setup

Run `bun install` at the repo root. It installs this workspace, links `@chaincraftgames/client-launch` (`workspace:*`) and builds it, since this package resolves it from its `dist/`. `@chaincraftgames/protocol` is a `file:` dependency on `game-server/packages/protocol`, checked out next to this repo.

Rebuild `../client-launch` after changing it: `bun run --filter @chaincraftgames/client-launch build`.
