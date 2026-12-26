# AGENTS.md

## `packages/client-launch` and `packages/dev-launcher`

- `@chaincraftgames/client-launch` implements the ChainCraft client launch contract (`docs/client-launch-contract.md` in the platform repo). The app is one consumer of it. Never change the package to suit this app: a change the app needs is a contract change and starts in the contract doc.
- Launch parsing, building and fragment stripping come from the package. Don't reimplement them in `src/`. What stays in the app is its own choice: refresh recovery (`captureLaunch`, the token storage helpers) and the redaction list (`onSecret: addSecret`).
- `client-launch` is browser-safe: no `node:` or dependency imports in its `src/`. The pre-commit hook checks this; enable it once per clone with `git config core.hooksPath .githooks`.
- `bun install` builds `client-launch` (postinstall). After changing the package, rebuild it with `bun run --filter @chaincraftgames/client-launch build` before running the app.
- See each package's own AGENTS.md for more.
