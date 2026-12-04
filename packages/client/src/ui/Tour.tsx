import { useEffect, useRef, useState } from "react";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { Btn } from "./Pixel.tsx";
import { placeBubble, TOUR_DONE_KEY, tourFor, type Rect, type TourTarget } from "./tour.ts";

/**
 * The guided tour (Requirement 62): the rest of the screen dims, a gold ring and a bobbing arrow
 * show one thing, and a bubble says what it is. Back, Next, and Skip; "Show me" plays a Demo_Realm
 * moment. It starts once by itself and again from Settings. Nothing in it blocks the game.
 */

const BUBBLE_W = 340;

function rectOf(t: TourTarget): Rect | null {
  if (!t) return null;
  if ("hud" in t) {
    const el = document.querySelector(`[data-tour="${t.hud}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  }
  return game.tourAnchor(t.world);
}

export function Tour() {
  const step = useUi((s) => s.tour);
  const guestInDemo = useUi((s) => s.entry?.kind === "guest");
  const steps = tourFor(guestInDemo);
  const [shown, setShown] = useState(false);
  const [rect, setRect] = useState<Rect | null>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const bubble = useRef<HTMLDivElement>(null);
  const [bh, setBh] = useState(160);

  // The first time someone enters a world, the tour starts by itself.
  useEffect(() => {
    if (localStorage.getItem(TOUR_DONE_KEY)) return;
    const t = window.setTimeout(() => useUi.getState().tour === null && useUi.getState().set({ tour: 0 }), 3500);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => setShown(false), [step]);

  const s = step === null ? null : steps[Math.min(step, steps.length - 1)];
  const target = s ? (shown && s.after !== undefined ? s.after : s.target) : null;
  // Follow the target as the camera and the HUD move.
  useEffect(() => {
    if (!s) return;
    const tick = () => {
      setRect(rectOf(target));
      setSize({ w: window.innerWidth, h: window.innerHeight });
      if (bubble.current) setBh(bubble.current.offsetHeight);
    };
    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [step, shown, s === null]);

  if (!s || step === null) return null;
  const end = () => {
    localStorage.setItem(TOUR_DONE_KEY, "1");
    useUi.getState().set({ tour: null });
  };
  const go = (k: number) => (k >= steps.length ? end() : useUi.getState().set({ tour: Math.max(0, k) }));
  const bw = Math.min(BUBBLE_W, size.w - 16);
  const at = placeBubble(rect, size.w, size.h, bw, bh);
  const pad = 6;
  const last = step >= steps.length - 1;
  return (
    <div className="pointer-events-none fixed inset-0 z-40" aria-live="polite">
      {rect ? (
        <div
          className="tour-ring absolute border-[3px] border-gold-300"
          style={{ left: rect.x - pad, top: rect.y - pad, width: rect.w + pad * 2, height: rect.h + pad * 2, boxShadow: "0 0 0 9999px rgb(5 4 10 / 0.45)" }}
        />
      ) : (
        <div className="absolute inset-0 bg-[rgb(5_4_10/0.45)]" />
      )}
      <div ref={bubble} role="dialog" aria-label={`Tour, step ${step + 1} of ${steps.length}: ${s.title}`} className="pointer-events-auto absolute border-[3px] border-ink bg-parch-100 px-3 py-2 text-ink shadow-[4px_4px_0_0_var(--color-ink)]" style={{ left: at.x, top: at.y, width: bw }}>
        {at.arrow && (
          <div className="bob absolute font-pixel text-[22px] leading-none text-gold-300 [text-shadow:2px_2px_0_var(--color-ink)]" style={{ left: at.ax - 9, ...(at.arrow === "up" ? { top: -30 } : { bottom: -30 }) }} aria-hidden>
            {at.arrow === "up" ? "▲" : "▼"}
          </div>
        )}
        <div className="mb-1 flex items-center gap-2">
          <span className="font-pixel text-[10px] text-parch-700">
            {step + 1} / {steps.length}
          </span>
          <div className="h-1.5 flex-1 bg-parch-300">
            <div className="h-full bg-gold-500" style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
          </div>
          <button type="button" className="cursor-pointer border-0 bg-transparent font-pixel text-[10px] text-parch-700 underline" onClick={end}>
            Skip tour
          </button>
        </div>
        <div className="text-[17px] font-bold">{s.title}</div>
        <p className="my-1 text-[14px] leading-snug">{s.text}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {step > 0 && <Btn onClick={() => go(step - 1)}>Back</Btn>}
          <span className="flex-1" />
          {s.demo !== undefined && !shown && (
            <Btn
              tone="crimson"
              onClick={() => {
                game.act({ type: "demo", step: s.demo! });
                setShown(true);
              }}
            >
              Show me
            </Btn>
          )}
          <Btn tone="moss" onClick={() => go(step + 1)}>
            {last ? "Done" : step === 0 ? "Start" : "Next"}
          </Btn>
        </div>
      </div>
    </div>
  );
}
