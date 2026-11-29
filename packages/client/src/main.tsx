import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App.tsx";
import { game } from "./game/Game.ts";
import { DemoScript } from "./game/director.ts";
import { useUi } from "./store/ui.ts";

if (import.meta.env.DEV) {
  /** Advance the world by n frames without waiting for the browser (used by screenshot scripts). */
  const step = (n = 1, dt = 1 / 60) => {
    const r = game.renderer;
    for (let k = 0; k < n; k++) {
      game.tick(dt);
      r?.render(game.state, dt);
    }
    r?.app.renderer.render(r.app.stage);
  };
  const script = new DemoScript(game);
  Object.assign(window, { __game: game, __ui: useUi, __step: step, __demo: (k: number) => script.run(k) });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
