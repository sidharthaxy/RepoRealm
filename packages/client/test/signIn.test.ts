import { afterEach, describe, expect, it, vi } from "vitest";
import { signInOptions, signInUrl } from "../src/net/account.ts";

/** Task 4.17: the title screen offers Google only when the Server does (Requirement 56.3). */
describe("sign-in options", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("go to the Server's GitHub or Google sign-in", () => {
    expect(signInUrl()).toMatch(/\/auth\/github\/login$/);
    expect(signInUrl("google")).toMatch(/\/auth\/google\/login$/);
  });

  it("follow what the Server says, and fall back to GitHub only", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ github: true, google: true }), { status: 200 }));
    expect(await signInOptions()).toEqual({ github: true, google: true });
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    expect(await signInOptions()).toEqual({ github: true, google: false });
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    expect(await signInOptions()).toEqual({ github: true, google: false });
  });
});
