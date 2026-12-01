import { button9, frame9, heart, icon, moonPhaseIcon, pip, portrait, scrollPieces, type IconName } from "../forge/ui.ts";
import type { Look } from "../forge/characters.ts";
import { crest, crestIcon, upscale } from "../forge/crest.ts";

let installed = false;
const iconCache = new Map<string, string>();
const portraitCache = new Map<string, string>();
const moonCache = new Map<number, string>();
let crestCache: string | null = null;

/** The RepoRealm crest with its ribbon (80 × 88), for the loading screen. */
export function crestUrl(): string {
  return (crestCache ??= crest().toDataURL());
}

/** Point the tab icon at the crest. Drawn at 32 × 32 and doubled, so it stays crisp on high-DPI screens. */
function installFavicon(): void {
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.type = "image/png";
  link.href = upscale(crestIcon(), 2).toDataURL();
}

/** The Almanac's moon for each week row (phase 0–7). */
export function moonUrl(phase: number): string {
  let u = moonCache.get(phase);
  if (!u) {
    u = moonPhaseIcon(phase).toDataURL();
    moonCache.set(phase, u);
  }
  return u;
}

/** Generate the UI kit once and expose it to CSS as custom properties. */
export function installUiArt(): void {
  if (installed) return;
  installed = true;
  installFavicon();
  const root = document.documentElement.style;
  const url = (d: string) => `url("${d}")`;
  root.setProperty("--frame-parchment", url(frame9("parchment").toDataURL()));
  root.setProperty("--frame-wood", url(frame9("wood").toDataURL()));
  root.setProperty("--frame-dark", url(frame9("dark").toDataURL()));
  root.setProperty("--frame-spirit", url(frame9("spirit").toDataURL()));
  for (const s of ["wood", "crimson", "spirit", "moss"] as const) {
    root.setProperty(`--btn-${s}`, url(button9(s, false).toDataURL()));
    root.setProperty(`--btn-${s}-down`, url(button9(s, true).toDataURL()));
  }
  const sc = scrollPieces();
  root.setProperty("--scroll-left", url(sc.left.toDataURL()));
  root.setProperty("--scroll-mid", url(sc.mid.toDataURL()));
  root.setProperty("--scroll-right", url(sc.right.toDataURL()));
  root.setProperty("--heart-full", url(heart("full").toDataURL()));
  root.setProperty("--heart-half", url(heart("half").toDataURL()));
  root.setProperty("--heart-empty", url(heart("empty").toDataURL()));
  root.setProperty("--pip-on", url(pip(true).toDataURL()));
  root.setProperty("--pip-off", url(pip(false).toDataURL()));
  const setScale = () => {
    const w = window.innerWidth;
    const px = w >= 1600 ? 3 : w >= 1000 ? 2.5 : 2;
    root.setProperty("--px", `${px}px`);
  };
  setScale();
  window.addEventListener("resize", setScale);
}

export function iconUrl(name: IconName): string {
  let u = iconCache.get(name);
  if (!u) {
    u = icon(name).toDataURL();
    iconCache.set(name, u);
  }
  return u;
}

export function portraitUrl(key: string, look: Look): string {
  let u = portraitCache.get(key);
  if (!u) {
    u = portrait(look).toDataURL();
    portraitCache.set(key, u);
  }
  return u;
}
