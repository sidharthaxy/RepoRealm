import { toggleMute } from "../audio/index.ts";
import { useUi } from "../store/ui.ts";
import { Icon } from "./Pixel.tsx";

/** Mute music and effects (M). Same switch as Settings → Sound → Muted. */
export function MuteButton({ className = "", named = false }: { className?: string; /** Show the name on hover and focus, as the HUD does. */ named?: boolean }) {
  const muted = useUi((s) => s.settings.muted);
  const label = muted ? "Unmute sound (M)" : "Mute sound (M)";
  const button = (
    <button
      type="button"
      onClick={toggleMute}
      aria-pressed={muted}
      aria-label="Mute sound (M)"
      title={named ? undefined : label}
      className={`btn btn-wood flex h-auto flex-col items-center !px-1 py-1 ${className}`}
      style={{ width: "calc(22 * var(--px))" }}
    >
      <span className="flex flex-col items-center gap-1">
        <Icon name={muted ? "muted" : "speaker"} size={26} />
        <span className="ink-text-sm font-pixel text-[9px] text-parch-100">M</span>
      </span>
    </button>
  );
  if (!named) return button;
  return (
    <div className="hud-named">
      {button}
      <span className="hud-name" aria-hidden>
        {muted ? "Unmute sound" : "Mute sound"}
      </span>
    </div>
  );
}
