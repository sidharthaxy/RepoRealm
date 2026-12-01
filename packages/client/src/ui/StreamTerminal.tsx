import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef } from "react";
import { streamBus } from "../game/stream.ts";

/** The palette of the dark and spirit UI frames, for ANSI colours (design/tokens.css). */
const THEME = {
  background: "#0b0a10",
  foreground: "#fff6d8",
  cursor: "#0b0a10",
  cursorAccent: "#0b0a10",
  selectionBackground: "#b88aff66",
  black: "#1a1220",
  red: "#d86a4a",
  green: "#9ccb52",
  yellow: "#ffd870",
  blue: "#6aa8ff",
  magenta: "#b88aff",
  cyan: "#9ad8ff",
  white: "#e8dcc0",
  brightBlack: "#6e6680",
  brightRed: "#ff8a6a",
  brightGreen: "#bfe87a",
  brightYellow: "#ffe8a0",
  brightBlue: "#9cc4ff",
  brightMagenta: "#d4b4ff",
  brightCyan: "#c4ecff",
  brightWhite: "#fff6d8",
};

/**
 * A read-only xterm.js view of the watched stream: input disabled, no cursor, and keys go back
 * to the world (the terminal never keeps focus). Lazy-loaded by `StreamWindow`.
 */
export default function StreamTerminal() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const term = new Terminal({
      disableStdin: true,
      convertEol: true,
      cursorBlink: false,
      cursorStyle: "bar",
      cursorInactiveStyle: "none",
      scrollback: 4000,
      cols: 96,
      rows: 18,
      fontSize: 12,
      // A terminal needs a monospace font; the pixel fonts frame it instead.
      fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
      theme: THEME,
      allowProposedApi: false,
    });
    term.open(host.current);
    const blur = () => term.blur();
    term.textarea?.addEventListener("focus", blur);
    term.write(streamBus.text);
    const off = streamBus.subscribe((e) => {
      if (e.kind === "reset") {
        term.reset();
        term.write(e.text);
      } else term.write(e.text);
    });
    return () => {
      off();
      term.textarea?.removeEventListener("focus", blur);
      term.dispose();
    };
  }, []);
  return <div ref={host} className="p-1" />;
}
