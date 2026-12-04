import { CLASS_LABEL, daylightAt, formatHour, PHASE_LABEL } from "@reporealm/shared";
import { useEffect, useState } from "react";
import { openAlmanac } from "../calendar/index.ts";
import { lookFor } from "../forge/characters.ts";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { portraitUrl } from "./art.ts";
import { MuteButton } from "./MuteButton.tsx";
import { RoomVoiceSwitch, VoiceButton } from "./Voice.tsx";
import { Icon, Kbd, Scroll } from "./Pixel.tsx";

const LEVEL_XP = 120;

export function levelOf(xp: number): { level: number; pips: number } {
  const level = Math.floor(xp / LEVEL_XP) + 1;
  const pips = Math.floor(((xp % LEVEL_XP) / LEVEL_XP) * 5);
  return { level, pips };
}

const openMap = () => useUi.getState().set({ panel: { kind: "map", tab: "realm" } });

export function TopLeft() {
  const hp = useUi((s) => s.hp);
  const xp = useUi((s) => s.xp);
  const selfId = useUi((s) => s.selfId);
  const selfName = useUi((s) => s.selfName);
  const selfAppearance = useUi((s) => s.selfAppearance);
  const guildName = useUi((s) => s.guildName);
  const { level, pips } = levelOf(xp);
  const hearts = 6;
  const per = 100 / hearts;
  return (
    // Only the Map button takes clicks; the rest lies over the world (name boards).
    <div className="pointer-events-none absolute left-4 top-4 flex items-start gap-3">
      <button onClick={openMap} data-tour="map" className="pointer-events-auto btn btn-wood mt-1 flex h-auto flex-col items-center !px-1.5 py-1" aria-label="Map (Tab)" title="The Realm Map: go anywhere you can enter (Tab)">
        <span>
          <span className="flex flex-col items-center gap-0.5">
            <Icon name="map" size={30} />
            <span className="ink-text-sm text-[14px] text-glint">Map</span>
            <span className="ink-text-sm font-pixel text-[9px] text-parch-100">TAB</span>
          </span>
        </span>
      </button>
      <div className="frame frame-wood p-0" style={{ borderWidth: "calc(5 * var(--px))" }}>
        <img src={portraitUrl(selfId || "hero", lookFor(selfAppearance))} alt="Your Adventurer" className="pixel block" style={{ width: "calc(24 * var(--px) * 1.2)", height: "calc(24 * var(--px) * 1.2)" }} />
      </div>
      <div className="flex flex-col gap-1 pt-1">
        <div className="flex gap-[3px]" role="meter" aria-label="Health" aria-valuenow={hp} aria-valuemin={0} aria-valuemax={100}>
          {Array.from({ length: hearts }, (_, k) => {
            const v = hp - k * per;
            const kind = v >= per * 0.75 ? "full" : v > per * 0.25 ? "half" : "empty";
            return <div key={k} className="heart" style={{ backgroundImage: `var(--heart-${kind})` }} />;
          })}
        </div>
        <div className="flex items-center gap-[3px]" aria-label={`Level ${level}, ${pips} of 5 toward the next level`}>
          {Array.from({ length: 5 }, (_, k) => (
            <div key={k} className="pip" style={{ backgroundImage: k < pips ? "var(--pip-on)" : "var(--pip-off)" }} />
          ))}
          <span className="ink-text-sm ml-2 font-pixel text-[12px] text-mana">LV {level}</span>
        </div>
        <div className="ink-text-sm text-[14px] font-semibold text-glint">
          {selfName || "Adventurer"} <span className="text-parch-300">· {CLASS_LABEL[selfAppearance.cls]}{guildName ? ` · ${guildName}` : ""}</span>
        </div>
        <div className="sr-only">HP {hp} of 100</div>
      </div>
    </div>
  );
}

export function Counters() {
  const c = useUi((s) => s.counts);
  const xp = useUi((s) => s.xp);
  const areaKind = useUi((s) => s.areaKind);
  const items: { icon: Parameters<typeof Icon>[0]["name"]; value: number | string; label: string }[] = [
    { icon: "ghost", value: c.ghosts, label: "Ghosts (failing tests)" },
    { icon: "gremlin", value: c.gremlins, label: "Gremlins (open issues)" },
    { icon: "lich", value: c.liches, label: "Merge Liches (failing PRs)" },
    { icon: "spike", value: c.spikes, label: "Spike traps (lint errors)" },
    { icon: "xp", value: xp, label: "Your XP" },
  ];
  return (
    // Only the counters and the clock take clicks: the box around them lies over the world (name boards).
    <div className="pointer-events-none absolute right-4 top-4 flex flex-col items-end gap-1">
      <div className="pointer-events-auto flex items-center gap-4 rounded-none bg-ink/55 px-3 py-1.5 shadow-[0_0_0_2px_#1a1220,inset_0_2px_0_rgb(255_246_216/0.08)]">
        {items.map((it) => (
          <div key={it.icon} className="flex items-center gap-1.5" title={it.label} aria-label={`${it.label}: ${it.value}`}>
            <Icon name={it.icon} size={22} />
            <span className="ink-text font-pixel text-[15px] text-glint">{it.value}</span>
          </div>
        ))}
      </div>
      <div className="ink-text-sm pr-1 font-pixel text-[10px] text-parch-300">{areaKind === "crypt" ? "IN THIS CRYPT" : "ACROSS YOUR GUILD'S CRYPTS"}</div>
      <div className="pointer-events-auto">
        <Clock />
      </div>
      <div className="pointer-events-auto">
        <RoomVoiceSwitch />
      </div>
    </div>
  );
}

