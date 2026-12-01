import { CLASS_LABEL, DEMO_STEPS, formatHour, type Card, type Directory, type PoolItem } from "@reporealm/shared";
import { useEffect, useRef, useState } from "react";
import { formatBusyUntil } from "../calendar/busy.ts";
import { lookFor } from "../forge/characters.ts";
import { game } from "../game/Game.ts";
import { useUi, type ClockMode } from "../store/ui.ts";
import type { Entity } from "../world/model.ts";
import { CalendarSettings } from "./Almanac.tsx";
import { portraitUrl } from "./art.ts";
import { Btn, Icon, Kbd, Label, Panel } from "./Pixel.tsx";
import { GuildmasterSettings, PresenceSettings } from "./Social.tsx";
import { VoiceSettings } from "./Voice.tsx";
import { LatestChangeButton, PrFiles } from "./Diff.tsx";

export const close = () => {
  useUi.getState().set({ panel: null });
  game.state.highlight = undefined;
};

/**
 * A GitHub link the client can build correctly. Entities carry only the repository's short
 * name (no owner, no default branch), so a link is built only for the Demo_Realm's pretend
 * organization; a real Realm uses the issue or PR `url` the server sent, or shows no link.
 */
function gh(repo: string, path: string, url?: string): string | undefined {
  if (url) return url.startsWith("https://") ? url : undefined;
  return useUi.getState().realmId === "demo" ? `https://github.com/hollowmere-inc/${repo}/${path}` : undefined;
}

function localTime(tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date());
  } catch {
    return "--:--";
  }
}

/** "In a meeting until <time>" in the viewer's time zone, gone once it passes (Requirement 36.5). */
function BusyLine({ until, self }: { until: number; self: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const ms = until - Date.now();
    if (ms <= 0) return;
    const t = window.setTimeout(() => setNow(Date.now()), Math.min(ms + 100, 2 ** 31 - 1));
    return () => window.clearTimeout(t);
  }, [until, now]);
  if (until <= now) return null;
  return (
    <div className="mt-1 inline-flex items-center gap-1 border-2 border-ink bg-parch-200 px-2 py-0.5 text-[13px] font-semibold" title={`Your time. Shared from ${self ? "your" : "their"} calendar: only being busy and until when, never the event.`}>
      <Icon name="calendar" size={16} /> In a meeting until {formatBusyUntil(until)}
    </div>
  );
}

export function Modal({ children, wide = false, width }: { children: React.ReactNode; wide?: boolean; /** A CSS width, for panels wider than `wide`. */ width?: string }) {
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-ink/35" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={width ? undefined : wide ? "w-[min(760px,92vw)]" : "w-[min(480px,92vw)]"} style={width ? { width } : undefined}>
        {children}
      </div>
    </div>
  );
}

/* ---------------- Inspect ---------------- */

