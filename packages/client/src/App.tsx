import { lazy, Suspense, useEffect } from "react";
import { useUi } from "./store/ui.ts";
import { bootAccount, DeviceScreen } from "./ui/Account.tsx";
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
    void bootAccount();
  }, []);
  if (screen === "title") return <Title onEnter={() => undefined} />;
  if (screen === "device") return <DeviceScreen />;
  return (
    <Suspense fallback={<Loading />}>
      <WorldView />
    </Suspense>
  );
}
