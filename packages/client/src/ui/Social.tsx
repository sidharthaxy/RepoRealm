import type { Leaderboard } from "@reporealm/shared";
import { useEffect, useState } from "react";
import { game } from "../game/Game.ts";
import { serverUrl } from "../net/connect.ts";
import { sessionToken } from "../net/account.ts";
import { useUi } from "../store/ui.ts";
import { close, Modal } from "./Panels.tsx";
import { Btn, Icon, Label, Panel } from "./Pixel.tsx";

/* ---------------- Prompts: invites, flares, knocks (Requirements 12.6, 13.3) ---------------- */

function Prompt({ icon, title, text, yes, no, onYes, onNo }: { icon: Parameters<typeof Icon>[0]["name"]; title: string; text: string; yes: string; no: string; onYes: () => void; onNo: () => void }) {
  return (
    <div className="pointer-events-auto w-[min(420px,90vw)]">
      <Panel style="parchment">
        <div className="flex items-center gap-3">
          <Icon name={icon} size={28} />
          <div className="flex-1">
            <div className="font-pixel text-[10px] text-parch-700">{title}</div>
            <div className="text-[16px] font-semibold">{text}</div>
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <Btn tone="moss" className="flex-1" onClick={onYes}>
            {yes}
          </Btn>
          <Btn className="flex-1" onClick={onNo}>
            {no}
          </Btn>
        </div>
      </Panel>
    </div>
  );
}

export function SocialPrompts() {
  const invite = useUi((s) => s.invite);
  const flare = useUi((s) => s.flare);
  const knock = useUi((s) => s.knock);
  const alliance = useUi((s) => s.alliance);
  const set = useUi((s) => s.set);
  if (!invite && !flare && !knock && !alliance) return null;
  return (
    <div className="pointer-events-none absolute left-1/2 top-[88px] flex -translate-x-1/2 flex-col gap-2">
      {invite && (
        <Prompt
          icon="chat"
          title="INVITE"
          text={`${invite.fromName} invites you to join them ${invite.place}.`}
          yes="Go"
          no="Not now"
          onYes={() => game.act({ type: "invite:answer", inviteId: invite.id, accept: true })}
          onNo={() => (game.act({ type: "invite:answer", inviteId: invite.id, accept: false }), set({ invite: null }))}
        />
      )}
      {flare && (
        <Prompt
          icon="flag"
          title="SIGNAL FLARE"
          text={`${flare.fromName} needs a hand ${flare.place}.`}
          yes="Go help"
          no="Dismiss"
          onYes={() => game.act({ type: "flare:go", flareId: flare.id })}
          onNo={() => set({ flare: null })}
        />
      )}
      {knock && (
        <Prompt
          icon="door"
          title={`KNOCK AT THE ${knock.guildName.toUpperCase()} FOYER`}
          text={`${knock.fromName} would like to visit your Foyer.`}
          yes="Let them in"
          no="Decline"
          onYes={() => game.act({ type: "knock:answer", knockId: knock.id, accept: true })}
          onNo={() => game.act({ type: "knock:answer", knockId: knock.id, accept: false })}
        />
      )}
      {alliance && (
        <Prompt
          icon="flag"
          title={`ALLIANCE PROPOSAL FOR THE ${alliance.toGuild.name.toUpperCase()} GUILD`}
          text={`${alliance.fromName} of ${alliance.fromGuild.name} proposes "${alliance.name}"${alliance.label ? ` (board label: ${alliance.label})` : ""}: a shared War Room. It grants no repository access.`}
          yes="Accept"
          no="Decline"
          onYes={() => (game.act({ type: "alliance:answer", allianceId: alliance.id, accept: true }), set({ alliance: null }))}
          onNo={() => (game.act({ type: "alliance:answer", allianceId: alliance.id, accept: false }), set({ alliance: null }))}
        />
      )}
    </div>
  );
}

/* ---------------- Blood Moon Hunt banner (Requirement 14.5) ---------------- */