export function InspectPanel({ id }: { id: string }) {
  const claimed = useUi((s) => s.claimed);
  const [, force] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => force((n) => n + 1), 400);
    return () => window.clearInterval(t);
  }, []);
  const e = game.entity(id) as Entity | undefined;
  if (!e) {
    return (
      <Modal>
        <Panel title="Gone" onClose={close} icon="ghost">
          <p className="text-[15px]">This enemy is no longer here: its test passed or its issue closed.</p>
        </Panel>
      </Modal>
    );
  }
  void claimed;
  if (e.kind === "ghost") {
    const [file, ...rest] = e.testId.split(" > ");
    const mine = e.claimant === useUi.getState().selfId;
    return (
      <Modal>
        <Panel title="Ghost · failing test" onClose={close} icon="ghost">
          <Label>Test</Label>
          <div className="mb-2 break-all text-[15px] font-semibold">{file}</div>
          <div className="mb-3 text-[15px]">› {rest.join(" › ")}</div>
          <Label>Failure</Label>
          <pre className="mb-3 whitespace-pre-wrap bg-wood-900 px-3 py-2 font-pixel text-[11px] leading-relaxed text-warn">{e.message}</pre>
          <div className="mb-3 text-[13px] text-parch-700">
            Room <b>{e.room || "/"}</b> · {e.claimant ? (mine ? "claimed by you" : "claimed by a teammate") : "unclaimed"}
          </div>
          <div className="flex flex-wrap gap-2">
            {mine ? (
              <Btn onClick={() => game.act({ type: "release", id: e.id })}>Release</Btn>
            ) : (
              <Btn tone="crimson" onClick={() => game.act({ type: "claim", id: e.id })} disabled={!!e.claimant}>
                Claim
              </Btn>
            )}
            <Btn tone="spirit" onClick={() => (game.act({ type: "summon", ghostId: e.id }), close())}>
              Summon Familiar
            </Btn>
            <LatestChangeButton repo={e.repo} path={e.testFile} onDone={close} />
            {gh(e.repo, `blob/main/${e.testFile}`) && (
              <a className="btn btn-wood inline-flex h-10 items-center text-[15px]" href={gh(e.repo, `blob/main/${e.testFile}`)} target="_blank" rel="noreferrer">
                <span className="ink-text-sm">GitHub ↗</span>
              </a>
            )}
          </div>
          <p className="mt-3 text-[12px] text-parch-700">Only a real passing test run banishes a Ghost. Familiars and MCP calls can't.</p>
        </Panel>
      </Modal>
    );
  }
  if (e.kind === "gremlin") {
    const mine = e.claimant === useUi.getState().selfId;
    return (
      <Modal>
        <Panel title={`Gremlin · issue #${e.number}`} onClose={close} icon="gremlin">
          <div className="mb-2 text-[18px] font-semibold">{e.title}</div>
          <div className="mb-3 flex flex-wrap gap-1">
            {e.labels.map((l) => (
              <span key={l} className="border-2 border-ink bg-parch-200 px-1.5 font-pixel text-[10px]">
                {l}
              </span>
            ))}
          </div>
          <div className="mb-3 text-[13px] text-parch-700">
            {e.repo} · Room <b>{e.room || "/"}</b> · {e.claimant ? (mine ? "claimed by you" : "claimed") : "unclaimed"}
          </div>
          <div className="flex flex-wrap gap-2">
            {mine ? <Btn onClick={() => game.act({ type: "release", id: e.id })}>Release</Btn> : <Btn tone="crimson" onClick={() => game.act({ type: "claim", id: e.id })} disabled={!!e.claimant}>Claim</Btn>}
            <SummonButton id={e.id} close={close} />
            {gh(e.repo, `issues/${e.number}`, e.url) && (
              <a className="btn btn-wood inline-flex h-10 items-center text-[15px]" href={gh(e.repo, `issues/${e.number}`, e.url)} target="_blank" rel="noreferrer">
                <span className="ink-text-sm">Open issue ↗</span>
              </a>
            )}
          </div>
          <p className="mt-3 text-[12px] text-parch-700">The Gremlin leaves when the issue is closed on GitHub. RepoRealm never writes to GitHub.</p>
        </Panel>
      </Modal>
    );
  }
  if (e.kind === "lich") {
    return (
      <Modal>
        <Panel title={`Merge Lich · PR #${e.pr}`} onClose={close} icon="lich">
          <div className="mb-2 text-[18px] font-semibold">{e.title}</div>
          <div className="mb-1 flex items-center gap-2">
            <div className="h-4 flex-1 border-2 border-ink bg-[#3a1a3a]">
              <div className="h-full bg-lich" style={{ width: `${(e.hp / Math.max(1, e.maxHp)) * 100}%` }} />
            </div>
            <span className="font-pixel text-[12px]">
              {e.hp}/{e.maxHp} HP
            </span>
          </div>
          <Label>Failing tests ({e.failing.length})</Label>
          <ul className="mb-3 mt-1 max-h-40 list-none overflow-auto p-0 text-[13px] scrollbar-pixel">
            {e.failing.map((t) => (
              <li key={t} className="border-b border-parch-300 py-1">
                {t.split(" > ").slice(1).join(" › ")} <span className="text-parch-700">· {t.split(" > ")[0]}</span>
              </li>
            ))}
          </ul>
          <PrFiles repo={e.repo} pr={e.pr} onDone={close} />
          <div className="flex flex-wrap gap-2">
            {useUi.getState().realmId === "demo" && (
              <Btn tone="crimson" onClick={() => game.act({ type: "demo", step: 3 })}>
                Push a fix (demo)
              </Btn>
            )}
            <SummonButton id={e.id} close={close} />
            {gh(e.repo, `pull/${e.pr}`, e.url) && (
              <a className="btn btn-wood inline-flex h-10 items-center text-[15px]" href={gh(e.repo, `pull/${e.pr}`, e.url)} target="_blank" rel="noreferrer">
                <span className="ink-text-sm">Open PR ↗</span>
              </a>
            )}
          </div>
          <p className="mt-3 text-[12px] text-parch-700">The Lich seals the main-branch Vault. Its HP is the PR's failing test count; each test that starts passing deals 1 damage.</p>
        </Panel>
      </Modal>
    );
  }
  if (e.kind === "spike") {
    return (
      <Modal>
        <Panel title="Spike trap · lint errors" onClose={close} icon="spike">
          <div className="mb-2 break-all text-[16px] font-semibold">{e.file}</div>
          <div className="mb-3 text-[14px]">
            {e.errors} lint error{e.errors === 1 ? "" : "s"}. Walking over the trap costs HP.
          </div>
          <code className="mb-3 block bg-wood-900 px-3 py-2 font-pixel text-[11px] text-parch-100">pnpm rr lint {e.file}</code>
          <p className="text-[12px] text-parch-700">Fix and save the file; the save hook runs the linter and the spikes retract.</p>
        </Panel>
      </Modal>
    );
  }
  if (e.kind === "creature") return <CreatureCard id={e.id} />;
  return null;
}

