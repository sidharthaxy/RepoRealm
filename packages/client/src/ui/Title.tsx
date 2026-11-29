import { useEffect, useRef } from "react";
import { drawCharacter, LOOKS, classLook } from "../forge/characters.ts";
import { ghost, familiar, lich } from "../forge/monsters.ts";
import { useUi } from "../store/ui.ts";
import { Btn, Panel, Scroll } from "./Pixel.tsx";

/** A row of pixel characters drawn by the Sprite Forge, scaled up crisply. */
function Cast() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    const sprites = [
      drawCharacter(classLook("oracle", "Juno Sato"), "front", "idle", 0),
      drawCharacter(classLook("illusionist", "Mira Vex"), "front", "cast", 1),
      drawCharacter(LOOKS.hero(), "front", "cheer", 1),
      drawCharacter(classLook("bard", "Kip"), "front", "wave", 1),
      drawCharacter(classLook("warlock", "Rowan Ash"), "front", "idle", 1),
    ];
    let x = 70;
    for (const s of sprites) {
      ctx.drawImage(s.toCanvas(), x, 34);
      x += 30;
    }
    ctx.drawImage(familiar(1, "idle").buf.toCanvas(), 40, 44);
    ctx.drawImage(ghost(1).buf.toCanvas(), 230, 30);
    ctx.drawImage(lich(0).buf.toCanvas(), 0, 8);
    void lich;
  }, []);
  return <canvas ref={ref} width={262} height={76} className="pixel" style={{ width: "calc(262 * var(--px))", height: "calc(76 * var(--px))" }} />;
}

export function Title({ onEnter }: { onEnter: () => void }) {
  const set = useUi((s) => s.set);
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center gap-6 overflow-hidden" style={{ background: "radial-gradient(ellipse at 50% 40%, #2a1e2e 0%, #120e18 55%, #0b0a10 100%)" }}>
      <div className="pointer-events-none absolute inset-0 opacity-40" style={{ backgroundImage: "radial-gradient(circle at 20% 30%, #ffb44422 0, transparent 30%), radial-gradient(circle at 80% 70%, #4aa0ff22 0, transparent 30%)" }} />
      <Cast />
      <Scroll>
        <span className="ink-text px-8 text-[clamp(40px,6vw,76px)] font-bold italic tracking-wide text-glint">REPOREALM</span>
      </Scroll>
      <p className="ink-text-sm max-w-[640px] text-center text-[18px] text-parch-100">Remote work that feels like a shared world, built from your own code. Failing tests haunt your Crypts as Ghosts; your team meets in the Haunted Tavern.</p>
      <Panel style="wood" className="w-[min(440px,90vw)]">
        <div className="flex flex-col gap-3">
          <Btn tone="crimson" className="!h-14 text-[22px]" onClick={() => (set({ screen: "world" }), onEnter())} autoFocus>
            Enter as Guest
          </Btn>
          <Btn disabled title="Needs the RepoRealm server and GitHub App">
            Sign in with GitHub
          </Btn>
          <div className="ink-text-sm text-center text-[13px] text-parch-300">Guest mode visits the demo Realm "Hollowmere Inc." · nothing connects to GitHub</div>
        </div>
      </Panel>
      <div className="ink-text-sm absolute bottom-3 text-[12px] text-parch-500">Kiroween 2026 · Frankenstein · every sprite drawn by code</div>
    </div>
  );
}
