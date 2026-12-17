// Development only: a config URL that answers 204 (no config), to exercise that path. Answers 404 in a production build.
export function GET() {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  return new Response(null, { status: 204 });
}
