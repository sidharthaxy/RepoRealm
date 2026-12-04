import { useEffect, useState } from "react";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { voice } from "../voice/index.ts";
import { roomVoiceHint } from "../voice/logic.ts";
import { Btn, Icon, Label } from "./Pixel.tsx";

/**
 * Proximity voice controls (Requirement 25): the HUD microphone button (V) and the Voice
 * section of Settings. The microphone opens only when the Player clicks Join voice.
 */

/** Signed-in Players on the Server only: Guests and the offline demo have no voice. */
function useVoiceAllowed(): boolean {
  const entry = useUi((s) => s.entry);
  const connection = useUi((s) => s.connection);
  return entry?.kind === "player" && connection !== "offline";
}

/** V: join voice, then mute and unmute. Nothing for Guests, who have no voice. */
export function voiceKey(): void {
  if (useUi.getState().entry?.kind !== "player") return;
  if (voice.joined) voice.toggleMute();
  else void voice.join();
}

export function VoiceButton() {
  const v = useUi((s) => s.voice);
  const sealed = useUi((s) => s.sealed);
  const allowed = useVoiceAllowed();
  const on = v.status === "on";
  const silent = on && (v.muted || sealed);
  // Guests don't see controls they can't use (Requirement 39.4).
  if (!allowed) return null;
  const label = v.status === "joining" ? "Joining voice…" : !on ? "Room voice: everyone near you hears you (V)" : sealed ? "Sealed Chamber: your microphone is off" : v.muted ? "Unmute microphone (V)" : "Mute microphone (V)";
  return (
    <div className="hud-named">
      {on && (
        <button type="button" onClick={() => voice.leave()} className="btn btn-crimson absolute -top-7 left-1/2 h-6 -translate-x-1/2 !px-1.5 !py-0" title="Leave voice and release the microphone" aria-label="Leave voice">
          <span className="ink-text-sm font-pixel text-[9px] text-parch-100">LEAVE</span>
        </button>
      )}
      <button
        type="button"
        onClick={voiceKey}
        aria-pressed={on ? !silent : false}
        aria-label={label}
        className={`btn ${on && !silent ? "btn-spirit voice-live" : "btn-wood"} flex h-auto flex-col items-center !px-1 py-1`}
        style={{ width: "calc(22 * var(--px))" }}
      >
        <span className="flex flex-col items-center gap-1">
          <Icon name={on && !silent ? "mic" : "mic-off"} size={26} />
          <span className="ink-text-sm font-pixel text-[9px] text-parch-100">{on ? `V·${v.peers.length}` : "V"}</span>
        </span>
      </button>
      <span className="hud-name" aria-hidden>
        {label}
      </span>
    </div>
  );
}

const STATE_LABEL: Record<string, string> = { new: "calling", connecting: "connecting", connected: "connected", disconnected: "reconnecting", failed: "retrying", closed: "closed" };

