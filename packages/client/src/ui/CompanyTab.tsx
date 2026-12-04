import { cleanSignIn, type CompanyChange, type CompanyView, type CompanyViewProject, type CompanyViewTeam } from "@reporealm/shared";
import { useEffect, useState, type ReactNode } from "react";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { addableRepos, allowedOn, companyRole, inviteLink, ledTeams, managedProjects, myRoles, myTeams, notIn, PORTAL_TAB_LABELS, portalTabs, timeLeft, type PortalTab } from "./companyModel.ts";
import { listKiroKeys, newKiroKey, revokeKiroKey, type KiroKey } from "../net/account.ts";
import { serverUrl } from "../net/connect.ts";
import { KIRO_CONFIG_PATH, KIRO_FIRST_PROMPT, kiroMcpConfig } from "./kiro.ts";
import { useRequest } from "./Panels.tsx";
import { Btn, Icon, Label } from "./Pixel.tsx";

/**
 * The Portal, the Realm Map's Company tab (Requirements 51–53, 57, 58): one tab per role the
 * viewer has (Admin, Projects, Team) and Me for everyone. Projects, managers, teams, repositories,
 * invites, people, and who may sign in. Buttons appear only for who may use them; the Server
 * decides again. Nothing here opens a repository: GitHub's read access is always needed.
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
          {p.can.manage && <PickForm label={v.companyMode ? "Add a repository…" : "Add a repository you maintain…"} button="Add" options={addableRepos(v, p.id).map((n) => ({ id: n, name: n }))} onSend={(repo) => send({ t: "repo:set", repo, projectId: p.id })} />}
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

function Invites({ v }: { v: CompanyView }) {
  if (!v.invites.length) return null;
  return (
    <>
      <Label>Ravens in flight</Label>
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
    </>
  );
}

/** Who may sign in with Google (Requirement 57): the list, and a form to add to it. */
function AllowList({ v, tab }: { v: CompanyView; tab: PortalTab }) {
  const admin = tab === "admin";
  const entries = allowedOn(v, tab);
  const teams = admin ? v.allowTo : v.allowTo.filter((t) => managedProjects(v).some((p) => p.teams.some((x) => x.id === t.id)));
  const [pattern, setPattern] = useState("");
  const [guild, setGuild] = useState("");
  const pick = teams.some((t) => t.id === guild) ? guild : admin ? "" : (teams[0]?.id ?? "");
  const clean = cleanSignIn(pattern);
  const ok = !!clean && (admin || (!clean.domain && !!pick));
  if (!admin && !teams.length) return null;
  return (
    <section className="mb-3 border-[3px] border-ink bg-parch-200 px-2 py-2" aria-label="Who may sign in">
      <h3 className="m-0 flex items-center gap-2 text-[17px] font-bold">
        <Icon name="google" size={18} /> Who may sign in with Google
      </h3>
      <p className="my-1 text-[13px]">
        {admin
          ? "Add one email, or your company's whole domain like @yourcompany.com. People on the list sign in with Google and land in the team you pick. Everyone else is turned away."
          : "Add the email of someone who should join one of your teams. They sign in with Google and land in that team."}
      </p>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {entries.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2 bg-parch-50 px-2 py-1 text-[14px]">
            <span className="min-w-0 flex-1 break-words">
              <b className="font-mono text-[13px]">{a.pattern}</b> → {a.guildName ?? "the company, no team"}
              <span className="text-[12px] text-parch-700">
                {" "}
                · added by {a.by}
                {a.used ? ` · let in ${a.used}` : ""}
                {a.live ? "" : " · no longer works"}
              </span>
            </span>
            <Sure ask="Remove" title="Stops new sign-ins with it; nobody already in is removed" onYes={() => send({ t: "allow:remove", allowId: a.id })}>
              Remove
            </Sure>
          </li>
        ))}
        {entries.length === 0 && <li className="text-[13px] text-parch-700">Nobody is on the list yet.</li>}
      </ul>
      <form
        className="mt-2 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok) return;
          send({ t: "allow:add", pattern: clean.pattern, guildId: pick || null });
          setPattern("");
        }}
      >
        <input value={pattern} maxLength={254} onChange={(e) => setPattern(e.target.value)} placeholder={admin ? "name@company.com or @company.com" : "name@company.com"} aria-label="Email to allow" className={field} type="text" inputMode="email" autoComplete="off" />
        <select value={pick} onChange={(e) => setGuild(e.target.value)} aria-label="Team they land in" className={field}>
          {admin && <option value="">The company, no team</option>}
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <Btn tone="moss" disabled={!ok}>
          Allow
        </Btn>
      </form>
      {clean?.domain && !admin && <p className="mt-1 text-[12px] text-crimson-700">Only a company admin can allow a whole domain.</p>}
    </section>
  );
}

