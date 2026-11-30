import { homedir } from "node:os";

/**
 * What leaves this machine in a failure message: the assertion itself, never stack frames
 * or absolute paths (they reveal usernames and folder layouts). Paths inside the repository
 * become repository-relative; any other absolute path becomes "…".
 */
export function redactMessage(message: string, root: string, home = homedir()): string {
  // eslint-disable-next-line no-control-regex
  let s = message.replace(/\u001b\[[0-9;]*m/g, "");
  // Keep the text before the first stack frame.
  const frame = s.search(/\n\s+at\s/);
  if (frame >= 0) s = s.slice(0, frame);
  const rootSlash = root.endsWith("/") ? root : `${root}/`;
  s = s.split(`file://${rootSlash}`).join("").split(rootSlash).join("");
  if (home && home !== "/") s = s.split(home).join("~");
  // Only absolute paths: a path that starts a token (not the middle of `src/lib/brew.ts`).
  s = s.replace(/(^|[\s'"`=(,~])(?:file:\/\/)?(?:\/[^\s/:'"`()]+){2,}/g, "$1…");
  return s.trim().slice(0, 2000) || "Test failed";
}
