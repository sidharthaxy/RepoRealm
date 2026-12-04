import type { CompanyChange, CompanyView, CompanyViewProject, CompanyViewTeam } from "@reporealm/shared";
import { useEffect, useState, type ReactNode } from "react";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { addableRepos, companyRole, inviteLink, notIn, timeLeft } from "./companyModel.ts";
import { useRequest } from "./Panels.tsx";
import { Btn, Icon, Label } from "./Pixel.tsx";

/**
 * The Company tab of the Realm Map (Requirements 51–53): projects, their managers, teams, and
 * repositories, invites, and people. Buttons appear only for who may use them; the Server decides
 * again. Nothing here opens a repository: GitHub's read access is always needed.
 */

const send = (change: CompanyChange) => game.act({ type: "company", change });
const field = "min-w-[150px] flex-1 border-[3px] border-ink bg-parch-50 px-2 py-1 font-ui text-[15px] text-ink outline-none placeholder:text-parch-500 focus:border-gold-500";

/** A button that asks once more before it does something hard to undo. */
function Sure({ children, ask, onYes, title }: { children: ReactNode; ask: string; onYes: () => void; title?: string }) {
  const [asking, setAsking] = useState(false);
  return asking ? (
    <span className="inline-flex gap-1">
      <Btn tone="crimson" onClick={() => (setAsking(false), onYes())}>
        {ask}
      </Btn>
      <Btn onClick={() => setAsking(false)}>Keep</Btn>
    </span>
  ) : (
    <Btn onClick={() => setAsking(true)} title={title}>
      {children}
    </Btn>
  );
}

function NameForm({ label, button, initial = "", onSend }: { label: string; button: string; initial?: string; onSend: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const ok = name.trim().length >= 2 && name.trim() !== initial;
  return (
    <form
      className="mt-1 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        onSend(name.trim());
        setName(initial ? name.trim() : "");
      }}
    >
      <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={label} aria-label={label} className={field} />
      <Btn tone="moss" disabled={!ok}>
        {button}
      </Btn>
    </form>
  );
}

function PickForm({ label, button, options, onSend }: { label: string; button: string; options: { id: string; name: string }[]; onSend: (id: string) => void }) {
  const [id, setId] = useState("");
  const pick = options.some((o) => o.id === id) ? id : "";
  return (
    <form
      className="mt-1 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (pick) onSend(pick);
        setId("");
      }}
    >
      <select value={pick} onChange={(e) => setId(e.target.value)} aria-label={label} className={field}>
        <option value="">{label}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      <Btn tone="moss" disabled={!pick}>
        {button}
      </Btn>
    </form>
  );
}

function InviteForm({ team }: { team: CompanyViewTeam }) {
  const [login, setLogin] = useState("");
  return (
    <form
      className="mt-1 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        send({ t: "invite:create", guildId: team.id, ...(login.trim() ? { login: login.trim() } : {}) });
        setLogin("");
      }}
    >
      <input value={login} maxLength={40} onChange={(e) => setLogin(e.target.value)} placeholder="GitHub username (optional)" aria-label={`GitHub username to invite to ${team.name}`} className={field} />
      <Btn tone="moss" title="Makes a link that works once, for 7 days">
        Send a Raven
      </Btn>
    </form>
  );
}

