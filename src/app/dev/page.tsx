import { notFound } from "next/navigation";

import { DevConsole } from "./dev-console";

// Development only. In a production build this route does not exist (404).
export default function DevPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <DevConsole />;
}
