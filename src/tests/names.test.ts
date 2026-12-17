import { describe, expect, test } from "bun:test";

import { plainGameName } from "@/lib/names";

describe("plainGameName", () => {
  test("drops the revision tag and a date prefix", () => {
    expect(plainGameName("go-fish--3eee388")).toBe("Go fish");
    expect(plainGameName("20261210-0748-copilot-base-go-fish-rules--348ab89")).toBe("Copilot base go fish rules");
    expect(plainGameName("chess")).toBe("Chess");
  });
});
