import { useEffect } from "react";
import { useUi } from "./store/ui.ts";
import { installUiArt } from "./ui/art.ts";
import { Title } from "./ui/Title.tsx";
import { WorldView } from "./ui/WorldView.tsx";

installUiArt();

export function App() {
  const screen = useUi((s) => s.screen);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("guest") === "1") useUi.getState().set({ screen: "world" });
  }, []);
  return screen === "title" ? <Title onEnter={() => undefined} /> : <WorldView />;
}