function People({ v }: { v: CompanyView }) {
  const [show, setShow] = useState(false);
  return (
    <div className="mt-3">
      <Btn onClick={() => setShow(!show)} aria-expanded={show}>
        {show ? "Hide people" : `People (${v.people.length})`}
      </Btn>
      {show && (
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
      {show && <p className="mt-1 text-[12px] text-parch-700">Removing someone is private and takes effect at once here. Remember to remove their access on GitHub too: RepoRealm never changes GitHub.</p>}
    </div>
  );
}

function Log({ v }: { v: CompanyView }) {
  if (!v.log.length) return null;
  return (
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
  );
}

/** Company mode: repositories the App reads that no Project has yet, so nobody can enter them (Requirement 60.3). */
function Unplaced({ v }: { v: CompanyView }) {
  const loose = v.repos.filter((r) => r.projectId === null).map((r) => r.name);
  if (!loose.length) return <p className="mb-2 mt-0 text-[13px]">Every repository RepoRealm can read is in a project.</p>;
  return (
    <p className="mb-2 mt-0 bg-gold-300/60 px-2 py-1 text-[13px]">
      <b>Not in a project yet</b> (nobody can enter these until you or a manager add them to one): {loose.join(", ")}. Choose which repositories RepoRealm reads in the GitHub App's settings.
    </p>
  );
}

function AdminTab({ v }: { v: CompanyView }) {
  return (
    <>
      <p className="mb-2 mt-0 text-[14px]">{v.sandbox ? companyRole(v) : v.companyMode ? "You're a company admin: you set up projects, put repositories in them, choose managers and admins, and decide who may sign in. Being in a project is what opens its Crypts." : "You're a company admin: you set up projects, choose their managers and admins, and decide who may sign in."}</p>
      <NewInvite />
      <Invites v={v} />
      <AllowList v={v} tab="admin" />
      <Label>Projects</Label>
      {v.companyMode && <Unplaced v={v} />}
      {v.projects.map((p) => (
        <Project key={p.id} v={v} p={p} />
      ))}
      <NameForm label="New project's name" button="Create project" onSend={(name) => send({ t: "project:create", name })} />
      <People v={v} />
      <Log v={v} />
    </>
  );
}

function ProjectsTab({ v }: { v: CompanyView }) {
  return (
    <>
      <p className="mb-2 mt-0 text-[14px]">You manage {managedProjects(v).map((p) => p.name).join(", ")}: you found its teams, add its repositories, invite people, and decide who may sign in to its teams.</p>
      <NewInvite />
      <Invites v={v} />
      <AllowList v={v} tab="projects" />
      {managedProjects(v).map((p) => (
        <Project key={p.id} v={v} p={p} />
      ))}
      {!v.admin && <Log v={v} />}
    </>
  );
}

function TeamTab({ v }: { v: CompanyView }) {
  return (
    <>
      <p className="mb-2 mt-0 text-[14px]">You lead {ledTeams(v).map((t) => t.name).join(", ")}: you invite people and remove them. Your project manager decides who may sign in.</p>
      <NewInvite />
      <Invites v={v} />
      {ledTeams(v).map((t) => (
        <Team key={t.id} v={v} team={t} />
      ))}
    </>
  );
}

/** Connect Kiro (Requirement 64.3): a key made here, and the config to paste into Kiro CLI. Shown once. */
function ConnectKiro() {
  const entry = useUi((s) => s.entry);
  const [made, setMade] = useState<{ token: string; realmName: string } | null>(null);
  const [keys, setKeys] = useState<KiroKey[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const realmId = entry?.kind === "player" ? entry.realmId : null;
  const refresh = () => void listKiroKeys().then((r) => r.ok && setKeys(r.data.tokens.filter((k) => !k.revoked && k.realmId === realmId)));
  useEffect(refresh, [realmId]);
  if (!realmId) return <p className="text-[14px]">Sign in to connect Kiro: it works on your company's repositories with your access.</p>;
  const config = made ? kiroMcpConfig(serverUrl() ?? location.origin, made.token) : "";
  return (
    <section className="mb-3 border-[3px] border-ink bg-parch-200 px-2 py-2" aria-label="Connect Kiro">
      <h3 className="m-0 flex items-center gap-2 text-[17px] font-bold">
        <Icon name="familiar" size={18} /> Connect Kiro
      </h3>
      <p className="my-1 text-[13px]">Kiro CLI is the only thing on your computer. Make a key, paste the config below into <span className="font-mono">{KIRO_CONFIG_PATH}</span>, and Kiro can read your Crypts, send your Familiar, and report progress here.</p>
      {made ? (
        <div className="mt-1">
          <pre className="m-0 max-h-48 overflow-auto bg-parch-50 px-2 py-1 font-mono text-[12px] leading-snug">{config}</pre>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Btn tone="moss" onClick={() => void navigator.clipboard?.writeText(config).then(() => setCopied(true), () => setCopied(false))}>
              {copied ? "Copied" : "Copy config"}
            </Btn>
            <Btn onClick={() => (setMade(null), setCopied(false))}>Done</Btn>
          </div>
          <p className="mt-1 text-[12px]">The key is shown only now. Then, in your project folder, run Kiro and ask: <i>{KIRO_FIRST_PROMPT}</i></p>
        </div>
      ) : (
        <Btn
          tone="moss"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setNote(null);
            void newKiroKey(realmId).then((r) => {
              setBusy(false);
              if (r.ok) {
                setMade({ token: r.data.token, realmName: r.data.realmName });
                refresh();
              } else setNote(r.message);
            });
          }}
        >
          {busy ? "Making a key…" : "Make a key for Kiro"}
        </Btn>
      )}
      {note && <p className="mt-1 text-[13px] text-crimson-700">{note}</p>}
      {keys.length > 0 && (
        <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-2 bg-parch-50 px-2 py-1 text-[13px]">
              <span className="min-w-0 flex-1">
                {k.label} · made {new Date(k.createdAt).toLocaleDateString()}
              </span>
              <Sure ask="Revoke" title="Kiro stops working with this key at once" onYes={() => void revokeKiroKey(k.id).then(refresh)}>
                Revoke
              </Sure>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MeTab({ v }: { v: CompanyView }) {
  const me = useUi((s) => s.me);
  const teams = myTeams(v);
  return (
    <>
      <ConnectKiro />
      <p className="mb-2 mt-0 text-[14px]">{v.sandbox ? "You're a guest in the Demo Realm." : me ? `Signed in ${me.player.via === "google" ? "with Google" : `with GitHub as @${me.player.login}`}.` : ""}</p>
      <Label>Your roles</Label>
      <ul className="m-0 mb-3 flex list-none flex-col gap-1 p-0 text-[15px]">
        {myRoles(v).map((r) => (
          <li key={r} className="bg-parch-50 px-2 py-1">
            {r}
          </li>
        ))}
      </ul>
      <Label>Your teams</Label>
      {teams.length === 0 && <p className="text-[14px]">You aren't in a team yet. Ask a project manager to add you or to send you an invite.</p>}
      {teams.map(({ team, project }) => (
        <div key={team.id} className="mb-2 bg-parch-50 px-2 py-2 text-[14px]">
          <div className="flex items-center gap-2 text-[16px] font-semibold">
            <Icon name="flag" size={18} />
            {team.name}
            <span className="text-[13px] font-normal text-parch-700">{project ? ` · in ${project.name}` : " · from GitHub"}</span>
          </div>
          {project && (
            <div>
              <b>Managers:</b> {project.managers.map((m) => m.name).join(", ") || "none yet"}
            </div>
          )}
          <div>
            <b>Guildmasters:</b> {team.members.filter((m) => m.lead).map((m) => m.name).join(", ") || "none yet"}
          </div>
          <div className="text-parch-700">
            <b>Members:</b> {team.members.map((m) => (m.id === v.you ? "you" : m.name)).join(", ")}
          </div>
          {project && project.repos.length > 0 && (
            <div>
              <b>Crypts:</b> {project.repos.join(", ")}
            </div>
          )}
        </div>
      ))}
    </>
  );
}

export function CompanyTab() {
  const tick = useUi((s) => s.companyTick);
  const [v, loading, again] = useRequest<CompanyView>(() => game.request({ kind: "company" }), [tick]);
  const [chosen, setChosen] = useState<PortalTab | null>(null);
  // Right after entering, the world may not have answered yet: ask again a few times before giving up.
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (v || loading || tries >= 5) return;
    const t = window.setTimeout(() => (setTries((n) => n + 1), again()), 1200);
    return () => window.clearTimeout(t);
  }, [v, loading, tries, again]);
  if (!v) return <p className="px-2 py-3 text-[15px]">{loading || tries < 5 ? "Opening the charter…" : "There's no company to show here."}</p>;
  const tabs = portalTabs(v);
  const tab = chosen && tabs.includes(chosen) ? chosen : tabs[0]!;
  return (
    <div>
      <div role="tablist" aria-label="Your portal" className="mb-2 flex flex-wrap gap-1 border-b-[3px] border-ink/30 pb-2">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`portal-tab-${t}`}
            aria-selected={t === tab}
            aria-controls="portal-panel"
            onClick={() => setChosen(t)}
            className={`cursor-pointer border-[3px] border-ink px-3 py-0.5 font-ui text-[14px] font-semibold text-ink focus-visible:outline-2 focus-visible:outline-gold-300 ${t === tab ? "bg-gold-300" : "bg-parch-100 hover:bg-parch-50"}`}
          >
            {PORTAL_TAB_LABELS[t]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="portal-panel" aria-labelledby={`portal-tab-${tab}`} className="max-h-[58vh] overflow-auto pr-1 scrollbar-pixel">
        {tab === "admin" ? <AdminTab v={v} /> : tab === "projects" ? <ProjectsTab v={v} /> : tab === "team" ? <TeamTab v={v} /> : <MeTab v={v} />}
        <p className="mt-2 text-[12px] text-parch-700">{v.companyMode ? "Your company's GitHub App reads the code. A project's Crypts open to its teams, managers, and admins, and to nobody else." : "Roles here organize people. They never open a repository: a Crypt always needs read access on GitHub too."}</p>
      </div>
    </div>
  );
}