/** Time of day. Windows and the outdoors show it too; click to change the clock. */
export function Clock() {
  const hour = useUi((s) => s.hour);
  const areaKind = useUi((s) => s.areaKind);
  const dl = daylightAt(hour);
  const underground = areaKind === "crypt";
  return (
    <button
      onClick={() => useUi.getState().set({ panel: { kind: "settings" } })}
      className="mt-1 flex cursor-pointer items-center gap-2 border-0 bg-ink/55 px-2.5 py-1 shadow-[0_0_0_2px_#1a1220]"
      title="Time of day (click to change the clock)"
      aria-label={`Time of day: ${formatHour(hour)}, ${PHASE_LABEL[dl.phase]}`}
    >
      <Icon name={dl.phase === "night" ? "moon" : "sun"} size={18} />
      <span className="ink-text font-pixel text-[13px] text-glint">{formatHour(hour)}</span>
      <span className="ink-text-sm font-pixel text-[10px] text-parch-300">{PHASE_LABEL[dl.phase].toUpperCase()}{underground ? " · UNDERGROUND" : ""}</span>
    </button>
  );
}

export function AreaBanner() {
  const key = useUi((s) => s.bannerKey);
  const name = useUi((s) => s.areaName);
  const [show, setShow] = useState(0);
  useEffect(() => {
    if (!key) return;
    setShow(key);
    const t = window.setTimeout(() => setShow(0), 3400);
    return () => window.clearTimeout(t);
  }, [key]);
  return (
    <>
      {show !== 0 && (
        <div key={show} className="banner-anim pointer-events-none absolute bottom-[11%] left-1/2 -translate-x-1/2">
          <Scroll>
            <span className="ink-text whitespace-nowrap px-6 text-[clamp(26px,3.2vw,44px)] font-bold italic uppercase tracking-wide text-glint">{name}</span>
          </Scroll>
        </div>
      )}
    </>
  );
}

export function RoomLabel() {
  const name = useUi((s) => s.areaName);
  const room = useUi((s) => s.roomName);
  const c = useUi((s) => s.connection);
  const war = useUi((s) => (s.areaKind === "warroom" ? s.warRoom : null));
  const allies = war?.guilds.map((g) => g.name || "A hidden Guild").join(" + ");
  // Shown when the world is local-only or the link to the Server dropped.
  const notice = c === "offline" ? "OFFLINE DEMO · ONLY YOU ARE HERE" : c === "reconnecting" ? "RECONNECTING TO THE REALM…" : null;
  return (
    <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 text-center">
      <div className="ink-text text-[18px] font-bold text-parch-100">{name}</div>
      {room && <div className="ink-text-sm font-pixel text-[12px] text-ghost">ROOM {room}</div>}
      {allies && <div className="ink-text-sm font-pixel text-[12px] text-parch-300">ALLIANCE · {allies.toUpperCase()}</div>}
      {notice && (
        <div role="status" className={`ink-text-sm mt-1 font-pixel text-[11px] ${c === "offline" ? "text-parch-300" : "animate-pulse text-warn"}`}>
          {notice}
        </div>
      )}
    </div>
  );
}

export function Prompt() {
  const prompt = useUi((s) => s.prompt);
  const panel = useUi((s) => s.panel);
  const encounter = useUi((s) => !!s.encounter);
  if (!prompt || panel) return null;
  return (
    <div className="pointer-events-auto absolute left-1/2 flex -translate-x-1/2 cursor-pointer items-center gap-2 bg-ink/80 px-3 py-1.5 shadow-[0_0_0_2px_#1a1220]" style={{ bottom: encounter ? "max(26%, 270px)" : "26%" }} onClick={() => game.interact()} role="button" aria-label={prompt.label}>
      <Kbd>{prompt.key}</Kbd>
      <span className="ink-text-sm text-[15px] font-semibold text-glint">{prompt.label}</span>
    </div>
  );
}

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const card = useUi((s) => s.cards.length > 0);
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(performance.now()), 500);
    return () => window.clearInterval(t);
  }, []);
  // Calendar reminders stay a little longer: they're worth reading.
  const live = toasts.filter((t) => now - t.at < (t.open ? 9000 : 5200));
  return (
    <div className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-2" style={{ top: card ? 250 : 70 }} aria-live="polite">
      {live.map((t) =>
        t.open ? (
          <button key={t.id} onClick={() => openAlmanac(t.open)} className="toast-anim frame frame-parchment pointer-events-auto flex cursor-pointer items-center gap-2 px-1 py-0 text-left font-ui text-[15px] font-semibold text-ink hover:brightness-105 focus-visible:outline-2 focus-visible:outline-gold-300" style={{ borderWidth: "calc(5 * var(--px))" }}>
            <Icon name={t.icon} size={20} />
            <span>{t.text}</span>
          </button>
        ) : (
          <div key={t.id} className="toast-anim frame frame-parchment flex items-center gap-2 px-1 py-0 text-[15px] font-semibold" style={{ borderWidth: "calc(5 * var(--px))" }}>
            <Icon name={t.icon === "dice" ? "dice" : t.icon === "chat" ? "chat" : t.icon} size={20} />
            <span>{t.text}</span>
          </div>
        ),
      )}
    </div>
  );
}

