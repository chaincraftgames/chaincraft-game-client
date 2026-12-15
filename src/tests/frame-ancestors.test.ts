import { describe, expect, test } from "bun:test";

import { frameAncestors } from "@/lib/frame-ancestors";

describe("frame-ancestors", () => {
  test("nothing set frames only the client's own origin", () => {
    expect(frameAncestors(undefined).header).toBe("frame-ancestors 'self'");
    expect(frameAncestors("").header).toBe("frame-ancestors 'self'");
    expect(frameAncestors("   ").header).toBe("frame-ancestors 'self'");
  });
  test("the list adds origins, separated by spaces or commas", () => {
    const r = frameAncestors("https://play.chaincraft.example, https://*.chaincraft.example http://localhost:3000");
    expect(r.header).toBe("frame-ancestors 'self' https://play.chaincraft.example https://*.chaincraft.example http://localhost:3000");
    expect(r.rejected).toEqual([]);
  });
  test("anything that is not an origin is dropped and reported, so a typo never opens the client to every site", () => {
    const r = frameAncestors("* https://ok.example/path ftp://x.example data: 'none' https://good.example https://*");
    expect(r.header).toBe("frame-ancestors 'self' https://good.example");
    expect(r.rejected).toEqual(["*", "https://ok.example/path", "ftp://x.example", "data:", "'none'", "https://*"]);
  });
  test("duplicates are said once", () => {
    expect(frameAncestors("https://a.example https://A.example").origins).toEqual(["https://a.example"]);
  });
});
