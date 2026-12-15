"use client";

// The one route. The launch URL (client launch contract v1) carries everything: which server, which match, which seat. The player's token is in
// the address fragment; it is read once, the fragment is removed from the address bar at once (captureLaunch), and the token is held in memory and, for a refresh of this window only,
// in its own sessionStorage until the match completes or the seat is gone (src/lib/launch.ts).

import { useEffect, useState } from "react";

import { Match } from "@/components/play/match";
import { Notice } from "@/components/play/notice";
import { captureLaunch, type LaunchResult } from "@/lib/launch";

export default function PlayPage() {
  const [result, setResult] = useState<LaunchResult>();
  // Read after mount: the first render matches the server's, which has no address to read.
  useEffect(() => setResult(captureLaunch()), []);
  if (!result) return null;
  if (!result.ok) return <Notice title="This game cannot open">{<p>{result.message}</p>}</Notice>;
  return <Match launch={result.launch} />;
}
