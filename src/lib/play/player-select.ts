// Player-select prompts on the table. Pure planner.
//
// What may be chosen is the server's current prompt alone: this seat holds a prompt whose input type is `player-select`
// and the prompt's own option list names the player. Nothing comes from a title, a label word, a card or a number. A
// click on a player is a local selection; the one action button the page shows under that player sends the answer
// through the page's own answer path, exactly the option the prompt listed.

import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";

/** The players this seat's open player-select prompt offers (only players the seat view holds), in the prompt's order. */
export function playerChoices(prompt: IssuedPrompt | undefined, seat: string | undefined, view: ProjectedState | undefined): string[] {
  if (!prompt || !seat || !view || prompt.awaiting !== seat) return [];
  if (prompt.input?.type?.kind !== "player-select" || !Array.isArray(prompt.options)) return [];
  const known = new Set(Object.keys(view.players ?? {}));
  return prompt.options.filter((o): o is string => typeof o === "string" && known.has(o));
}
