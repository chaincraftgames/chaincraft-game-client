import path from "node:path";
import type { NextConfig } from "next";

// @chaincraft/protocol is a file: link to game-server/packages/protocol, expected next to this repo (README). Bun links it, so its real
// path is outside this folder, and Turbopack and file tracing need the parent folder as their root to follow the link.
const workspaceRoot = path.resolve(import.meta.dirname, "..");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: { root: workspaceRoot },
  outputFileTracingRoot: workspaceRoot,
  // The client runs in iframes of other sites and is itself the page the player sees: it sends no referrer (it would carry the address),
  // sets no cookies and has no server routes except the dev-only /dev helpers (see src/app/dev).
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] }];
  },
};

export default nextConfig;