function Team({ v, team }: { v: CompanyView; team: CompanyViewTeam }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-2 bg-parch-50 px-2 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="flag" size={18} />
        <span className="min-w-0 flex-1 break-words text-[16px] font-semibold">
          {team.name}
          {team.archived && <span className="text-parch-700"> · archived</span>}
          {team.source === "github" && <span className="text-[13px] font-normal text-parch-700"> · from GitHub</span>}
        </span>
        {(team.can.edit || team.can.invite) && !team.archived && (
          <Btn onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? "Done" : "Manage"}
          </Btn>
        )}
        {team.can.edit && team.archived && <Btn onClick={() => send({ t: "team:edit", guildId: team.id, archived: false })}>Reopen</Btn>}
      </div>
      <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
        {team.members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-2 text-[14px]">
            <span className="min-w-0 flex-1 break-words">
              {m.name}
              {m.lead && <span className="font-semibold text-parch-700"> · Guildmaster</span>}
            </span>
            {open && m.can.lead && <Btn onClick={() => send({ t: "team:lead", guildId: team.id, playerId: m.id, on: !m.lead })}>{m.lead ? "Not Guildmaster" : "Make Guildmaster"}</Btn>}
            {open && m.can.remove && (
              <Sure ask="Remove" onYes={() => send({ t: "team:remove", guildId: team.id, playerId: m.id })}>
                Remove
              </Sure>
            )}
          </li>
        ))}
        {team.members.length === 0 && !team.archived && <li className="text-[13px] text-parch-700">Nobody is here yet.</li>}
      </ul>
      {open && (
        <div className="mt-2 border-t-[3px] border-ink/20 pt-2">
          {team.can.invite && <InviteForm team={team} />}
          {team.can.invite && <PickForm label="Add someone from the company…" button="Add" options={notIn(v, team.members.map((m) => m.id))} onSend={(playerId) => send({ t: "team:add", guildId: team.id, playerId })} />}
          {team.can.edit && <NameForm label="Team name" button="Rename" initial={team.name} onSend={(name) => send({ t: "team:edit", guildId: team.id, name })} />}
          {team.can.edit && (
            <div className="mt-2">
              <Sure ask="Archive it" title="Closes its Hall and lets its members go" onYes={() => send({ t: "team:edit", guildId: team.id, archived: true })}>
                Archive team
              </Sure>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Project({ v, p }: { v: CompanyView; p: CompanyViewProject }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="mb-3 border-[3px] border-ink bg-parch-200 px-2 py-2" aria-label={`Project ${p.name}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="map" size={20} />
        <h3 className="m-0 min-w-0 flex-1 break-words text-[18px] font-bold">
          {p.name}
          {p.archived && <span className="text-[14px] font-normal text-parch-700"> · archived</span>}
        </h3>
        {p.can.edit && p.archived && <Btn onClick={() => send({ t: "project:edit", projectId: p.id, archived: false })}>Reopen</Btn>}
        {p.can.manage && (
          <Btn onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? "Done" : "Manage project"}
          </Btn>
        )}
      </div>
      <div className="my-1 text-[14px]">
        <b>Managers:</b> {p.managers.length ? "" : "none yet"}
        {p.managers.map((m, k) => (
          <span key={m.id}>
            {k ? ", " : ""}
            {m.name}
            {open && p.can.edit && (
              <button type="button" className="cursor-pointer border-0 bg-transparent px-1 font-bold text-ink" aria-label={`${m.name} no longer manages ${p.name}`} onClick={() => send({ t: "project:manager", projectId: p.id, playerId: m.id, on: false })}>
                ✕
              </button>
            )}
          </span>
        ))}
      </div>
      {(p.repos.length > 0 || open) && (
        <div className="my-1 text-[14px]">
          <b>Crypts:</b> {p.repos.length ? "" : "none you can read"}
          {p.repos.map((r, k) => (
            <span key={r}>
              {k ? ", " : ""}
              {r}
              {open && p.can.manage && (
                <button type="button" className="cursor-pointer border-0 bg-transparent px-1 font-bold text-ink" aria-label={`Take ${r} out of ${p.name}`} onClick={() => send({ t: "repo:set", repo: r, projectId: null })}>
                  ✕
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      {open && (
        <div className="mb-2 border-t-[3px] border-ink/20 pt-1">
          {p.can.edit && <PickForm label="Choose a manager…" button="Make manager" options={notIn(v, [...p.managers.map((m) => m.id), v.you])} onSend={(playerId) => send({ t: "project:manager", projectId: p.id, playerId, on: true })} />}
          {p.can.manage && <PickForm label="Add a repository you maintain…" button="Add" options={addableRepos(v, p.id).map((n) => ({ id: n, name: n }))} onSend={(repo) => send({ t: "repo:set", repo, projectId: p.id })} />}
          {p.can.manage && <NameForm label="New team's name" button="Found a team" onSend={(name) => send({ t: "team:create", projectId: p.id, name })} />}
          {p.can.edit && <NameForm label="Project name" button="Rename" initial={p.name} onSend={(name) => send({ t: "project:edit", projectId: p.id, name })} />}
          {p.can.edit && (
            <div className="mt-2">
              <Sure ask="Archive it" title="Archives its teams and lets go of its people and repositories" onYes={() => send({ t: "project:edit", projectId: p.id, archived: true })}>
                Archive project
              </Sure>
            </div>
          )}
        </div>
      )}
      {p.teams.map((t) => (
        <Team key={t.id} v={v} team={t} />
      ))}
    </section>
  );
}

/** A new invite's link, shown once: the Server keeps only its hash. */
function NewInvite() {
  const invite = useUi((s) => s.invite);
  const [copied, setCopied] = useState(false);
  if (!invite) return null;
  const link = inviteLink(location.origin, invite.code);
  return (
    <div className="mb-3 border-[3px] border-ink bg-gold-300 px-2 py-2" role="status">
      <div className="text-[15px] font-semibold">
        Your Raven to {invite.guildName} is ready{invite.login ? ` for @${invite.login}` : ""}.
      </div>
      <div className="my-1 break-all bg-parch-50 px-2 py-1 font-mono text-[13px]">{link}</div>
      <div className="flex flex-wrap items-center gap-2">
        <Btn
          tone="moss"
          onClick={() =>
            void navigator.clipboard?.writeText(link).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? "Copied" : "Copy link"}
        </Btn>
        <Btn onClick={() => useUi.getState().set({ invite: null })}>Done</Btn>
        <span className="text-[13px]">Send it yourself. It works once, for 7 days, and isn't shown again. {invite.login ? "" : "You confirm whoever opens it."}</span>
      </div>
    </div>
  );
}

export function CompanyTab() {
  const tick = useUi((s) => s.companyTick);
  const [v, loading, again] = useRequest<CompanyView>(() => game.request({ kind: "company" }), [tick]);
  const [showPeople, setShowPeople] = useState(false);
  // Right after entering, the world may not have answered yet: ask again a few times before giving up.
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (v || loading || tries >= 5) return;
    const t = window.setTimeout(() => (setTries((n) => n + 1), again()), 1200);
    return () => window.clearTimeout(t);
  }, [v, loading, tries, again]);
  if (!v) return <p className="px-2 py-3 text-[15px]">{loading || tries < 5 ? "Opening the charter…" : "There's no company to show here."}</p>;
  return (
    <div className="max-h-[62vh] overflow-auto pr-1 scrollbar-pixel">
      <p className="mb-2 mt-0 text-[14px]">{companyRole(v)}</p>
      <NewInvite />
      {v.invites.length > 0 && <Label>Ravens in flight</Label>}
      {v.invites.map((i) => (
        <div key={i.id} className="mb-2 flex flex-wrap items-center gap-2 bg-parch-50 px-2 py-2 text-[14px]">
          <span className="min-w-0 flex-1 break-words">
            {i.status === "waiting" ? (
              <>
                <b>{i.who}</b> opened your invite to {i.guildName}. Let them in?
              </>
            ) : (
              <>
                {i.guildName}
                {i.login ? ` for @${i.login}` : ""} · {timeLeft(i.expiresAt, Date.now())}
              </>
            )}
          </span>
          {i.status === "waiting" && (
            <>
              <Btn tone="moss" onClick={() => send({ t: "invite:answer", inviteId: i.id, accept: true })}>
                Let in
              </Btn>
              <Btn onClick={() => send({ t: "invite:answer", inviteId: i.id, accept: false })}>Turn down</Btn>
            </>
          )}
          {i.status === "open" && <Btn onClick={() => send({ t: "invite:revoke", inviteId: i.id })}>Cancel</Btn>}
        </div>
      ))}
      {(v.projects.length > 0 || v.admin) && <Label>Projects</Label>}
      {v.projects.map((p) => (
        <Project key={p.id} v={v} p={p} />
      ))}
      {v.admin && <NameForm label="New project's name" button="Create project" onSend={(name) => send({ t: "project:create", name })} />}
      {v.github.length > 0 && (
        <div className="mt-3">
          <Label>Your GitHub teams</Label>
          {v.github.map((t) => (
            <Team key={t.id} v={v} team={t} />
          ))}
        </div>
      )}
      {v.admin && (
        <div className="mt-3">
          <Btn onClick={() => setShowPeople(!showPeople)} aria-expanded={showPeople}>
            {showPeople ? "Hide people" : `People (${v.people.length})`}
          </Btn>
          {showPeople && (
            <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
              {v.people.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 bg-parch-50 px-2 py-1 text-[14px]">
                  <span className="min-w-0 flex-1 break-words">
                    {p.name}
                    {p.admin && <span className="font-semibold text-parch-700"> · company admin</span>}
                  </span>
                  {p.can.admin && <Btn onClick={() => send({ t: "admin:set", playerId: p.id, on: !p.admin })}>{p.admin ? "Not admin" : "Make admin"}</Btn>}
                  {p.can.remove && (
                    <Sure ask="Remove from company" onYes={() => send({ t: "member:remove", playerId: p.id })}>
                      Remove
                    </Sure>
                  )}
                </li>
              ))}
            </ul>
          )}
          {showPeople && <p className="mt-1 text-[12px] text-parch-700">Removing someone is private and takes effect at once here. Remember to remove their access on GitHub too: RepoRealm never changes GitHub.</p>}
        </div>
      )}
      {v.log.length > 0 && (
        <div className="mt-3">
          <Label>Latest changes</Label>
          <ul className="m-0 list-none p-0 text-[13px] text-parch-700">
            {v.log.slice(0, 10).map((l, k) => (
              <li key={k}>
                {l.by} {l.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-2 text-[12px] text-parch-700">Roles here organize people. They never open a repository: a Crypt always needs read access on GitHub too.</p>
    </div>
  );
}
