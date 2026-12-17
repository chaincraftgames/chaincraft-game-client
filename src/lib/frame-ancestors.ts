// Which sites may frame this client. The launch contract (section 7) says the playtest shell loads the client in iframes and that the
// client must allow framing by ChainCraft origins, with the exact origin list still to be set. So the list is configuration, read when
// the server starts: CLIENT_FRAME_ANCESTORS, origins separated by spaces or commas ("https://play.example https://*.example").
//
// Nothing set, or nothing valid in it, frames nobody but the client's own origin ('self'): the safe default, which lets the test page's
// framed launch check work and blocks every other site from framing the client until the list is given. A token that is not an
// origin (a bare *, a path, another scheme) is dropped and reported, never passed on, so a typo cannot open the client to every site.
// The header never sets X-Frame-Options, which would override this.

const ORIGIN = /^https?:\/\/(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/i;

export interface FrameAncestors {
  /** The Content-Security-Policy header value. */
  header: string;
  /** The origins allowed besides the client's own. */
  origins: string[];
  /** Tokens that were not origins and were dropped. */
  rejected: string[];
}

/** Reads the origin list (the environment value) into a frame-ancestors header. */
export function frameAncestors(value: string | undefined): FrameAncestors {
  const tokens = (value ?? "").split(/[\s,]+/).filter(Boolean);
  const origins: string[] = [];
  const rejected: string[] = [];
  for (const t of tokens) {
    if (t === "'self'") continue;
    if (ORIGIN.test(t)) origins.push(t.toLowerCase());
    else rejected.push(t);
  }
  return { header: `frame-ancestors 'self'${origins.map((o) => ` ${o}`).join("")}`, origins: [...new Set(origins)], rejected };
}