/** Gremlins and Merge_Liches can be summoned against only by a real Familiar (`rr familiar`). */
function SummonButton({ id, close }: { id: string; close: () => void }) {
  if (useUi.getState().realmId === "demo") return null;
  return (
    <Btn tone="spirit" onClick={() => (game.act({ type: "summon", ghostId: id }), close())}>
      Summon Familiar
    </Btn>
  );
}

function CreatureCard({ id }: { id: string }) {
  const e = game.entity(id);
  if (!e || e.kind !== "creature") return null;
  const vanquish = () => {
    game.act({ type: "vanquish", itemKey: e.itemKey });
    close();
  };
  return (
    <Modal>
      <Panel title={`A ${e.size === "S" ? "small" : e.size === "M" ? "medium" : "large"} creature appears!`} onClose={close} icon="creature">
        <div className="mb-2 text-[18px] font-semibold">{e.title}</div>
        <div className="mb-3 text-[13px] text-parch-700">
          {e.repo} · size {e.size} · {e.source === "ghost" ? "an unclaimed failing test" : "opened up to anyone by its Guild"}
        </div>
        <div className="flex gap-2">
          <Btn tone="crimson" onClick={vanquish}>
            Vanquish (claim)
          </Btn>
          <Btn onClick={close}>Flee</Btn>
        </div>
      </Panel>
    </Modal>
  );
}

/* ---------------- Adventurer Card ---------------- */

/** Ask the host for data when a panel opens; `null` while loading or if refused. */
function useRequest<T>(load: () => Promise<T | null>, deps: unknown[]): [T | null, boolean, () => void] {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    load().then((d) => {
      if (!live) return;
      setData(d);
      setLoading(false);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return [data, loading, () => setN((x) => x + 1)];
}

export function CardPanel({ personId }: { personId: string }) {
  const selfId = useUi((s) => s.selfId);
  const xp = useUi((s) => s.xp);
  const id = personId === "you" ? selfId : personId;
  const [card, loading] = useRequest<Card>(() => game.request({ kind: "card", id }), [id]);
  if (loading) {
    return (
      <Modal>
        <Panel title="Adventurer Card" onClose={close} icon="card">
          <p className="text-[15px]">Reading the card…</p>
        </Panel>
      </Modal>
    );
  }
  if (!card) {
    return (
      <Modal>
        <Panel title="Adventurer Card" onClose={close} icon="card">
          <p className="text-[15px]">This adventurer has wandered off.</p>
        </Panel>
      </Modal>
    );
  }
  const self = card.isSelf;
  return (
    <Modal>
      <Panel title={self ? "Your Adventurer Card" : "Adventurer Card"} onClose={close} icon="card">
        <div className="flex gap-4">
          <div className="frame frame-wood shrink-0 p-0" style={{ borderWidth: "calc(5 * var(--px))" }}>
            <img src={portraitUrl(card.id, lookFor(card.appearance))} alt="" className="pixel block" style={{ width: "calc(24 * var(--px) * 1.6)", height: "calc(24 * var(--px) * 1.6)" }} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[22px] font-bold leading-tight">{card.name}</div>
            <div className="text-[15px] text-parch-700">
              {CLASS_LABEL[card.cls]} · {card.guildName} Guild{card.guildmaster ? " · Guildmaster" : ""}
            </div>
            <div className="text-[14px] text-parch-700">Local time {localTime(card.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)}</div>
            <div className="mt-1 text-[14px] italic">"{card.status}"</div>
            {card.busyUntil !== undefined && <BusyLine until={card.busyUntil} self={self} />}
            {card.buff?.kind === "loot" && (
              <div className="mt-1 inline-flex items-center gap-1 border-2 border-ink bg-[#ffd870] px-2 py-0.5 text-[13px] font-semibold" title="A green commit on the default branch: spike traps can't hurt while it lasts">
                <Icon name="star" size={16} /> Loot Buff · {card.buff.minutesLeft} min left
              </div>
            )}
          </div>
        </div>
        <div className="mt-3">
          <Label>Current quest</Label>
          <div className="mt-1 border-2 border-parch-500 bg-parch-50 px-2 py-1.5 text-[14px]">{card.quest}</div>
        </div>
        <div className="mt-3">
          <Label>Trophies</Label>
          <div className="mt-1 text-[14px]">{card.trophies.join(" · ") || "None yet"}</div>
          {self && <div className="mt-1 text-[13px] text-parch-700">{xp} XP, earned only from finished work.</div>}
        </div>
        {!self && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Btn onClick={() => game.emote("wave")}>Wave</Btn>
            <Btn tone="crimson" onClick={() => (game.act({ type: "highfive", id: card.id }), close())}>
              High-five
            </Btn>
            <Btn onClick={() => (game.act({ type: "invite", id: card.id }), close())}>Invite here</Btn>
            {(() => {
              // Streaming a terminal (Requirement 32): watch it from here too.
              const e = game.entity(card.id);
              const live = e && (e.kind === "player" || e.kind === "npc") ? e.live : undefined;
              return live ? (
                <Btn tone="spirit" onClick={() => (game.act({ type: "stream:watch", streamId: live }), close())}>
                  Watch stream
                </Btn>
              ) : null;
            })()}
          </div>
        )}
      </Panel>
    </Modal>
  );
}

/* ---------------- Waystone Directory ---------------- */

/** A Guildmaster's proposal of a manual Alliance (Requirement 31.1): a name and an optional issue label. */
function ProposeAllianceForm({ guildName, onSend, onCancel }: { guildName: string; onSend: (name: string, label: string) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const ok = name.trim().length > 0;
  const field = "w-full border-[3px] border-ink bg-parch-50 px-2 py-1.5 font-ui text-[15px] text-ink outline-none placeholder:text-parch-500 focus:border-gold-500";
  return (
    <form
      className="-mt-1 mb-2 bg-parch-100 px-2 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSend(name.trim(), label.trim());
      }}
    >
      <div className="mb-1 text-[13px] text-parch-700">A shared War Room with the {guildName} Guild. Their Guildmasters have 7 days to accept. It never grants access to anyone's Crypts.</div>
      <div className="flex flex-wrap gap-2">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Alliance name" aria-label="Alliance name" className={`${field} min-w-[180px] flex-[2]`} />
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={50} placeholder="Issue label (optional)" aria-label="Issue label for the War Room's Bounty Board" className={`${field} min-w-[150px] flex-1`} />
        <Btn tone="crimson" disabled={!ok}>
          Send proposal
        </Btn>
        <Btn type="button" onClick={onCancel}>
          Cancel
        </Btn>
      </div>
    </form>
  );
}

