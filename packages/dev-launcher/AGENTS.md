# AGENTS.md

A local stand-in for the ChainCraft platform's side of the client launch contract (`docs/client-launch-contract.md` in the platform repo).

- Build launch URLs only with `buildLaunchUrl` from `@chaincraft/client-launch`. Never duplicate contract code here.
- Never change it to suit the reference client.
- Never log or print a token or grant except inside the printed launch URLs. Leak events name the secret by label only.
- `@chaincraft/protocol` is a `devDependency` for types only (`import type`).

## Setup

Both `@chaincraft/*` dependencies are `link:` dependencies, and `@chaincraft/client-launch` resolves to its built `dist/`:

```sh
(cd <platform-repo>/game-server/packages/protocol && bun link)
(cd ../client-launch && bun install && bun run build && bun link)
bun install
```

Rebuild `../client-launch` after changing it.
