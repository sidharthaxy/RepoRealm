import { lazy, Suspense, useEffect } from "react";
import { useUi } from "./store/ui.ts";
import { bootAccount, DeviceScreen } from "./ui/Account.tsx";
import { crestUrl, installUiArt } from "./ui/art.ts";
import { Title } from "./ui/Title.tsx";

installUiArt();

// The world (PixiJS, renderer, panels) loads only when you enter, so the title screen is light.
const WorldView = lazy(() => import("./ui/WorldView.tsx").then((m) => ({ default: m.WorldView })));

function Loading() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6" style={{ background: "radial-gradient(ellipse at 50% 40%, #2a1e2e 0%, #120e18 55%, #0b0a10 100%)" }}>
      <img src={crestUrl()} alt="RepoRealm" width={80} height={88} className="pixel" style={{ width: "calc(80 * var(--px) * 1.5)", height: "calc(88 * var(--px) * 1.5)" }} />
      <div role="status" className="ink-text text-[22px] text-glint">
        Forging the realm…
      </div>
    </div>
  );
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
