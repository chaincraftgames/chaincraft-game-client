import { listLocalConfigs } from "@/lib/dev-configs";

// Development only: the names of the configs in .dev/configs. Answers 404 in a production build.
export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  return Response.json({ configs: await listLocalConfigs() });
}
