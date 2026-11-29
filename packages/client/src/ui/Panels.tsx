import { CLASS_LABEL, formatHour } from "@reporealm/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { SELF_GUILD, SELF_ID } from "../demo/sim.ts";
import { GUILDS, PEOPLE } from "../demo/realm.ts";
import { DEMO_STEPS, DemoScript } from "../game/director.ts";
import { game } from "../game/Game.ts";
import { useUi, type ClockMode, type DiceResult } from "../store/ui.ts";
import type { Entity } from "../world/model.ts";
import { portraitUrl } from "./art.ts";
import { Btn, Icon, Kbd, Label, Panel } from "./Pixel.tsx";

const close = () => {
  useUi.getState().set({ panel: null });
  game.state.highlight = undefined;
};

const gh = (repo: string, path: string) => `https://github.com/hollowmere-inc/${repo}/${path}`;

function localTime(tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date());
  } catch {
    return "--:--";
  }
}

function Modal({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-ink/35" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={wide ? "w-[min(760px,92vw)]" : "w-[min(480px,92vw)]"}>{children}</div>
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
    const mine = e.claimant === SELF_ID;
    return (
      <Modal>
        <Panel title="Ghost · failing test" onClose={close} icon="ghost">
          <Label>Test</Label>
          <div className="mb-2 break-all text-[15px] font-semibold">{file}</div>
          <div className="mb-3 text-[15px]">› {rest.join(" › ")}</div>
          <Label>Failure</Label>
          <pre className="mb-3 whitespace-pre-wrap bg-wood-900 px-3 py-2 font-pixel text-[11px] leading-relaxed text-warn">{e.message}</pre>
          <div className="mb-3 text-[13px] text-parch-700">
            Room <b>{e.room || "/"}</b> · {e.claimant ? (mine ? "claimed by you" : `claimed by ${e.claimant}`) : "unclaimed"}
          </div>
          <div className="flex flex-wrap gap-2">
            {mine ? (
              <Btn onClick={() => game.release(e.id)}>Release</Btn>
            ) : (
              <Btn tone="crimson" onClick={() => game.claim(e.id)} disabled={!!e.claimant}>
                Claim
              </Btn>
            )}
            <Btn tone="spirit" onClick={() => (game.director.summon(e.id), close())}>
              Summon Familiar
            </Btn>
            <a className="btn btn-wood inline-flex h-10 items-center text-[15px]" href={gh(e.repo, `blob/main/${e.testFile}`)} target="_blank" rel="noreferrer">
              <span className="ink-text-sm">GitHub ↗</span>
            </a>
          </div>
          <p className="mt-3 text-[12px] text-parch-700">Only a real passing test run banishes a Ghost. Familiars and MCP calls can't.</p>
        </Panel>
      </Modal>
    );
  }
  if (e.kind === "gremlin") {
    const mine = e.claimant === SELF_ID;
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
            {mine ? <Btn onClick={() => game.release(e.id)}>Release</Btn> : <Btn tone="crimson" onClick={() => game.claim(e.id)} disabled={!!e.claimant}>Claim</Btn>}
            <a className="btn btn-wood inline-flex h-10 items-center text-[15px]" href={gh(e.repo, `issues/${e.number}`)} target="_blank" rel="noreferrer">
              <span className="ink-text-sm">Open issue ↗</span>
            </a>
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
          <div className="flex flex-wrap gap-2">
            <Btn tone="crimson" onClick={() => new DemoScript(game).run(3)}>
              Push a fix (demo)
            </Btn>
            <a className="btn btn-wood inline-flex h-10 items-center text-[15px]" href={gh(e.repo, `pull/${e.pr}`)} target="_blank" rel="noreferrer">
              <span className="ink-text-sm">Open PR ↗</span>
            </a>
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

function CreatureCard({ id }: { id: string }) {
  const e = game.entity(id);
  if (!e || e.kind !== "creature") return null;
  const vanquish = () => {
    if (game.realm.claimPoolItem(e.itemKey, SELF_ID)) {
      game.fx("claim", e.x, e.y, "Quest claimed!");
      useUi.getState().toast(`Quest claimed: ${e.title}`, "flag");
      game.realm.syncForest(game.areaId.slice(7), game.state.entities);
    }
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

export function CardPanel({ personId }: { personId: string }) {
  const self = personId === SELF_ID;
  const p = PEOPLE.find((x) => x.id === personId);
  const xp = useUi((s) => s.xp);
  const look = self ? game.realm.heroLook : game.realm.looks.get(personId);
  if (!look || (!self && !p)) return null;
  const guildId = self ? SELF_GUILD : p!.guild;
  const guild = GUILDS.find((g) => g.id === guildId)!;
  const readable = new Set(GUILDS.find((g) => g.id === SELF_GUILD)!.repos);
  const quest = self ? (useUi.getState().claimed.length ? "On a quest in hollowmere-web" : "Looking for a quest") : readable.has(p!.questRepo) ? p!.quest : "On a quest";
  return (
    <Modal>
      <Panel title={self ? "Your Adventurer Card" : "Adventurer Card"} onClose={close} icon="card">
        <div className="flex gap-4">
          <div className="frame frame-wood shrink-0 p-0" style={{ borderWidth: "calc(5 * var(--px))" }}>
            <img src={portraitUrl(self ? "hero" : personId, look)} alt="" className="pixel block" style={{ width: "calc(24 * var(--px) * 1.6)", height: "calc(24 * var(--px) * 1.6)" }} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[22px] font-bold leading-tight">{self ? "Wandering Soul #7" : p!.name}</div>
            <div className="text-[15px] text-parch-700">
              {CLASS_LABEL[self ? "ghost-hunter" : p!.cls]} · {guild.name} Guild{!self && p!.guildmaster ? " · Guildmaster" : ""}
            </div>
            <div className="text-[14px] text-parch-700">Local time {localTime(self ? Intl.DateTimeFormat().resolvedOptions().timeZone : p!.tz)}</div>
            <div className="mt-1 text-[14px] italic">"{self ? "Here for the Kiroween demo" : p!.status}"</div>
          </div>
        </div>
        <div className="mt-3">
          <Label>Current quest</Label>
          <div className="mt-1 border-2 border-parch-500 bg-parch-50 px-2 py-1.5 text-[14px]">{quest}</div>
        </div>
        <div className="mt-3">
          <Label>Trophies</Label>
          <div className="mt-1 text-[14px]">{(self ? ["First steps in Hollowmere"] : p!.trophies).join(" · ") || "None yet"}</div>
          {self && <div className="mt-1 text-[13px] text-parch-700">{xp} XP, earned only from finished work.</div>}
        </div>
        {!self && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Btn onClick={() => game.emote("wave")}>Wave</Btn>
            <Btn tone="crimson" onClick={() => (game.highFive(personId), close())}>
              High-five
            </Btn>
            <Btn onClick={() => (useUi.getState().toast(`Invite sent to ${p!.name}`, "chat"), close())}>Invite to Tavern</Btn>
          </div>
        )}
      </Panel>
    </Modal>
  );
}

/* ---------------- Waystone Directory ---------------- */

export function DirectoryPanel() {
  const [q, setQ] = useState("");
  const [knocking, setKnocking] = useState<string | null>(null);
  const query = q.trim().toLowerCase();
  const guilds = GUILDS.filter((g) => g.foyer !== "hidden");
  const rows = [
    ...guilds.map((g) => ({ type: "guild" as const, g })),
    ...PEOPLE.map((p) => ({ type: "person" as const, p })),
  ].filter((r) => (r.type === "guild" ? r.g.name : r.p.name).toLowerCase().includes(query) || query === "");
  const knock = (gid: string) => {
    setKnocking(gid);
    window.setTimeout(() => {
      setKnocking(null);
      useUi.getState().toast("Sable Okafor answered your knock. Welcome to the Platform Foyer!", "door");
      game.travel({ kind: "hall", id: gid }, "from:foyer", { visitor: true });
    }, 2200);
  };
  const online = (gid: string) => PEOPLE.filter((p) => p.guild === gid).length + (gid === SELF_GUILD ? 1 : 0);
  return (
    <Modal wide>
      <Panel title="Waystone Directory" onClose={close} icon="waystone">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Guilds and people…" className="mb-3 w-full border-[3px] border-ink bg-parch-50 px-3 py-2 font-ui text-[16px] text-ink outline-none placeholder:text-parch-500 focus:border-gold-500" aria-label="Search the Waystone Directory" />
        <div className="max-h-[52vh] overflow-auto pr-1 scrollbar-pixel">
          {rows.map((r) => {
            if (r.type === "guild") {
              const g = r.g;
              const mine = g.id === SELF_GUILD;
              const ally = !mine && g.repos.some((x) => GUILDS.find((y) => y.id === SELF_GUILD)!.repos.includes(x));
              const liches = game.realm.lich && g.repos.includes(game.realm.lich.repo) ? 1 : 0;
              return (
                <div key={g.id} className="mb-2 flex items-center gap-3 bg-parch-50 px-2 py-2">
                  <div className="h-10 w-10 shrink-0 border-[3px] border-ink" style={{ background: g.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[17px] font-semibold">
                      {g.name} Guild {mine && <span className="text-parch-700">· your Hall</span>}
                      {ally && <span className="text-ok"> · ally</span>}
                    </div>
                    <div className="text-[13px] text-parch-700">
                      {online(g.id)} online · {liches} {liches === 1 ? "lich" : "liches"} · {g.trophies.length} trophies · {mine ? "full access" : g.foyer === "open" ? "Foyer open" : "knock to enter"}
                    </div>
                  </div>
                  {mine ? (
                    <Btn tone="crimson" onClick={() => game.travel({ kind: "hall", id: "home" }, "from:waystone")}>
                      Travel
                    </Btn>
                  ) : g.foyer === "open" ? (
                    <Btn tone="crimson" onClick={() => game.travel({ kind: "hall", id: g.id }, "from:foyer", { visitor: true })}>
                      Visit Foyer
                    </Btn>
                  ) : (
                    <Btn onClick={() => knock(g.id)} disabled={knocking !== null}>
                      {knocking === g.id ? "Knocking…" : "Knock"}
                    </Btn>
                  )}
                </div>
              );
            }
            const p = r.p;
            const g = GUILDS.find((x) => x.id === p.guild)!;
            const where = game.realm.where.get(p.id) ?? "";
            const place = where.startsWith("tavern") ? "in the Tavern" : where.startsWith("hall") ? `in the ${GUILDS.find((x) => `hall:${x.id}` === where)?.name ?? ""} Hall` : "away";
            return (
              <div key={p.id} className="mb-2 flex items-center gap-3 bg-parch-50 px-2 py-1.5">
                <img src={portraitUrl(p.id, game.realm.looks.get(p.id)!)} alt="" className="pixel h-10 w-10 border-[3px] border-ink" />
                <div className="min-w-0 flex-1">
                  <div className="text-[16px] font-semibold">{p.name}</div>
                  <div className="text-[13px] text-parch-700">
                    {CLASS_LABEL[p.cls]} · {g.name} · {place}
                  </div>
                </div>
                <Btn onClick={() => useUi.getState().set({ panel: { kind: "card", personId: p.id } })}>Card</Btn>
              </div>
            );
          })}
          <div className="mb-1 flex items-center gap-3 bg-parch-50 px-2 py-2">
            <div className="h-10 w-10 shrink-0 border-[3px] border-ink bg-crimson-500" />
            <div className="flex-1">
              <div className="text-[17px] font-semibold">The Haunted Tavern</div>
              <div className="text-[13px] text-parch-700">Everyone walks in through the one door in their Guild Hall.</div>
            </div>
            <Btn onClick={() => (close(), new DemoScript(game).run(5))}>Go to the door</Btn>
          </div>
        </div>
        <p className="mt-2 text-[12px] text-parch-700">Hidden Guilds don't appear here. Visiting a Foyer never grants access to a Guild's Crypts.</p>
      </Panel>
    </Modal>
  );
}

/* ---------------- Bounty Board ---------------- */

export function BountyPanel() {
  const dice = useUi((s) => s.dice);
  const [size, setSize] = useState<"any" | "S" | "M" | "L">("any");
  const [rolling, setRolling] = useState(false);
  const [tick, setTick] = useState(0);
  const pool = useMemo(() => game.realm.openPool(SELF_GUILD, SELF_GUILD), [tick]);
  const filtered = pool.filter((p) => size === "any" || p.size === size);
  const roll = () => {
    if (filtered.length === 0) return;
    setRolling(true);
    useUi.getState().set({ dice: null });
    window.setTimeout(() => {
      const pickIt = filtered[Math.floor(Math.random() * filtered.length)]!;
      const r: DiceResult = { itemKey: pickIt.itemKey, title: pickIt.title, repo: pickIt.repo, size: pickIt.size, source: pickIt.source, ref: pickIt.ref };
      useUi.getState().set({ dice: r });
      setRolling(false);
      const cid = `creature:${r.itemKey}`;
      if (game.entity(cid)) game.state.highlight = cid;
      useUi.getState().toast(`The dice chose: ${r.title}`, "dice");
    }, 900);
  };
  const accept = () => {
    if (!dice) return;
    if (game.realm.claimPoolItem(dice.itemKey, SELF_ID)) {
      useUi.getState().toast(`Quest claimed: ${dice.title}`, "flag");
      if (game.areaId.startsWith("forest:")) game.realm.syncForest(game.areaId.slice(7), game.state.entities);
    }
    useUi.getState().set({ dice: null });
    setTick((t) => t + 1);
  };
  return (
    <Modal wide>
      <Panel style="wood" title="Bounty Board" onClose={close} icon="bounty">
        <div className="mb-3 text-[14px] text-parch-100">Small bugs the Frontend Guild opened up to anyone, plus unclaimed Ghosts. Only from Crypts you can read.</div>
        <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {pool.slice(0, 6).map((p, k) => (
            <div key={p.itemKey} className="frame frame-parchment min-h-[120px] p-0 text-[14px]" style={{ borderWidth: "calc(5 * var(--px))", transform: `rotate(${[-1.5, 1, -0.6, 1.4, -1, 0.6][k % 6]}deg)` }}>
              <div className="font-pixel text-[10px] text-parch-700">
                {p.size} · {p.source === "ghost" ? "GHOST" : p.labels.filter((l) => !l.startsWith("size:")).join(", ")}
              </div>
              <div className="mt-1 font-semibold leading-tight">{p.title}</div>
              <div className="mt-1 text-[12px] text-parch-700">{p.repo}</div>
            </div>
          ))}
          {pool.length === 0 && <div className="col-span-3 text-parch-100">The board is empty. Nice work.</div>}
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
          Keys: <Kbd>WASD</Kbd> move · <Kbd>E</Kbd> interact · <Kbd>T</Kbd> Waystone · <Kbd>B</Kbd> Bounty · <Kbd>F</Kbd> Familiar · <Kbd>C</Kbd> card · <Kbd>Enter</Kbd> chat · <Kbd>+</Kbd>/<Kbd>−</Kbd> zoom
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
        </div>
      </Panel>
    </div>
  );
}

/* ---------------- Prompts in the world ---------------- */

export function PermissionPrompt() {
  const req = useUi((s) => s.permission);
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    if (!req) return;
    const t = window.setInterval(() => {
      setNow(performance.now());
      if (performance.now() > req.deadline) game.director.decide(false);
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
          <Btn tone="moss" className="flex-1" onClick={() => game.director.decide(true)} hint="Y">
            Allow once
          </Btn>
          <Btn tone="crimson" className="flex-1" onClick={() => game.director.decide(false)} hint="N">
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
  const done = () => useUi.getState().set({ encounter: null });
  return (
    <div className="pointer-events-auto absolute bottom-4 left-1/2 w-[min(460px,34vw)] min-w-[340px] -translate-x-1/2">
      <Panel style="parchment">
        <div className="flex items-center gap-3">
          <img src={portraitUrl(enc.personId, game.realm.looks.get(enc.personId)!)} alt="" className="pixel h-14 w-14 border-[3px] border-ink" />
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
          <Btn tone="crimson" onClick={() => (game.highFive(enc.personId), done())}>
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
  const step = useUi((s) => s.demoStep);
  const [min, setMin] = useState(false);
  const script = useMemo(() => new DemoScript(game), []);
  if (!show) return null;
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
                <button onClick={() => script.run(k)} className={`flex w-full cursor-pointer items-start gap-2 border-0 px-1.5 py-1 text-left ${k === step ? "bg-crimson-700/70" : "bg-transparent hover:bg-wood-600/60"}`}>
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