export function DirectoryPanel() {
  const [q, setQ] = useState("");
  const [dir, , reload] = useRequest<Directory>(() => game.request({ kind: "directory", q }), [q]);
  const [proposeTo, setProposeTo] = useState<string | null>(null);
  const [dissolving, setDissolving] = useState<string | null>(null);
  const travel = (to: { kind: "hall" | "tavern" | "warroom"; id: string }, visitor?: boolean) => {
    close();
    game.act({ type: "travel", to, visitor });
  };
  const later = () => window.setTimeout(reload, 400);
  return (
    <Modal wide>
      <Panel title="Waystone Directory" onClose={close} icon="waystone">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Guilds and people…" className="mb-3 w-full border-[3px] border-ink bg-parch-50 px-3 py-2 font-ui text-[16px] text-ink outline-none placeholder:text-parch-500 focus:border-gold-500" aria-label="Search the Waystone Directory" />
        <div className="max-h-[52vh] overflow-auto pr-1 scrollbar-pixel">
          {!dir && <div className="px-2 py-3 text-[14px]">Consulting the Waystone…</div>}
          {!!dir?.warRooms?.length && <Label>Your War Rooms</Label>}
          {dir?.warRooms?.map((w) => (
            <div key={w.id} className="mb-2 flex items-center gap-3 bg-parch-50 px-2 py-2">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center border-[3px] border-ink bg-[#3a2416]">
                <Icon name="flag" size={24} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[17px] font-semibold">{w.name} War Room</div>
                <div className="text-[13px] text-parch-700">
                  {w.guilds.map((g) => (g.name ? `${g.name} Guild` : "a hidden Guild")).join(" + ")} · {w.online} here · {w.label ? `board: issues labelled "${w.label}"` : "board: both Guilds' open labels"}
                </div>
              </div>
              {w.canDissolve &&
                (dissolving === w.id ? (
                  <Btn onClick={() => (game.act({ type: "alliance:dissolve", allianceId: w.id }), setDissolving(null), later())}>Really dissolve?</Btn>
                ) : (
                  <Btn onClick={() => setDissolving(w.id)} title="Close the War Room for both Guilds">
                    Dissolve
                  </Btn>
                ))}
              <Btn tone="crimson" onClick={() => travel({ kind: "warroom", id: w.id })}>
                Travel
              </Btn>
            </div>
          ))}
          {!!dir?.warRooms?.length && <Label>Guilds</Label>}
          {dir?.guilds.map((g) => (
            <div key={g.id}>
            <div className="mb-2 flex items-center gap-3 bg-parch-50 px-2 py-2">
              <div className="h-10 w-10 shrink-0 border-[3px] border-ink" style={{ background: g.color }} />
              <div className="min-w-0 flex-1">
                <div className="text-[17px] font-semibold">
                  {g.name} Guild {g.mine && <span className="text-parch-700">· your Hall</span>}
                  {g.ally && <span className="text-ok"> · ally</span>}
                </div>
                <div className="text-[13px] text-parch-700">
                  {g.online} online · {g.liches} {g.liches === 1 ? "lich" : "liches"} · {g.trophies} trophies · {g.mine ? "full access" : g.foyer === "open" ? "Foyer open" : "knock to enter"}
                </div>
              </div>
              {g.mine ? (
                <Btn tone="crimson" onClick={() => travel({ kind: "hall", id: "home" })}>
                  Travel
                </Btn>
              ) : g.foyer === "open" ? (
                <Btn tone="crimson" onClick={() => travel({ kind: "hall", id: g.id }, true)}>
                  Visit Foyer
                </Btn>
              ) : (
                <Btn onClick={() => travel({ kind: "hall", id: g.id }, true)}>Knock</Btn>
              )}
              {g.canPropose && (
                <Btn onClick={() => setProposeTo(proposeTo === g.id ? null : g.id)} aria-expanded={proposeTo === g.id} title="Propose a manual Alliance with a shared War Room">
                  Propose Alliance
                </Btn>
              )}
            </div>
            {proposeTo === g.id && <ProposeAllianceForm guildName={g.name} onSend={(name, label) => (game.act({ type: "alliance:propose", guildId: g.id, name, ...(label ? { label } : {}) }), setProposeTo(null), later())} onCancel={() => setProposeTo(null)} />}
            </div>
          ))}
          {dir?.people.map((p) => (
            <div key={p.id} className="mb-2 flex items-center gap-3 bg-parch-50 px-2 py-1.5">
              <img src={portraitUrl(p.id, lookFor(p.appearance))} alt="" className="pixel h-10 w-10 border-[3px] border-ink" />
              <div className="min-w-0 flex-1">
                <div className="text-[16px] font-semibold">
                  {p.name} {p.isPlayer && <span className="font-pixel text-[10px] text-ok">· ONLINE PLAYER</span>}
                </div>
                <div className="text-[13px] text-parch-700">
                  {CLASS_LABEL[p.cls]} · {p.guildName} · {p.place}
                </div>
              </div>
              <Btn onClick={() => useUi.getState().set({ panel: { kind: "card", personId: p.id } })}>Card</Btn>
            </div>
          ))}
          {dir && (
            <div className="mb-1 flex items-center gap-3 bg-parch-50 px-2 py-2">
              <div className="h-10 w-10 shrink-0 border-[3px] border-ink bg-crimson-500" />
              <div className="flex-1">
                <div className="text-[17px] font-semibold">The Haunted Tavern</div>
                <div className="text-[13px] text-parch-700">Everyone walks in through the one door in their Guild Hall.</div>
              </div>
              <Btn onClick={() => (close(), game.act({ type: "demo", step: 5 }))}>Go to the door</Btn>
            </div>
          )}
        </div>
        <p className="mt-2 text-[12px] text-parch-700">Hidden Guilds don't appear here. Visiting a Foyer never grants access to a Guild's Crypts.</p>
      </Panel>
    </Modal>
  );
}

/* ---------------- Bounty Board ---------------- */

export function BountyPanel() {
  const dice = useUi((s) => s.dice);
  const guildName = useUi((s) => s.guildName);
  const warRoom = useUi((s) => (s.areaKind === "warroom" ? s.warRoom : null));
  const [size, setSize] = useState<"any" | "S" | "M" | "L">("any");
  const [rolling, setRolling] = useState(false);
  const [pool, , reload] = useRequest<PoolItem[]>(() => game.request({ kind: "board" }), []);
  const items = pool ?? [];
  const filtered = items.filter((p) => size === "any" || p.size === size);
  const roll = () => {
    if (filtered.length === 0) return;
    setRolling(true);
    useUi.getState().set({ dice: null });
    // The host picks at random; the little wait is just for the dice animation.
    const picked = game.request({ kind: "dice", size: size === "any" ? undefined : size });
    window.setTimeout(async () => {
      const r = await picked;
      setRolling(false);
      if (!r) {
        useUi.getState().toast("The dice found nothing to pick. The board is clear!", "dice");
        return;
      }
      useUi.getState().set({ dice: { itemKey: r.itemKey, title: r.title, repo: r.repo, size: r.size, source: r.source, ref: r.ref } });
      const cid = `creature:${r.itemKey}`;
      if (game.entity(cid)) game.state.highlight = cid;
      useUi.getState().toast(`The dice chose: ${r.title}`, "dice");
    }, 900);
  };
  const accept = () => {
    if (!dice) return;
    game.act({ type: "vanquish", itemKey: dice.itemKey });
    useUi.getState().set({ dice: null });
    window.setTimeout(reload, 150);
  };
  return (
    <Modal wide>
      <Panel style="wood" title="Bounty Board" onClose={close} icon="bounty">
        <div className="mb-3 text-[14px] text-parch-100">
          {warRoom
            ? `The ${warRoom.name} War Room's board: open issues ${warRoom.label ? `labelled "${warRoom.label}"` : "with either Guild's open labels"} in both allied Guilds' Crypts. Only from Crypts you can read.`
            : `Small bugs the ${guildName || "your"} Guild opened up to anyone, plus unclaimed Ghosts. Only from Crypts you can read.`}
        </div>
        <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.slice(0, 6).map((p, k) => (
            <div key={p.itemKey} className="frame frame-parchment min-h-[120px] p-0 text-[14px]" style={{ borderWidth: "calc(5 * var(--px))", transform: `rotate(${[-1.5, 1, -0.6, 1.4, -1, 0.6][k % 6]}deg)` }}>
              <div className="font-pixel text-[10px] text-parch-700">
                {p.size} · {p.source === "ghost" ? "GHOST" : p.labels.filter((l) => !l.startsWith("size:")).join(", ")}
              </div>
              <div className="mt-1 font-semibold leading-tight">{p.title}</div>
              <div className="mt-1 text-[12px] text-parch-700">{p.repo}</div>
            </div>
          ))}
          {pool && items.length === 0 && <div className="col-span-3 text-parch-100">The board is empty. Nice work.</div>}
          {!pool && <div className="col-span-3 text-parch-100">Reading the board…</div>}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t-[3px] border-wood-900 pt-3">
          <span className="ink-text-sm text-[15px]">Size</span>
          {(["any", "S", "M", "L"] as const).map((s) => (
            <Btn key={s} tone={size === s ? "crimson" : "wood"} onClick={() => setSize(s)} aria-pressed={size === s}>
              {s === "any" ? "Any" : s}
            </Btn>
          ))}
          <div className="flex-1" />
          <Btn tone="crimson" className="!h-14 text-[22px]" onClick={roll} disabled={rolling || filtered.length === 0}>
            <span className={rolling ? "bob inline-block" : "inline-block"}>🎲</span> {rolling ? "Rolling…" : "Roll the Dice"}
          </Btn>
        </div>
        {dice && (
          <div className="frame frame-parchment mt-3 flex items-center gap-3 p-0">
            <Icon name="dice" size={28} />
            <div className="flex-1">
              <div className="font-pixel text-[10px] text-parch-700">THE DICE CHOSE · SIZE {dice.size}</div>
              <div className="text-[17px] font-semibold">{dice.title}</div>
            </div>
            <Btn tone="crimson" onClick={accept}>
              Accept quest
            </Btn>
            <Btn onClick={roll}>Reroll</Btn>
          </div>
        )}
      </Panel>
    </Modal>
  );
}

