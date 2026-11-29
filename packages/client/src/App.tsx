import { lazy, Suspense, useEffect } from "react";
import { useUi } from "./store/ui.ts";
import { installUiArt } from "./ui/art.ts";
import { Title } from "./ui/Title.tsx";

installUiArt();

// The world (PixiJS, renderer, panels) loads only when you enter, so the title screen is light.
const WorldView = lazy(() => import("./ui/WorldView.tsx").then((m) => ({ default: m.WorldView })));

function Loading() {
  return <div className="ink-text flex h-full items-center justify-center text-[22px] text-glint">Forging the realm…</div>;
}

export function App() {
  const screen = useUi((s) => s.screen);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("guest") === "1") useUi.getState().set({ screen: "world" });
  }, []);
  if (screen === "title") return <Title onEnter={() => undefined} />;
  return (
    <Suspense fallback={<Loading />}>
      <WorldView />
    </Suspense>
  );
}
