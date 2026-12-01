import { capDiff, diffStat, isBinaryDiff } from "../diff.ts";
import { hashString } from "../hash.ts";
import type { DiffFile } from "../protocol.ts";
import type { RepoFile } from "../types.ts";

/**
 * Canned diffs for the Demo_Realm and the fixture organization (Requirement 33): the files of
 * PR #42 "Add pumpkin spice checkout" in hollowmere-web (one binary image and one generated
 * table over the size cap among them), and a "latest change" for every file of a demo
 * repository (hand-written for a few, a small generated one for the rest). Deterministic.
 */

/** The demo pull request with canned diffs. */
export const DEMO_DIFF_PR = 42;

export interface CannedDiff {
  text: string;
  truncated: boolean;
  binary: boolean;
  /** The commit a latest change comes from. */
  sha?: string;
}

const header = (path: string, kind: "new" | "modified", a = "3c1d2e4", b = "9f8e7d6") =>
  kind === "new"
    ? `diff --git a/${path} b/${path}\nnew file mode 100644\nindex 0000000..${b}\n--- /dev/null\n+++ b/${path}\n`
    : `diff --git a/${path} b/${path}\nindex ${a}..${b} 100644\n--- a/${path}\n+++ b/${path}\n`;

const CHECKOUT = `${header("src/routes/checkout.tsx", "modified", "a41c0de", "5b1ce42")}@@ -1,9 +1,11 @@
 import { useState } from "react";
 import { CandleButton } from "../components/CandleButton";
+import { spiceDiscount, isCursed } from "../lib/spice";
 import { useCart } from "../lib/cart";
 
 export function Checkout() {
   const cart = useCart();
   const [coupon, setCoupon] = useState("");
-  const total = cart.subtotal;
+  const discount = spiceDiscount(cart.items, coupon);
+  const total = Math.round((cart.subtotal - discount) * 100) / 100;
 
@@ -24,11 +26,19 @@ export function Checkout() {
   async function pay() {
-    const res = await fetch("/api/orders", { method: "POST", body: JSON.stringify({ items: cart.items }) });
+    if (isCursed(coupon)) {
+      setError("That coupon is cursed.");
+      return;
+    }
+    const res = await fetch("/api/orders", {
+      method: "POST",
+      body: JSON.stringify({ items: cart.items, coupon }),
+    });
     if (!res.ok) setError("The cauldron boiled over. Try again.");
   }
 
   return (
     <form className="checkout" onSubmit={pay}>
       <h1>Checkout</h1>
+      <input aria-label="Coupon" value={coupon} onChange={(e) => setCoupon(e.target.value)} />
       <p className="total">{total} coppers</p>
       <CandleButton label="Pay" />
     </form>
`;

const CHECKOUT_TEST = `${header("src/routes/checkout.test.tsx", "modified", "77ad010", "e0c3b19")}@@ -12,6 +12,24 @@ describe("checkout", () => {
     expect(screen.getByText("12 coppers")).toBeVisible();
   });
 
+  it("applies spice discount", () => {
+    renderCheckout({ items: [pumpkinLatte(4)] });
+    type(screen.getByLabelText("Coupon"), "SPICE10");
+    expect(screen.getByText("10.8 coppers")).toBeVisible();
+  });
+
+  it("rounds to the nearest copper", () => {
+    renderCheckout({ items: [pumpkinLatte(3.333)] });
+    expect(screen.getByText("3.33 coppers")).toBeVisible();
+  });
+
+  it("rejects cursed coupons", async () => {
+    renderCheckout({ items: [pumpkinLatte(4)] });
+    type(screen.getByLabelText("Coupon"), "HEX-13");
+    await pay();
+    expect(lastResponse().status).toBe(403);
+  });
+
   it("shows an error when the cauldron boils over", async () => {
     server.failNext("/api/orders");
     await pay();
`;

const SPICE = `${header("src/lib/spice.ts", "new", "", "2d4f6a8")}@@ -0,0 +1,21 @@
+import type { CartItem } from "./cart";
+
+/** Pumpkin spice season: 10% off lattes with SPICE10. */
+const SPICE_RATE = 0.1;
+
+const CURSED = [/^HEX-/i, /^BANE/i, /666/];
+
+export function isCursed(coupon: string): boolean {
+  return CURSED.some((re) => re.test(coupon.trim()));
+}
+
+export function spiceDiscount(items: CartItem[], coupon: string): number {
+  if (coupon.trim().toUpperCase() !== "SPICE10") return 0;
+  const lattes = items.filter((i) => i.kind === "latte");
+  const sum = lattes.reduce((s, i) => s + i.price * i.qty, 0);
+  return Math.round(sum * SPICE_RATE * 100) / 100;
+}
+
+export function spiceLabel(rate = SPICE_RATE): string {
+  return \`\${Math.round(rate * 100)}% pumpkin spice\`;
+}
`;

