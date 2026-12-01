import { lazy, Suspense, useEffect } from "react";
import { useUi } from "./store/ui.ts";
import { bootAccount, DeviceScreen } from "./ui/Account.tsx";
import { installUiArt } from "./ui/art.ts";
import { LOGO_H, LOGO_W, logoUrl } from "./ui/logo.ts";
import { Title } from "./ui/Title.tsx";

installUiArt();

// The world (PixiJS, renderer, panels) loads only when you enter, so the title screen is light.
const WorldView = lazy(() => import("./ui/WorldView.tsx").then((m) => ({ default: m.WorldView })));

function Loading() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6" style={{ background: "radial-gradient(ellipse at 50% 40%, #2a1e2e 0%, #120e18 55%, #0b0a10 100%)" }}>
      <img src={logoUrl()} alt="RepoRealm" width={LOGO_W} height={LOGO_H} className="pixel" style={{ width: `calc(${LOGO_W} * var(--px) * 0.8)`, height: `calc(${LOGO_H} * var(--px) * 0.8)` }} />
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
