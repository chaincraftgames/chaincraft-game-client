# AGENTS.md

This package implements the ChainCraft client launch contract (`docs/client-launch-contract.md` at the repo root).

- Never change it to suit the reference client. Contract changes start in the contract doc.
- Browser-safe: no `node:` imports anywhere in `src/`.
- No runtime dependencies. Never depend on or re-export `@chaincraftgames/protocol`.
- The local platform stand-in lives in `../dev-launcher`, not here.

## Setup

```sh
bun install   # at the repo root: installs the workspace and builds this package
git config core.hooksPath .githooks   # once per clone: the pre-commit hook runs the browser-safe check
```
