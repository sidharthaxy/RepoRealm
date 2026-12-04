import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { openAlmanac, startCalendar } from "../calendar/index.ts";
import { game } from "../game/Game.ts";
import { isTyping } from "../game/input.ts";
import { loadPixelFont } from "../forge/text.ts";
import { useUi } from "../store/ui.ts";
import { IsoRenderer } from "../world/renderer.ts";
import { AlmanacPanel } from "./Almanac.tsx";
import { HistoryPanel, stepHistory } from "./History.tsx";
import { ActionBar, AreaBanner, Counters, Prompt, RoomLabel, Toasts, TopLeft } from "./Hud.tsx";
import { HallLinks, HuntBanner, LeaderboardPanel, NoticesPanel, SeatBar, TopicPanel, TrophiesPanel } from "./Social.tsx";
import { answerCard, JoinCards } from "./JoinCard.tsx";
import { cardKey } from "./joinCards.ts";
import { tabKey } from "./mapModel.ts";
import { isDrag, wheelAction } from "./viewControls.ts";
import { Tour } from "./Tour.tsx";
import { StreamOffer, StreamWindow } from "./Stream.tsx";
import { CallBar, VoiceBanner, voiceKey } from "./Voice.tsx";
import { DiffWindow, FilePanel } from "./Diff.tsx";
import { BountyPanel, CardPanel, ChatExpandedPanel, ChatPanel, EmotePanel, EncounterPrompt, InspectPanel, PermissionPrompt, SettingsPanel } from "./Panels.tsx";

// The Realm_Map loads when it is first opened (and is fetched ahead once the world is running).
const loadMap = () => import("./RealmMap.tsx");
const RealmMap = lazy(() => loadMap().then((m) => ({ default: m.RealmMap })));
const Keeper = lazy(() => import("./Keeper.tsx").then((m) => ({ default: m.Keeper })));
const Creature = lazy(() => import("./Creature.tsx").then((m) => ({ default: m.Creature })));
const Crier = lazy(() => import("./Crier.tsx").then((m) => ({ default: m.Crier })));
const Meet = lazy(() => import("./Meet.tsx").then((m) => ({ default: m.Meet })));

let renderer: IsoRenderer | null = null;

