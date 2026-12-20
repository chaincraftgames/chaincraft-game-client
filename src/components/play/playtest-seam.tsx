"use client";

import type { Launch } from "@/lib/launch";

/**
 * PLAYTEST SEAM (client launch contract, mode=playtest).
 *
 * In `mode=playtest` the launch may carry `configSave` (where a config may be written) and a `grant` (the right to write it). THIS VERSION
 * NEVER SAVES AND HAS NO CONFIG SCREEN: no Arrange, no Draw layout, no save button, no request to `configSave`. The grant is read and kept
 * in memory only so that it is redacted from every report; nothing uses it.
 *
 * A future playtest config screen mounts here, and only here: it receives the launch (the `configSave` URL and `grant`) and the config the
 * table is using, and is the only code allowed to write. Everything else in the client stays read-only in both modes.
 */
export function PlaytestSeam({ launch }: { launch: Launch }) {
  if (launch.mode !== "playtest") return null;
  return (
    <span data-playtest-seam className="border-2 border-cc-ink bg-cc-tint px-2 py-0.5 text-[length:var(--cc-fs-tag)] font-bold" title="Playtest: nothing you do here is saved">
      Playtest
    </span>
  );
}
