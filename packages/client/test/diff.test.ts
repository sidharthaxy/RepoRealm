import { cannedLatestDiff, cannedPullDiff, DEMO_DIFF_PR, REPOS } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { parseUnifiedDiff, safeGitHubUrl } from "../src/ui/diffParse.ts";

/** The Diff_View panel's hunk parser (Requirement 33.3): files, header lines, and numbered hunk lines. */

const TWO_HUNKS = `diff --git a/src/a.ts b/src/a.ts
index 1111111..2222222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,4 @@ export function a() {
 one
-two
+TWO
+three
 four
@@ -10 +11,0 @@
-gone
\\ No newline at end of file
`;

describe("parseUnifiedDiff", () => {
  it("reads headers, hunk ranges, and old and new line numbers", () => {
    const [f, ...rest] = parseUnifiedDiff(TWO_HUNKS);
    expect(rest).toEqual([]);
    expect(f!.oldPath).toBe("src/a.ts");
    expect(f!.newPath).toBe("src/a.ts");
    expect(f!.meta).toEqual(["diff --git a/src/a.ts b/src/a.ts", "index 1111111..2222222 100644", "--- a/src/a.ts", "+++ b/src/a.ts"]);
    const [h1, h2] = f!.hunks;
    expect(h1).toMatchObject({ oldStart: 1, oldLines: 3, newStart: 1, newLines: 4, section: "export function a() {" });
    expect(h1!.lines).toEqual([
      { kind: "ctx", text: "one", old: 1, new: 1 },
      { kind: "del", text: "two", old: 2 },
      { kind: "add", text: "TWO", new: 2 },
      { kind: "add", text: "three", new: 3 },
      { kind: "ctx", text: "four", old: 3, new: 4 },
    ]);
    // A range without a count means one line.
    expect(h2).toMatchObject({ oldStart: 10, oldLines: 1, newStart: 11, newLines: 0, section: "" });
    expect(h2!.lines).toEqual([
      { kind: "del", text: "gone", old: 10 },
      { kind: "note", text: "No newline at end of file" },
    ]);
  });

  it("handles new files, several files, blank context lines, and a truncated tail", () => {
    const text = `diff --git a/new.ts b/new.ts
new file mode 100644
--- /dev/null
+++ b/new.ts
@@ -0,0 +1,2 @@
+a
+b
diff --git a/x.md b/x.md
--- a/x.md
+++ b/x.md
@@ -5,3 +5,3 @@

-old
+new
`;
    const files = parseUnifiedDiff(text);
    expect(files.map((f) => [f.oldPath, f.newPath])).toEqual([
      // `--- /dev/null`: a new file has no old path.
      [null, "new.ts"],
      ["x.md", "x.md"],
    ]);
    expect(files[0]!.hunks[0]!.lines.map((l) => l.new)).toEqual([1, 2]);
    expect(files[1]!.hunks[0]!.lines[0]).toEqual({ kind: "ctx", text: "", old: 5, new: 5 });
    // A diff cut off mid-hunk parses what it has.
    const cut = parseUnifiedDiff(TWO_HUNKS.split("\n").slice(0, 7).join("\n"));
    expect(cut[0]!.hunks[0]!.lines.map((l) => l.kind)).toEqual(["ctx", "del"]);
    expect(parseUnifiedDiff("")).toEqual([]);
  });

  it("parses the demo's canned diffs with consistent hunk sizes", () => {
    const web = REPOS["hollowmere-web"]!;
    const texts: [string, string][] = [
      ...["src/routes/checkout.tsx", "src/routes/checkout.test.tsx", "src/lib/spice.ts", "tests/haunted-checkout.spec.ts"].map((p): [string, string] => [p, cannedPullDiff(DEMO_DIFF_PR, p)!.text]),
      ...web.map((f): [string, string] => [f.path, cannedLatestDiff("hollowmere-web", web, f.path)!.text]),
    ];
    for (const [path, text] of texts) {
      const [f] = parseUnifiedDiff(text);
      expect(f!.newPath).toBe(path);
      for (const h of f!.hunks) {
        expect(h.lines.filter((l) => l.kind !== "add" && l.kind !== "note").length).toBe(h.oldLines);
        expect(h.lines.filter((l) => l.kind !== "del" && l.kind !== "note").length).toBe(h.newLines);
      }
    }
  });

  it("links to GitHub only over https", () => {
    expect(safeGitHubUrl("https://github.com/o/r/pull/1/files")).toBe("https://github.com/o/r/pull/1/files");
    expect(safeGitHubUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeGitHubUrl("http://github.com/o/r")).toBeUndefined();
    expect(safeGitHubUrl("")).toBeUndefined();
  });
});