export function HuntBanner() {
  const hunt = useUi((s) => s.hunt);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!hunt) return;
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [hunt]);
  useEffect(() => {
    if (game.renderer) game.renderer.bloodMoon = !!hunt;
  }, [hunt]);
  if (!hunt) return null;
  const left = Math.max(0, Math.round(hunt.endsAtLocal - game.state.time));
  return (
    <div className="pointer-events-none absolute left-1/2 top-[70px] -translate-x-1/2 text-center" role="status">
      <div className="ink-text font-pixel text-[13px] text-crimson-400">
        BLOOD MOON HUNT · {hunt.guildName} · {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} LEFT
      </div>
      {hunt.leaderboard.length > 0 && (
        <div className="ink-text-sm text-[12px] text-parch-200">
          {hunt.leaderboard.map((l, k) => `${k + 1}. ${l.name} ${l.count}`).join(" · ")}
        </div>
      )}
    </div>
  );
}

/* ---------------- Hall extras: Slack link, trophy wall ---------------- */

export function HallLinks() {
  const kind = useUi((s) => s.areaKind);
  const slack = useUi((s) => s.slack);
  const areaId = useUi((s) => s.areaId);
  const set = useUi((s) => s.set);
  if (kind !== "hall") return null;
  return (
    <div className="pointer-events-auto absolute left-4 top-[150px] flex flex-col items-start gap-2">
      {slack && (
        <a className="btn btn-wood inline-flex h-10 items-center gap-2 px-3 text-[14px]" href={slack} target="_blank" rel="noreferrer" title="Open the Guild's Slack channel">
          <Icon name="chat" size={20} />
          <span className="ink-text-sm">Guild Slack ↗</span>
        </a>
      )}
      <button className="btn btn-wood inline-flex h-10 cursor-pointer items-center gap-2 px-3 text-[14px]" onClick={() => set({ panel: { kind: "leaderboard", guildId: areaId.slice(5) } })} title="The Guild's leaderboard: XP from finished work, opt-in">
        <Icon name="star" size={20} />
        <span className="ink-text-sm">Leaderboard</span>
      </button>
    </div>
  );
}

/* ---------------- Guild leaderboard (Requirement 29) ---------------- */