/* ---------------- Settings and emotes ---------------- */

export function SettingsPanel() {
  const extra = (
    <>
      <PresenceSettings />
      <GuildmasterSettings />
    </>
  );
  const s = useUi((st) => st.settings);
  const set = useUi((st) => st.setSettings);
  type Toggle = "reducedEffects" | "encounters" | "shareLocation" | "names" | "guide";
  const row = (label: string, desc: string, key: Toggle) => (
    <label className="mb-2 flex cursor-pointer items-center gap-3 bg-parch-50 px-2 py-2">
      <input type="checkbox" checked={s[key]} onChange={(e) => set({ [key]: e.target.checked })} className="h-5 w-5 accent-crimson-500" />
      <div className="flex-1">
        <div className="text-[16px] font-semibold">{label}</div>
        <div className="text-[13px] text-parch-700">{desc}</div>
      </div>
    </label>
  );
  const clocks: { id: ClockMode; label: string; desc: string }[] = [
    { id: "local", label: "Follow my clock", desc: "Your windows show your own local time." },
    { id: "cycle", label: "Fast cycle", desc: "A whole day every 4 minutes. Watch the candles light at dusk." },
    { id: "fixed", label: "Pick an hour", desc: "Hold the world at one time of day." },
  ];
  return (
    <Modal>
      <Panel title="Settings" onClose={close} icon="gear">
        <div className="max-h-[72vh] overflow-auto pr-1 scrollbar-pixel">
        {extra}
        <CalendarSettings />
        <Label>Sound</Label>
        <div className="mb-3 mt-1 flex flex-col gap-1" role="group" aria-label="Sound">
          {(
            [
              { key: "musicVolume", label: "Music" },
              { key: "effectsVolume", label: "Effects" },
            ] as const
          ).map((v) => (
            <label key={v.key} className="flex items-center gap-3 bg-parch-50 px-2 py-2">
              <span className="w-16 text-[15px] font-semibold">{v.label}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={s[v.key]}
                onChange={(e) => set({ [v.key]: Number(e.target.value) })}
                disabled={s.muted}
                className="flex-1 accent-crimson-500 disabled:opacity-50"
                aria-label={`${v.label} volume`}
                aria-valuetext={`${Math.round(s[v.key] * 100)}%`}
              />
              <span className="w-10 text-right font-pixel text-[13px]">{Math.round(s[v.key] * 100)}%</span>
            </label>
          ))}
          <label className="flex cursor-pointer items-center gap-3 bg-parch-50 px-2 py-2">
            <input type="checkbox" checked={s.muted} onChange={(e) => set({ muted: e.target.checked })} className="h-5 w-5 accent-crimson-500" />
            <div className="flex-1">
              <div className="text-[16px] font-semibold">Mute</div>
              <div className="text-[13px] text-parch-700">Silence music and effects. Sound starts after your first click or key press.</div>
            </div>
          </label>
        </div>
        <VoiceSettings />
        <Label>Time of day</Label>
        <div className="mb-3 mt-1 flex flex-col gap-1" role="radiogroup" aria-label="Time of day">
          {clocks.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-center gap-3 bg-parch-50 px-2 py-1.5">
              <input type="radio" name="clock" checked={s.clock === c.id} onChange={() => set({ clock: c.id })} className="h-4 w-4 accent-crimson-500" />
              <div className="flex-1">
                <div className="text-[15px] font-semibold">{c.label}</div>
                <div className="text-[12px] text-parch-700">{c.desc}</div>
              </div>
            </label>
          ))}
          {s.clock === "fixed" && (
            <div className="flex items-center gap-3 bg-parch-50 px-2 py-2">
              <input type="range" min={0} max={23.75} step={0.25} value={s.fixedHour} onChange={(e) => set({ fixedHour: Number(e.target.value) })} className="flex-1 accent-crimson-500" aria-label="Hour of the day" />
              <span className="w-16 text-right font-pixel text-[13px]">{formatHour(s.fixedHour)}</span>
            </div>
          )}
        </div>
        {row("Reduced effects", "Turns off glow, fog, particles, and flyers.", "reducedEffects")}
        {row("Encounters", "Let people you bump into in the Tavern say hello.", "encounters")}
        {row("Share my location", "Show which Area you're in on your card. No history is ever stored.", "shareLocation")}
        {row("Name tags", "Show names above characters.", "names")}
        {row("Demo guide", "Show the judges' step-by-step demo panel.", "guide")}
        <div className="mt-2 text-[13px] text-parch-700">
          Keys: <Kbd>WASD</Kbd> move · <Kbd>E</Kbd> interact · <Kbd>T</Kbd> Waystone · <Kbd>B</Kbd> Bounty · <Kbd>F</Kbd> Familiar · <Kbd>C</Kbd> card · <Kbd>K</Kbd> Almanac · <Kbd>V</Kbd> voice · <Kbd>Enter</Kbd> chat · <Kbd>+</Kbd>/<Kbd>−</Kbd> zoom
        </div>
        </div>
      </Panel>
    </Modal>
  );
}

