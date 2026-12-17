import { readLocalConfig } from "@/lib/dev-configs";

// Development only: one config from .dev/configs, as a config URL the launch can name. Answers 404 in a production build.
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  const { name } = await ctx.params;
  const text = await readLocalConfig(name);
  if (text === undefined) return new Response(null, { status: 404 });
  return new Response(text, { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