const HAUNTED_SPEC = `${header("tests/haunted-checkout.spec.ts", "modified", "1e2d3c4", "b5a6978")}@@ -4,7 +4,12 @@ test.describe("haunted checkout", () => {
   test("survives midnight", async ({ page }) => {
     await page.clock.setFixedTime(new Date("2026-10-31T23:59:58Z"));
     await page.goto("/checkout");
-    await page.getByRole("button", { name: "Pay" }).click();
+    await page.getByLabel("Coupon").fill("SPICE10");
+    await page.getByRole("button", { name: "Pay" }).click({ timeout: 5000 });
     await expect(page.getByText("Paid")).toBeVisible();
   });
+
+  test("keeps the spice after midnight", async ({ page }) => {
+    await expect(page.getByText("10% pumpkin spice")).toBeVisible();
+  });
 });
`;

const PUMPKIN_PNG = `diff --git a/public/pumpkin-spice.png b/public/pumpkin-spice.png
new file mode 100644
index 0000000..3f2a9c1
Binary files /dev/null and b/public/pumpkin-spice.png differ
`;

/** A generated price table, far over the 2,000-line cap. */
function spiceTable(): string {
  const rows: string[] = [];
  for (let k = 0; k < 2400; k++) rows.push(`+  { "sku": "PS-${String(k).padStart(4, "0")}", "name": "Pumpkin spice batch ${k}", "coppers": ${(hashString(`ps${k}`) % 900) / 100 + 1} },`);
  return `${header("src/data/spice-table.json", "new", "", "c0ffee1")}@@ -0,0 +1,2402 @@\n+[\n${rows.join("\n")}\n+  null\n`;
}

const PR_DIFFS: Record<string, { status: DiffFile["status"]; text: () => string }> = {
  "src/routes/checkout.tsx": { status: "modified", text: () => CHECKOUT },
  "src/routes/checkout.test.tsx": { status: "modified", text: () => CHECKOUT_TEST },
  "src/lib/spice.ts": { status: "added", text: () => SPICE },
  "tests/haunted-checkout.spec.ts": { status: "modified", text: () => HAUNTED_SPEC },
  "public/pumpkin-spice.png": { status: "added", text: () => PUMPKIN_PNG },
  "src/data/spice-table.json": { status: "added", text: spiceTable },
};

/** The demo repository whose PR #42 has canned diffs. */
export const DEMO_DIFF_REPO = "hollowmere-web";

/** PR #42's changed files, as GitHub would list them. */
export function cannedPullFiles(pr: number): DiffFile[] | null {
  if (pr !== DEMO_DIFF_PR) return null;
  return Object.entries(PR_DIFFS).map(([path, d]) => ({ path, status: d.status, ...(isBinaryDiff(d.text()) ? { additions: 0, deletions: 0 } : diffStat(d.text())) }));
}

function finish(text: string, sha?: string): CannedDiff {
  if (isBinaryDiff(text)) return { text: "", truncated: false, binary: true, ...(sha ? { sha } : {}) };
  return { ...capDiff(text), binary: false, ...(sha ? { sha } : {}) };
}

/** One file's diff in PR #42 against its merge base, or null when the PR doesn't change it. */
export function cannedPullDiff(pr: number, path: string): CannedDiff | null {
  const d = pr === DEMO_DIFF_PR && Object.hasOwn(PR_DIFFS, path) ? PR_DIFFS[path] : undefined;
  return d ? finish(d.text()) : null;
}