export function EmotePanel() {
  const run = (k: "wave" | "cheer" | "dance" | "highfive") => {
    game.emote(k);
    close();
  };
  return (
    <div className="pointer-events-auto absolute bottom-24 right-4">
      <Panel style="wood" title="Emotes" onClose={close} icon="emote">
        <div className="grid grid-cols-2 gap-2">
          <Btn onClick={() => run("wave")} hint="1">
            👋 Wave
          </Btn>
          <Btn onClick={() => run("cheer")} hint="2">
            🎉 Cheer
          </Btn>
          <Btn onClick={() => run("dance")} hint="3">
            💃 Dance
          </Btn>
          <Btn tone="crimson" onClick={() => run("highfive")} hint="4">
            ✋ High-five
          </Btn>
          <Btn className="col-span-2" onClick={() => (game.act({ type: "flare" }), close())} title="Ask your Guild for help: they can teleport beside you">
            🔥 Signal Flare
          </Btn>
        </div>
      </Panel>
    </div>
  );
}

/* ---------------- Prompts in the world ---------------- */

function decide(requestId: string, allow: boolean): void {
  game.act({ type: "decision", requestId, allow });
  useUi.getState().set({ permission: null });
}

export function PermissionPrompt() {
  const req = useUi((s) => s.permission);
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    if (!req) return;
    const t = window.setInterval(() => {
      setNow(performance.now());
      if (performance.now() > req.deadline) decide(req.requestId, false);
    }, 250);
    return () => window.clearInterval(t);
  }, [req]);
  if (!req) return null;
  const left = Math.max(0, Math.ceil((req.deadline - now) / 1000));
  return (
    <div className="pointer-events-auto absolute right-4 top-28 w-[min(400px,90vw)]">
      <Panel style="spirit" title="Kiro asks permission" icon="familiar">
        <Label>Action · {req.kind}</Label>
        <div className="mb-2 mt-1 break-all font-pixel text-[12px] leading-relaxed">{req.title}</div>
        <div className="mb-3 text-[13px] text-parch-700">
          Room {req.room} · answer here or in the terminal · auto-deny in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
        </div>
        <div className="flex gap-2">
          <Btn tone="moss" className="flex-1" onClick={() => decide(req.requestId, true)} hint="Y">
            Allow once
          </Btn>
          <Btn tone="crimson" className="flex-1" onClick={() => decide(req.requestId, false)} hint="N">
            Deny
          </Btn>
        </div>
      </Panel>
    </div>
  );
}

