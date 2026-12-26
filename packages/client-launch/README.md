# @chaincraftgames/client-launch

Client side of the ChainCraft client launch contract. Use it to read the launch URL ChainCraft opens your client with, and to load and save the client config.

The contract itself is [client-launch-contract.md](../../docs/client-launch-contract.md). For wire types (messages, REST), install `@chaincraftgames/protocol` separately; this package does not re-export it. To run your client locally without the platform, use `@chaincraftgames/dev-launcher`.

## Install

```sh
npm install @chaincraftgames/client-launch
```

The main entry is browser-safe and has no runtime dependencies.

## Read the launch URL

```ts
import { parseLaunch, stripFragment } from "@chaincraftgames/client-launch";

const result = parseLaunch(location.search, location.hash, {
  onSecret: (secret) => redactor.add(secret),
});

if (result.ok) {
  stripFragment();
  // result.launch: mode, server, session, player, token, ...
} else {
  // result.problem: code and a user-facing message
}
```

`parseLaunch` refuses unsupported contract versions. The token and grant come from the fragment; remove the fragment right away and never log them. `onSecret` lets you register them with your own log redaction.

## Load and save the config

The config is opaque to this package; you parse and version it.

```ts
import { getConfig, saveConfig } from "@chaincraftgames/client-launch";

const loaded = await getConfig(launch.config, { maxBytes: 256 * 1024 });
if (loaded.status === "loaded") applyConfig(loaded.body);

// playtest only
const saved = await saveConfig(launch.configSave, launch.grant, body, etag, {
  maxBytes: 256 * 1024,
});
if (!saved.ok) showError(saved.reason); // unauthorized | forbidden | conflict | too-large | failed
```

Neither function throws.

## License

Apache-2.0