const ACTIONS: { key: string; icon: Parameters<typeof Icon>[0]["name"]; label: string; run: () => void; tone?: string }[] = [
  { key: "T", icon: "waystone", label: "Guilds & people", run: () => useUi.getState().set({ panel: { kind: "map", tab: "people" } }) },
  { key: "B", icon: "bounty", label: "Bounty", run: () => useUi.getState().set({ panel: { kind: "bounty" } }) },
  { key: "Q", icon: "emote", label: "Emote", run: () => useUi.getState().set({ panel: { kind: "emotes" } }) },
  { key: "F", icon: "familiar", label: "Familiar", run: () => game.act({ type: "summon" }), tone: "spirit" },
  { key: "C", icon: "card", label: "Card", run: () => useUi.getState().set({ panel: { kind: "card", personId: "you" } }) },
  { key: "Meet", icon: "meet", label: "Meet: gather people", run: () => useUi.getState().set({ panel: { kind: "meet" } }), tone: "moss" },
  { key: "K", icon: "calendar", label: "Almanac", run: openAlmanac },
  // Your roles, teams, and what you manage (Requirement 58); no shortcut of its own.
  { key: "Portal", icon: "door", label: "Portal: your roles and teams", run: () => useUi.getState().set({ panel: { kind: "map", tab: "company" } }) },
];

const SETTINGS_ACTION: (typeof ACTIONS)[number] = { key: "Esc", icon: "gear", label: "Settings", run: () => useUi.getState().set({ panel: { kind: "settings" } }) };

/** In a Crypt: the History_Slider (Requirement 34), on H. */
const HISTORY_ACTION: (typeof ACTIONS)[number] = {
  key: "H",
  icon: "scroll",
  label: "History",
  run: () => (useUi.getState().history ? game.closeHistory() : game.openHistory()),
  tone: "moss",
};

function HudButton({ a }: { a: (typeof ACTIONS)[number] }) {
  return (
    <div className="hud-named">
      <button onClick={a.run} data-tour={a.key} className={`btn btn-${a.tone ?? "wood"} flex h-auto flex-col items-center !px-1 py-1`} style={{ width: "calc(22 * var(--px))" }} aria-label={a.key === "Meet" || a.key === "Portal" ? a.label : `${a.label} (${a.key})`}>
        <span className="flex flex-col items-center gap-1">
          <Icon name={a.icon} size={26} />
          <span className="ink-text-sm font-pixel text-[9px] text-parch-100">{a.key}</span>
        </span>
      </button>
      <span className="hud-name" aria-hidden>
        {a.label}
      </span>
    </div>
  );
}

/** Zoom in, back to you, zoom out (Requirement 61): for people without a trackpad or the + and - keys. */
function ViewControls() {
  const btn = "btn btn-wood flex flex-1 items-center justify-center !p-0 font-pixel text-[13px] leading-none text-parch-100";
  const r = () => game.renderer;
  return (
    <div className="flex flex-col gap-0.5" style={{ width: "calc(14 * var(--px))" }} role="group" aria-label="View">
      <button type="button" className={btn} onClick={() => r()?.setZoomBias(1)} aria-label="Zoom in (+)" title="Zoom in (+, or pinch)">
        +
      </button>
      <button type="button" className={btn} onClick={() => r()?.recenter()} aria-label="Back to you" title="Back to you (drag or scroll to look around)">
        ◎
      </button>
      <button type="button" className={btn} onClick={() => r()?.setZoomBias(-1)} aria-label="Zoom out (-)" title="Zoom out (-, or pinch)">
        −
      </button>
    </div>
  );
}

/** Things to do, then (apart) the system buttons. Every button shows its name on hover and focus (Requirement 39.1). */
export function ActionBar() {
  const inCrypt = useUi((s) => s.areaKind === "crypt");
  return (
    <div className="pointer-events-auto absolute bottom-4 right-4 flex gap-5" role="toolbar" aria-label="Actions and system">
      <div className="flex gap-2" role="group" aria-label="Actions">
        {(inCrypt ? [HISTORY_ACTION, ...ACTIONS] : ACTIONS).map((a) => (
          <HudButton key={a.key} a={a} />
        ))}
        <VoiceButton />
      </div>
      <div className="flex gap-2" role="group" aria-label="System">
        <ViewControls />
        <HudButton a={SETTINGS_ACTION} />
        <MuteButton named />
      </div>
    </div>
  );
}