export function EncounterPrompt() {
  const enc = useUi((s) => s.encounter);
  const panel = useUi((s) => s.panel);
  if (!enc || panel) return null;
  const done = () => {
    useUi.getState().set({ encounter: null });
    game.act({ type: "encounter:done" });
  };
  return (
    <div className="pointer-events-auto absolute bottom-4 left-1/2 w-[min(460px,34vw)] min-w-[340px] -translate-x-1/2">
      <Panel style="parchment">
        <div className="flex items-center gap-3">
          <img src={portraitUrl(enc.personId, lookFor(enc.appearance))} alt="" className="pixel h-14 w-14 border-[3px] border-ink" />
          <div className="flex-1">
            <div className="font-pixel text-[10px] text-parch-700">CHANCE ENCOUNTER</div>
            <div className="text-[17px] font-semibold">
              You bump into {enc.name} <span className="text-parch-700">· {enc.guild} {CLASS_LABEL[enc.cls]}</span>
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn onClick={() => (game.emote("wave"), done())}>👋 Wave</Btn>
          <Btn onClick={() => (useUi.getState().set({ panel: { kind: "card", personId: enc.personId } }), useUi.getState().toast(`You swapped Adventurer Cards with ${enc.name}`, "star"))}>Swap cards</Btn>
          <Btn tone="crimson" onClick={() => (game.act({ type: "highfive", id: enc.personId }), done())}>
            ✋ High-five
          </Btn>
          <Btn onClick={done}>Later</Btn>
        </div>
      </Panel>
    </div>
  );
}

