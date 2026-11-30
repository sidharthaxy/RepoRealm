import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { demoAreaIds, type ClientAction } from "@reporealm/shared";
import "./index.css";
import { App } from "./App.tsx";
import { audio } from "./audio/index.ts";
import { game } from "./game/Game.ts";
import { useUi } from "./store/ui.ts";

// Audio waits for the first pointer or key press before it makes a sound.
audio.install();

if (import.meta.env.DEV) {
  /**
   * Advance the world by n frames without waiting for the browser (used by screenshot scripts).
   * In offline mode this also steps the local simulation; online, the Server keeps its own time.
   */
  const step = (n = 1, dt = 1 / 60) => {
    const r = game.renderer;
    for (let k = 0; k < n; k++) {
      game.tick(dt);
      r?.render(game.state, dt);
    }
    r?.app.renderer.render(r.app.stage);
  };
  const act = (a: ClientAction) => game.act(a);
  Object.assign(window, { __game: game, __ui: useUi, __step: step, __act: act, __demo: (k: number) => act({ type: "demo", step: k }), __areas: demoAreaIds });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