export function VoiceSettings() {
  const v = useUi((s) => s.voice);
  const sealed = useUi((s) => s.sealed);
  const allowed = useVoiceAllowed();
  const on = v.status === "on";
  const [mics, setMics] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void voice.microphones().then((m) => live && setMics(m));
    return () => {
      live = false;
    };
  }, [on]);
  if (!allowed) return null;
  const status =
    v.status === "joining"
      ? "Waiting for microphone permission…"
      : on
        ? sealed
          ? "In voice. Sealed Chamber: your microphone is off and nobody is connected."
          : v.peers.length
            ? `In voice with ${v.peers.map((p) => `${p.name || "someone"} (${STATE_LABEL[p.state] ?? p.state})`).join(", ")}.`
            : "In voice. Walk into a Room or sit at a Table with someone to talk."
        : (v.message ?? "Talk to the people in your Room or at your Table, louder the closer they are. Nothing is recorded.");
  return (
    <>
      <Label>Voice</Label>
      <div className="mb-3 mt-1 flex flex-col gap-1" role="group" aria-label="Voice">
        <div className="flex items-center gap-3 bg-parch-50 px-2 py-2">
          <Icon name={on && !v.muted && !sealed ? "mic" : "mic-off"} size={22} />
          <div className="flex-1 text-[13px] text-parch-700" role="status">
            {status}
          </div>
          {on ? <Btn tone="crimson" onClick={() => voice.leave()}>Leave voice</Btn> : <Btn tone="spirit" disabled={v.status === "joining"} onClick={() => void voice.join()} hint="V">Join voice</Btn>}
        </div>
        {on && (
          <>
            <label className="flex cursor-pointer items-center gap-3 bg-parch-50 px-2 py-2">
              <input type="checkbox" checked={v.muted} onChange={(e) => voice.setMuted(e.target.checked)} className="h-5 w-5 accent-crimson-500" />
              <div className="flex-1">
                <div className="text-[16px] font-semibold">Mute microphone</div>
                <div className="text-[13px] text-parch-700">You still hear others. Press V to toggle.</div>
              </div>
            </label>
            <label className="flex items-center gap-3 bg-parch-50 px-2 py-2">
              <span className="w-16 text-[15px] font-semibold">Volume</span>
              <input type="range" min={0} max={1} step={0.05} value={v.volume} onChange={(e) => voice.setVolume(Number(e.target.value))} className="flex-1 accent-crimson-500" aria-label="Voice volume" aria-valuetext={`${Math.round(v.volume * 100)}%`} />
              <span className="w-10 text-right font-pixel text-[13px]">{Math.round(v.volume * 100)}%</span>
            </label>
            {mics.length > 1 && (
              <label className="flex items-center gap-3 bg-parch-50 px-2 py-2">
                <span className="w-16 text-[15px] font-semibold">Mic</span>
                <select value={v.device} onChange={(e) => void voice.setDevice(e.target.value)} className="flex-1 border-[3px] border-ink bg-parch-50 px-1 py-0.5 text-[14px]" aria-label="Microphone">
                  <option value="">Default</option>
                  {mics.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
      </div>
    </>
  );
}

/**
 * A banner when voice turns on or off (Requirement 63), so nobody wonders whether the
 * microphone is live. It says who can hear and how to mute; it goes after a few seconds.
 */
export function VoiceBanner() {
  const v = useUi((s) => s.voice);
  const call = useUi((s) => s.call);
  const [shown, setShown] = useState<"on" | "off" | null>(null);
  const [was, setWas] = useState(v.status);
  useEffect(() => {
    if (v.status === was) return;
    setWas(v.status);
    if (v.status === "on" || (was === "on" && v.status === "off")) {
      setShown(v.status === "on" ? "on" : "off");
      const t = window.setTimeout(() => setShown(null), v.status === "on" ? 4500 : 2500);
      return () => window.clearTimeout(t);
    }
  }, [v.status, was]);
  if (!shown) return null;
  const near = v.peers.length;
  return (
    <div className="toast-in pointer-events-none absolute left-1/2 top-[24%] flex -translate-x-1/2 items-center gap-3 border-[3px] border-ink bg-ink/85 px-4 py-2 shadow-[0_0_0_2px_#1a1220]" role="status">
      <span className={shown === "on" ? "voice-live inline-flex rounded-full p-1" : "inline-flex p-1"}>
        <Icon name={shown === "on" ? "mic" : "mic-off"} size={30} />
      </span>
      <span>
        <span className="ink-text block text-[17px] font-bold text-glint">{shown !== "on" ? "You left voice" : call ? `Private call with ${call.name}` : "Room voice is on"}</span>
        <span className="ink-text-sm block text-[13px] text-parch-300">
          {shown !== "on" ? "Your microphone is off." : call ? "Only the two of you hear each other. Nobody else can." : near ? `Everyone near you hears you: ${near} ${near === 1 ? "person" : "people"} now. For just one person, walk up to them and press E.` : "Everyone near you will hear you. For just one person, walk up to them and press E. V mutes."}
        </span>
      </span>
    </div>
  );
}

/**
 * On someone's card (Requirement 65): "Call privately" asks them for a one-on-one call (they
 * must say yes, and you must be standing together); "Room voice" speaks to everyone near you.
 * For a Guest or offline, both say that voice is for signed-in teammates.
 */
export function TalkButtons({ personId, isPlayer }: { personId: string; isPlayer: boolean }) {
  const v = useUi((s) => s.voice);
  const call = useUi((s) => s.call);
  const allowed = useVoiceAllowed();
  const no = () => useUi.getState().toast("Voice is for signed-in teammates. In the demo, chat with Enter instead.", "chat");
  return (
    <>
      {call?.withId === personId ? (
        <Btn tone="crimson" onClick={() => game.act({ type: "call:end" })}>
          Hang up
        </Btn>
      ) : (
        <Btn tone="spirit" onClick={() => (allowed && isPlayer ? game.act({ type: "call", id: personId }) : allowed ? useUi.getState().toast("Only people who are signed in can take calls.", "chat") : no())} title="A one-on-one call: only the two of you hear each other">
          Call privately
        </Btn>
      )}
      {!call && (
        <Btn onClick={() => (allowed ? (v.status === "on" ? undefined : void voice.join()) : no())} disabled={allowed && v.status === "on"} title="Everyone near you hears you">
          {allowed && v.status === "on" ? "In room voice" : "Room voice"}
        </Btn>
      )}
    </>
  );
}

/** A private call in progress (Requirement 65): who with, for how long, and Hang up. */
export function CallBar() {
  const call = useUi((s) => s.call);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!call) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [call]);
  if (!call) return null;
  const s = Math.max(0, Math.floor((now - call.since) / 1000));
  return (
    <div className="pointer-events-auto absolute left-1/2 top-[104px] flex max-w-[94vw] -translate-x-1/2 flex-wrap items-center justify-center gap-3 border-[3px] border-ink bg-ink/85 px-3 py-1.5 shadow-[0_0_0_2px_#1a1220]" role="status">
      <span className="voice-live inline-flex rounded-full p-0.5">
        <Icon name="lock" size={20} />
      </span>
      <span className="ink-text-sm text-[14px] text-glint">
        Private call with <b>{call.name}</b> · {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
      </span>
      <Btn tone="crimson" onClick={() => game.act({ type: "call:end" })}>
        Hang up
      </Btn>
    </div>
  );
}

/**
 * The Room voice switch in the top-right corner (Requirement 66): On, you hear the people near
 * you and they hear you; Off, voice is closed both ways and the microphone is released. A private
 * call needs voice, so turning it off ends one. Mute (V) stays separate: still hearing, not heard.
 */
export function RoomVoiceSwitch() {
  const v = useUi((s) => s.voice);
  const call = useUi((s) => s.call);
  const allowed = useVoiceAllowed();
  // Guests don't see controls they can't use (Requirement 39.4).
  if (!allowed) return null;
  const on = v.status === "on";
  const joining = v.status === "joining";
  const flip = () => (on ? voice.leave() : joining ? undefined : void voice.join());
  const hint = roomVoiceHint(on, call?.name);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Room voice"
      title={hint}
      onClick={flip}
      className={`btn ${on ? "btn-spirit voice-live" : "btn-wood"} flex items-center gap-2 !px-2 !py-1`}
    >
      <Icon name={on ? "mic" : "mic-off"} size={18} />
      <span className="ink-text-sm font-pixel text-[10px] text-parch-100">ROOM VOICE</span>
      <span className={`border-2 border-ink px-1.5 font-pixel text-[10px] ${on ? "bg-[#7dff95] text-ink" : joining ? "bg-gold-300 text-ink" : "bg-ink/60 text-parch-300"}`}>{on ? "ON" : joining ? "…" : "OFF"}</span>
    </button>
  );
}