/* ---------------- Chat ---------------- */

export function ChatPanel() {
  const chat = useUi((s) => s.chat);
  const channel = useUi((s) => s.channel);
  const focus = useUi((s) => s.chatFocus);
  const [open, setOpen] = useState(true);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) {
      setOpen(true);
      window.setTimeout(() => input.current?.focus(), 0);
    }
  }, [focus]);
  useEffect(() => {
    list.current?.scrollTo({ top: 1e6 });
  }, [chat, open]);
  return (
    <div className="pointer-events-auto absolute bottom-4 left-4 w-[min(380px,40vw)]">
      <div className="frame frame-dark p-0" style={{ borderWidth: "calc(5 * var(--px))" }}>
        <div className="flex items-center gap-2 bg-wood-800 px-2 py-1">
          <Icon name="chat" size={18} />
          <span className="ink-text-sm flex-1 font-pixel text-[11px] text-parch-100">{channel || "#realm"}</span>
          <button className="cursor-pointer border-0 bg-transparent font-pixel text-[11px] text-parch-300" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? "HIDE" : "SHOW"}
          </button>
        </div>
        {open && (
          <>
            <div ref={list} className="h-40 overflow-auto px-2 py-1 text-[14px] leading-snug scrollbar-pixel" aria-live="polite">
              {chat.slice(-40).map((m) => (
                <div key={m.id} className="mb-1">
                  <span className={m.tone === "familiar" ? "text-familiar" : m.tone === "system" ? "text-parch-300" : "text-gold-300"}>{m.from}</span>
                  <span className="text-parch-100">: {m.body}</span>
                </div>
              ))}
            </div>
            <form
              className="flex gap-1 p-1"
              onSubmit={(e) => {
                e.preventDefault();
                game.sendChat(text);
                setText("");
                input.current?.blur();
                useUi.getState().set({ chatFocus: false });
              }}
            >
              <input
                ref={input}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={() => useUi.getState().set({ chatFocus: false })}
                onKeyDown={(e) => {
                  if (e.key === "Escape") input.current?.blur();
                }}
                maxLength={500}
                placeholder="Press Enter to chat…"
                className="min-w-0 flex-1 border-[3px] border-ink bg-parch-100 px-2 py-1 font-ui text-[14px] text-ink outline-none placeholder:text-parch-500"
                aria-label={`Message ${channel}`}
              />
            </form>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Demo guide ---------------- */

export function DemoGuide() {
  const show = useUi((s) => s.settings.guide);
  // The guide plays the Demo_Realm's moments; GitHub Realms have real ones.
  const guest = useUi((s) => s.entry?.kind !== "player");
  const step = useUi((s) => s.demoStep);
  const [min, setMin] = useState(false);
  if (!show || !guest) return null;
  return (
    <div className="pointer-events-auto absolute right-4 top-[150px] w-[min(300px,40vw)]">
      <Panel style="wood">
        <div className="mb-1 flex items-center gap-2">
          <Icon name="star" size={18} />
          <div className="ink-text flex-1 text-[16px] font-bold">Demo guide</div>
          <button className="cursor-pointer border-0 bg-transparent font-pixel text-[11px] text-parch-300" onClick={() => setMin(!min)} aria-expanded={!min}>
            {min ? "SHOW" : "HIDE"}
          </button>
        </div>
        {!min && (
          <ol className="m-0 list-none p-0">
            {DEMO_STEPS.map((s, k) => (
              <li key={s.title} className="mb-1">
                <button onClick={() => game.act({ type: "demo", step: k })} className={`flex w-full cursor-pointer items-start gap-2 border-0 px-1.5 py-1 text-left ${k === step ? "bg-crimson-700/70" : "bg-transparent hover:bg-wood-600/60"}`}>
                  <span className={`mt-0.5 font-pixel text-[11px] ${k < step ? "text-ok" : "text-gold-300"}`}>{k < step ? "✓" : k + 1}</span>
                  <span>
                    <span className="ink-text-sm block text-[14px] font-semibold text-glint">{s.title}</span>
                    <span className="block text-[12px] text-parch-300">{s.hint}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}