const LATEST: Record<string, { message: string; text: string }> = {
  "src/components/CandleButton.tsx": {
    message: "Candles flicker on hover",
    text: `${header("src/components/CandleButton.tsx", "modified", "4a4a4a1", "6c6c6c2")}@@ -8,10 +8,10 @@ export function CandleButton({ label, onClick }: Props) {
   const [hover, setHover] = useState(false);
   return (
     <button
-      className={hover ? "candle lit" : "candle"}
+      className={hover ? "candle flicker" : "candle"}
       onMouseEnter={() => setHover(true)}
       onMouseLeave={() => setHover(false)}
       onClick={onClick}
     >
-      <span className="flame" aria-hidden />
+      <span className={hover ? "flame dancing" : "flame"} aria-hidden />
       {label}
`,
  },
  "src/components/Cauldron.tsx": {
    message: "Cauldron bubbles respect reduced motion",
    text: `${header("src/components/Cauldron.tsx", "modified", "0b0b0b3", "1d1d1d4")}@@ -31,6 +31,7 @@ export function Cauldron({ level }: { level: number }) {
   const bubbles = useBubbles(level);
+  const calm = usePrefersReducedMotion();
   return (
-    <svg className="cauldron" viewBox="0 0 64 64">
+    <svg className={calm ? "cauldron calm" : "cauldron"} viewBox="0 0 64 64">
       <Pot />
-      {bubbles.map((b) => <Bubble key={b.id} {...b} />)}
+      {!calm && bubbles.map((b) => <Bubble key={b.id} {...b} />)}
     </svg>
`,
  },
  "src/lib/brew.ts": {
    message: "Brew timer counts in seconds",
    text: `${header("src/lib/brew.ts", "modified", "2e2e2e5", "3f3f3f6")}@@ -14,7 +14,7 @@ export interface Brew {
 
 export function steepTime(brew: Brew): number {
-  // Minutes, for the old hourglass.
-  return brew.strength * 2;
+  // Seconds: the new timer ticks every second.
+  return brew.strength * 60;
 }
 
 export function isOversteeped(brew: Brew, elapsed: number): boolean {
`,
  },
  "src/App.tsx": {
    message: "Route the checkout through the lantern layout",
    text: `${header("src/App.tsx", "modified", "5a5a5a7", "6b6b6b8")}@@ -18,6 +18,7 @@ export function App() {
       <Lantern />
       <Routes>
         <Route path="/" element={<Home />} />
+        <Route path="/checkout" element={<Checkout />} />
         <Route path="*" element={<NotFound />} />
       </Routes>
     </Layout>
`,
  },
  "docs/legacy-spells.md": {
    message: "Mark the old spells as deprecated",
    text: `${header("docs/legacy-spells.md", "modified", "7c7c7c9", "8d8d8da")}@@ -1,5 +1,7 @@
 # Legacy spells
 
+> Deprecated: use the Grimoire API instead. These stay for the archives.
+
 ## Summon lantern
 
-Call \`summonLantern()\` before midnight.
+Call \`summonLantern()\` before midnight (it no longer works after).
`,
  },
};

const fence = (path: string) => (/\.(md|txt)$/.test(path) ? "" : /\.(ya?ml|sh|tf)$/.test(path) ? "# " : /\.(json)$/.test(path) ? "" : "// ");

/** A small generated change for a file without a hand-written one. */
function generatedLatest(path: string): { message: string; text: string } {
  const h = hashString(path) >>> 0;
  const c = fence(path);
  const json = path.endsWith(".json");
  const old = json ? `  "description": "${path} before the night shift",` : `${c}Swept by the night shift.`;
  const neu = json ? `  "description": "${path}, tidied by the night shift",` : `${c}Swept and tidied by the night shift.`;
  const a = (h % 0xfffffff).toString(16).padStart(7, "0");
  const b = ((h >>> 3) % 0xfffffff).toString(16).padStart(7, "0");
  const before = json ? "{" : `${c}${path}`;
  const after = json ? '  "private": true' : `${c}Keep the torches lit.`;
  return { message: `Tidy ${path.split("/").pop()}`, text: `${header(path, "modified", a, b)}@@ -1,3 +1,3 @@\n ${before}\n-${old}\n+${neu}\n ${after}\n` };
}

/** A deterministic commit SHA for a canned latest change. */
function latestSha(repo: string, path: string): string {
  return ((hashString(`${repo}:${path}`) >>> 0).toString(16).padStart(8, "0") + (hashString(`${path}:${repo}`) >>> 0).toString(16).padStart(8, "0")).repeat(3).slice(0, 40);
}

/**
 * The latest default-branch change of a file in a demo repository, or null when the
 * repository has no such file.
 */
export function cannedLatestDiff(repo: string, files: readonly RepoFile[], path: string): (CannedDiff & { sha: string; message: string }) | null {
  if (!files.some((f) => f.path === path)) return null;
  const d = (repo === DEMO_DIFF_REPO && Object.hasOwn(LATEST, path) ? LATEST[path] : undefined) ?? generatedLatest(path);
  const sha = latestSha(repo, path);
  return { ...finish(d.text, sha), sha, message: d.message };
}
