import { playerCountOf } from "@/lib/dev-games";

// Development only: how many players a game supports, read from its spec file in .dev/games. Answers 404 in a production build.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  const game = new URL(req.url).searchParams.get("game") ?? "";
  const players = await playerCountOf(game);
  return Response.json(players ? { players } : {});
}