export function WorldView() {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const panel = useUi((s) => s.panel);
  const fading = useUi((s) => s.fading);
  const settings = useUi((s) => s.settings);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadPixelFont();
      if (!host.current || cancelled) return;
      if (!renderer) {
        renderer = new IsoRenderer();
        await renderer.init(host.current);
        game.renderer = renderer;
        let lastError = "";
        renderer.app.ticker.add((tk) => {
          const dt = tk.deltaMS / 1000;
          try {
            game.tick(dt);
            renderer!.render(game.view, dt);
          } catch (err) {
            // Keep the loop alive; report each distinct error once.
            const msg = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
            if (msg !== lastError) console.error("[frame]", msg);
            lastError = msg;
          }
        });
      } else {
        host.current.appendChild(renderer.app.canvas);
      }
      // The same entry keeps the running world; another Realm replaces it.
      void game.start();
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch the map's chunk once the world is up, so the first Tab opens it at once.
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => void loadMap(), 2500);
    return () => window.clearTimeout(t);
  }, [ready]);

  // Presence settings the Server enforces (Requirements 12.2, 13.1).
  useEffect(() => {
    if (ready) game.act({ type: "settings", encounters: settings.encounters, hideLocation: !settings.shareLocation, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  }, [settings.encounters, settings.shareLocation, ready]);

  useEffect(() => {
    if (!renderer) return;
    renderer.spookiness = settings.spookiness;
    renderer.showNames = settings.names;
  }, [settings, ready]);

  useEffect(() => {
    game.input.enabled = !panel || panel.kind === "emotes";
  }, [panel]);

  // Calendar reminders, Focus-time sealing, and Google Calendar refreshes while the world is open.
  useEffect(() => startCalendar(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc closes a panel even while its search box has focus (the chat box handles its own Esc).
      if (e.key === "Escape" && isTyping(e) && useUi.getState().panel) {
        (document.activeElement as HTMLElement | null)?.blur();
        useUi.getState().set({ panel: null });
        return;
      }
      if (isTyping(e)) return;
      const s = useUi.getState();
      const k = e.key.toLowerCase();
      // Tab opens and closes the Realm_Map (Requirement 37.1); Shift+Tab still moves the focus.
      const tab = s.history ? null : tabKey(e, false, s.panel?.kind ?? null);
      if (tab) {
        e.preventDefault();
        if (!e.repeat) s.set({ panel: tab === "open" ? { kind: "map", tab: "realm" } : null });
        return;
      }
      // Y and N answer the Join_Card on screen (Requirement 42.2); a permission prompt comes first.
      const answer = e.repeat ? null : cardKey(k, s.cards, !!s.permission, e.ctrlKey || e.metaKey || e.altKey);
      if (answer) {
        answerCard(answer.card, answer.accept);
        return;
      }
      // The History_Slider (Requirement 34): only its own keys while a memory is on screen.
      if (s.history && !s.panel && !(s.permission && (k === "y" || k === "n"))) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (k === "," || k === "[") stepHistory(1);
        else if (k === "." || k === "]") stepHistory(-1);
        else if (k === "h" || k === "escape") game.closeHistory();
        return;
      }
      if (s.permission && (k === "y" || k === "n")) {
        game.act({ type: "decision", requestId: s.permission.requestId, allow: k === "y" });
        s.set({ permission: null });
        return;
      }
      if (k === "escape") {
        if (s.panel) s.set({ panel: null });
        else s.set({ panel: { kind: "settings" } });
        game.state.highlight = undefined;
        return;
      }
      if (s.panel && s.panel.kind !== "emotes") return;
      switch (k) {
        case "e":
          game.interact();
          break;
        case "t":
          s.set({ panel: { kind: "map", tab: "people" } });
          break;
        case "b":
          s.set({ panel: { kind: "bounty" } });
          break;
        case "f":
          game.act({ type: "summon" });
          break;
        case "c":
          s.set({ panel: { kind: "card", personId: "you" } });
          break;
        case "k":
          if (!e.ctrlKey && !e.metaKey && !e.altKey) openAlmanac();
          break;
        case "h":
          if (!e.ctrlKey && !e.metaKey && !e.altKey && s.areaKind === "crypt") game.openHistory();
          break;
        case "q":
          s.set({ panel: s.panel ? null : { kind: "emotes" } });
          break;
        case "v":
          // Proximity voice: join on the first press (the microphone prompt), then mute and unmute.
          if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) voiceKey();
          break;
        case "1":
          game.emote("wave");
          break;
        case "2":
          game.emote("cheer");
          break;
        case "3":
          game.emote("dance");
          break;
        case "4":
          game.emote("highfive");
          break;
        case "enter":
          e.preventDefault();
          s.set({ chatFocus: true });
          break;
        case "=":
        case "+":
          renderer?.setZoomBias(1);
          break;
        case "-":
          renderer?.setZoomBias(-1);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /**
   * Click to walk there (or up to someone or something); press and drag to look around, like a
   * map. Moves and the release are followed on the window, so a drag over the HUD keeps going.
   */
  const onPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    const local = (ev: { clientX: number; clientY: number }): [number, number] => {
      const r = el.getBoundingClientRect();
      return [ev.clientX - r.left, ev.clientY - r.top];
    };
    // Pressed on your own character: drag it, the way it used to work (Requirement 61.5).
    if (game.onSelf(...local(e))) {
      game.grabSelf(...local(e));
      el.style.cursor = "grabbing";
      const steer = (ev: PointerEvent) => game.holdMove(...local(ev));
      const let_go = () => {
        game.release();
        el.style.cursor = "";
        window.removeEventListener("pointermove", steer);
        window.removeEventListener("pointerup", let_go);
        window.removeEventListener("pointercancel", let_go);
        window.removeEventListener("blur", let_go);
      };
      window.addEventListener("pointermove", steer);
      window.addEventListener("pointerup", let_go);
      window.addEventListener("pointercancel", let_go);
      window.addEventListener("blur", let_go);
      return;
    }
    const start = { x: e.clientX, y: e.clientY };
    let last = start;
    let drag = false;
    const move = (ev: PointerEvent) => {
      if (!drag && isDrag(start, ev)) {
        drag = true;
        if (renderer) renderer.dragging = true;
        el.style.cursor = "grabbing";
      }
      if (drag) renderer?.panBy(ev.clientX - last.x, ev.clientY - last.y);
      last = { x: ev.clientX, y: ev.clientY };
    };
    const up = (ev: Event) => {
      if (!drag && ev.type === "pointerup") game.clickWorld(...local(ev as PointerEvent));
      game.release();
      if (renderer) renderer.dragging = false;
      el.style.cursor = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
  };

  // Two fingers on a trackpad (or a mouse wheel) move the view; a pinch zooms. Not passive, so a
  // pinch doesn't zoom the whole page instead.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let pinch = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const w = wheelAction(e, pinch);
      pinch = w.pinch;
      if (w.zoom) renderer?.setZoomBias(w.zoom);
      if (w.pan) renderer?.panBy(w.pan.x, w.pan.y);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ready]);

  return (
    <div className="relative h-full w-full select-none">
      <div
        ref={host}
        className="absolute inset-0 touch-none"
        onPointerDown={onPointer}
        onPointerMove={(e) => {
          if (e.buttons || !renderer) return;
          const r = e.currentTarget.getBoundingClientRect();
          const [x, y] = [e.clientX - r.left, e.clientY - r.top];
          e.currentTarget.style.cursor = renderer.overBoard(x, y) || game.linkAt(x, y) ? "pointer" : game.onSelf(x, y) ? "grab" : "";
        }}
      />
      <div className="pointer-events-none absolute inset-0" style={{ boxShadow: "inset 0 0 160px 40px rgb(5 4 10 / 0.75)" }} />
      {ready && (
        <div className="pointer-events-none absolute inset-0">
          <TopLeft />
          <Counters />
          <RoomLabel />
          <Toasts />
          <Prompt />
          <EncounterPrompt />
          <PermissionPrompt />
          <StreamOffer />
          <StreamWindow />
          <DiffWindow />
          <HuntBanner />
          <HallLinks />
          <SeatBar />
          <ChatPanel />
          <ActionBar />
          <Tour />
          <VoiceBanner />
          <CallBar />
          <AreaBanner />
          <HistoryPanel />
          {panel?.kind === "inspect" && <InspectPanel id={panel.id} />}
          {panel?.kind === "card" && <CardPanel personId={panel.personId} />}
          {panel?.kind === "map" && (
            <Suspense fallback={null}>
              <RealmMap tab={panel.tab} />
            </Suspense>
          )}
          {panel?.kind === "meet" && (
            <Suspense fallback={null}>
              <Meet />
            </Suspense>
          )}
          {panel?.kind === "keeper" && (
            <Suspense fallback={null}>
              <Keeper place={panel.place} key={panel.place} />
            </Suspense>
          )}
          {panel?.kind === "creature" && (
            <Suspense fallback={null}>
              <Creature creature={panel.creature} pulls={panel.pulls} />
            </Suspense>
          )}
          {panel?.kind === "crier" && (
            <Suspense fallback={null}>
              <Crier />
            </Suspense>
          )}
          {panel?.kind === "bounty" && <BountyPanel />}
          {panel?.kind === "settings" && <SettingsPanel />}
          {panel?.kind === "emotes" && <EmotePanel />}
          {panel?.kind === "notices" && <NoticesPanel />}
          {panel?.kind === "trophies" && <TrophiesPanel />}
          {panel?.kind === "leaderboard" && <LeaderboardPanel guildId={panel.guildId} />}
          {panel?.kind === "topic" && <TopicPanel zoneId={panel.zoneId} />}
          {panel?.kind === "almanac" && <AlmanacPanel />}
          {panel?.kind === "chat" && <ChatExpandedPanel />}
          <JoinCards />
          {panel?.kind === "file" && <FilePanel repo={panel.repo} path={panel.path} prop={panel.prop} />}
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 bg-void transition-opacity duration-300" style={{ opacity: fading || !ready ? 1 : 0 }} />
      {!ready && <div className="ink-text absolute inset-0 flex items-center justify-center text-[22px]">Forging the realm…</div>}
    </div>
  );
}

