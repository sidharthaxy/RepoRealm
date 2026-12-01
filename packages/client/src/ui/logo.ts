import { LOGO_H, LOGO_W, logo } from "../forge/logo.ts";

let url: string | null = null;

/**
 * The RepoRealm logo, drawn by the Sprite Forge on first use (160 × 172). Show it at a
 * multiple of its native size, with the `pixel` class, so it stays crisp.
 */
export function logoUrl(): string {
  return (url ??= logo().toDataURL());
}

export { LOGO_H, LOGO_W };