export function LeaderboardPanel({ guildId }: { guildId: string }) {
  const selfId = useUi((s) => s.selfId);
  const onBoard = useUi((s) => s.onLeaderboard);
  const [board, setBoard] = useState<Leaderboard | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = () => void game.request({ kind: "leaderboard", guildId }).then((b) => live && setBoard(b));
    load();
    // Rankings follow awards within seconds; re-read while the panel is open.
    const t = window.setInterval(load, 4000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, [guildId, onBoard]);
  return (
    <Modal>
      <Panel title={board ? `${board.guildName} leaderboard` : "Guild leaderboard"} onClose={close} icon="star">
        {board === undefined ? (
          <p>Reading the board…</p>
        ) : board === null ? (
          <p>Only this Guild's members can read its leaderboard, and visitors only when its Foyer is open.</p>
        ) : !board.enabled ? (
          <p>The Guildmaster turned this Guild's leaderboard off.</p>
        ) : (
          <>
            {board.entries.length === 0 ? (
              <p>Nobody has opted in yet.</p>
            ) : (
              <ol className="m-0 max-h-[50vh] list-none overflow-auto p-0 scrollbar-pixel">
                {board.entries.map((e) => (
                  <li key={e.id} className={`flex items-center gap-3 border-b border-parch-300 py-1.5 text-[15px] ${e.id === selfId ? "font-bold" : ""}`}>
                    <span className="w-8 text-right font-pixel text-[12px] text-parch-700">{e.rank}.</span>
                    <span className="flex-1">{e.name}</span>
                    <span className="font-pixel text-[12px]">{e.xp} XP</span>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-2 text-[13px] text-parch-700">XP from finished work only: Ghosts banished, Gremlins defeated, Lich damage, chests. {onBoard ? "You're on this board." : "Turn on “Show me on the Guild leaderboard” in Settings to appear here."}</p>
          </>
        )}
      </Panel>
    </Modal>
  );
}

export function TrophiesPanel() {
  const trophies = useUi((s) => s.trophies);
  const guild = useUi((s) => s.areaName);
  return (
    <Modal>
      <Panel title="Trophy wall" onClose={close} icon="star">
        <div className="mb-2 text-[14px] text-parch-700">{guild}</div>
        {trophies.length === 0 ? (
          <p>No trophies yet. Defeat a Merge Lich or finish a Blood Moon Hunt to hang the first one.</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {[...trophies].reverse().map((t, k) => (
              <li key={`${t}-${k}`} className="flex items-center gap-2 border-b border-parch-300 py-1.5 text-[15px]">
                <Icon name="star" size={18} /> {t}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </Modal>
  );
}

/* ---------------- The notice board (Requirement 12.8) ---------------- */

export function NoticesPanel() {
  const [notices, setNotices] = useState<{ id: string; guildName: string; text: string }[] | null>(null);
  useEffect(() => {
    void game.request({ kind: "notices" }).then((n) => setNotices(n ?? []));
  }, []);
  return (
    <Modal>
      <Panel title="Notice board · recent wins" onClose={close} icon="scroll">
        {!notices ? (
          <p>Reading the board…</p>
        ) : notices.length === 0 ? (
          <p>No wins pinned yet. Banish a claimed Ghost or defeat a Merge Lich and it goes up here.</p>
        ) : (
          <ul className="m-0 max-h-[50vh] list-none overflow-auto p-0 scrollbar-pixel">
            {notices.map((n) => (
              <li key={n.id} className="border-b border-parch-300 py-1.5">
                <div className="font-pixel text-[10px] text-parch-700">{n.guildName.toUpperCase()}</div>
                <div className="text-[15px]">{n.text}</div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </Modal>
  );
}

/* ---------------- Table topics (Requirement 12.4) ---------------- */

export function TopicPanel({ zoneId }: { zoneId: string }) {
  const zone = game.state.layout.zones.find((z) => z.id === zoneId);
  const [topic, setTopic] = useState(zone?.topic ?? "");
  const save = () => {
    if (topic.trim()) game.act({ type: "topic", zoneId, topic: topic.trim() });
    close();
  };
  return (
    <Modal>
      <Panel title={`${zone?.label ?? "Table"} · topic sign`} onClose={close} icon="scroll">
        <input className="mb-3 w-full border-[3px] border-ink bg-parch-50 px-2 py-1 text-[18px]" value={topic} maxLength={40} onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} autoFocus aria-label="Topic" />
        <div className="flex gap-2">
          <Btn tone="moss" className="flex-1" onClick={save}>
            Change the sign
          </Btn>
          <Btn className="flex-1" onClick={close}>
            Cancel
          </Btn>
        </div>
      </Panel>
    </Modal>
  );
}

/** While seated: the Table's topic and a way to change it. */
export function SeatBar() {
  const panel = useUi((s) => s.panel);
  const channel = useUi((s) => s.channel);
  useUi((s) => s.topicTick);
  const zoneId = channel.startsWith("#table-") || channel === "#feast" ? channel.slice(1) : "";
  const zone = zoneId ? game.state.layout.zones.find((z) => z.id === zoneId && z.kind === "table") : undefined;
  if (!zone || panel) return null;
  return (
    <div className="pointer-events-auto absolute bottom-[26%] left-1/2 flex -translate-x-1/2 items-center gap-3 bg-ink/80 px-3 py-1.5 shadow-[0_0_0_2px_#1a1220]">
      <span className="ink-text-sm text-[14px] text-parch-100">
        {zone.label} · <b>{zone.topic ?? "open"}</b>
      </span>
      <button className="cursor-pointer border-0 bg-transparent font-pixel text-[11px] text-glint underline" onClick={() => useUi.getState().set({ panel: { kind: "topic", zoneId: zone.id } })}>
        change topic
      </button>
      <button className="cursor-pointer border-0 bg-transparent font-pixel text-[11px] text-parch-300 underline" onClick={() => game.act({ type: "stand" })}>
        stand up
      </button>
    </div>
  );
}

/* ---------------- Settings: presence and Guildmaster tools ---------------- */

/** Presence settings the Server enforces (Sealed Chamber, location, status line). */
export function PresenceSettings() {
  const sealed = useUi((s) => s.sealed);
  const onBoard = useUi((s) => s.onLeaderboard);
  const [status, setStatus] = useState("");
  return (
    <div className="mb-3">
      <Label>Presence</Label>
      <label className="mb-2 mt-1 flex cursor-pointer items-center gap-3 bg-parch-50 px-2 py-2">
        <input type="checkbox" checked={onBoard} onChange={(e) => game.act({ type: "settings", leaderboard: e.target.checked })} className="h-5 w-5 accent-crimson-500" />
        <div className="flex-1">
          <div className="text-[16px] font-semibold">Show me on the Guild leaderboard</div>
          <div className="text-[13px] text-parch-700">Ranks XP from finished work only. Never time online or activity.</div>
        </div>
      </label>
      <label className="mb-2 mt-1 flex cursor-pointer items-center gap-3 bg-parch-50 px-2 py-2">
        <input type="checkbox" checked={sealed} onChange={(e) => game.act({ type: "settings", sealed: e.target.checked })} className="h-5 w-5 accent-crimson-500" />
        <div className="flex-1">
          <div className="text-[16px] font-semibold">Sealed Chamber</div>
          <div className="text-[13px] text-parch-700">Focus mode: no encounters, invites, or Signal Flares reach you.</div>
        </div>
      </label>
      <div className="flex gap-2">
        <input className="flex-1 border-[3px] border-ink bg-parch-50 px-2 py-1 text-[15px]" placeholder="Status line, e.g. Pairing on the lich" maxLength={80} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status line" />
        <Btn onClick={() => game.act({ type: "settings", status: status.trim() })}>Set</Btn>
      </div>
    </div>
  );
}

export function GuildmasterSettings() {
  const gm = useUi((s) => s.guildmasterOf);
  const realmId = useUi((s) => s.realmId);
  const guildName = useUi((s) => s.guildName);
  const me = useUi((s) => s.me);
  const [minutes, setMinutes] = useState(30);
  const [saved, setSaved] = useState("");
  const guild = gm[0];
  const current = useUi((s) => s.guildSettings);
  const [foyer, setFoyer] = useState<"open" | "knock" | "hidden">(current?.foyer ?? "open");
  const [labels, setLabels] = useState((current?.openLabels ?? ["good first issue", "help wanted"]).join(", "));
  const [slack, setSlack] = useState(current?.slack ?? "");
  const [board, setBoard] = useState(current?.leaderboard ?? true);
  if (!guild) return null;
  const real = realmId !== "demo";
  const save = async () => {
    const url = serverUrl();
    const token = sessionToken();
    if (!url || !token) return;
    const res = await fetch(`${url}/api/guilds/${encodeURIComponent(guild)}/settings`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ realm: realmId, foyer, openLabels: labels.split(",").map((l) => l.trim()).filter(Boolean), slackUrl: slack.trim(), leaderboard: board }),
    });
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    setSaved(res.ok ? "Saved. Changes reach everyone in a moment." : (body?.error?.message ?? "Couldn't save."));
  };
  return (
    <div className="mb-3">
      <Label>Guildmaster · {guildName}</Label>
      <div className="mt-1 flex items-center gap-2 bg-parch-50 px-2 py-2">
        <div className="flex-1 text-[15px] font-semibold">Blood Moon Hunt</div>
        <select className="border-2 border-ink bg-parch-50 px-1 text-[14px]" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Hunt length">
          {[15, 30, 60, 120].map((m) => (
            <option key={m} value={m}>
              {m} min
            </option>
          ))}
        </select>
        <Btn tone="crimson" onClick={() => (game.act({ type: "hunt:start", minutes }), close())}>
          Start
        </Btn>
        <Btn onClick={() => game.act({ type: "hunt:end" })}>End</Btn>
      </div>
      {real && me && (
        <div className="mt-2 flex flex-col gap-2 bg-parch-50 px-2 py-2 text-[14px]">
          <label className="flex items-center gap-2">
            Foyer
            <select className="border-2 border-ink bg-parch-50 px-1" value={foyer} onChange={(e) => setFoyer(e.target.value as typeof foyer)}>
              <option value="open">Open to visitors</option>
              <option value="knock">Knock first</option>
              <option value="hidden">Hidden</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            Forest labels
            <input className="flex-1 border-2 border-ink bg-parch-50 px-1" value={labels} onChange={(e) => setLabels(e.target.value)} />
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={board} onChange={(e) => setBoard(e.target.checked)} className="h-4 w-4 accent-crimson-500" />
            Guild leaderboard on (members opt in themselves)
          </label>
          <label className="flex items-center gap-2">
            Slack link
            <input className="flex-1 border-2 border-ink bg-parch-50 px-1" placeholder="https://team.slack.com/archives/…" value={slack} onChange={(e) => setSlack(e.target.value)} />
          </label>
          <div className="flex items-center gap-2">
            <Btn tone="moss" onClick={() => void save()}>
              Save Guild settings
            </Btn>
            <span className="text-[13px] text-parch-700">{saved}</span>
          </div>
        </div>
      )}
    </div>
  );
}
