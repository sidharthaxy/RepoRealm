import { useEffect, useState } from "react";
import { acceptInvite, deviceApprove, deviceDeny, deviceLookup, fetchMe, LOGIN_ERRORS, redeemLogin, sessionToken, signInOptions, signInUrl, signOut, type DeviceInfo, type Me } from "../net/account.ts";
import { useUi } from "../store/ui.ts";
import { inviteCodeIn } from "./companyModel.ts";
import { Btn, Panel } from "./Pixel.tsx";

const AFTER_LOGIN = "reporealm.afterLogin";
/** An invite link's code, kept for this tab through the GitHub sign-in. */
const INVITE = "reporealm.invite";

/** Load the signed-in Player into the store. */
export async function refreshMe(): Promise<Me | null> {
  const s = useUi.getState();
  if (!sessionToken()) {
    s.set({ me: null, meStatus: "signedOut" });
    return null;
  }
  s.set({ meStatus: "loading" });
  const me = await fetchMe();
  useUi.getState().set({ me, meStatus: me ? "signedIn" : "signedOut" });
  return me;
}

/** Go to GitHub, coming back to `returnTo` (a path on this site) afterwards. */
export function startSignIn(returnTo?: string, via: "github" | "google" = "github"): void {
  const url = signInUrl(via, sessionStorage.getItem(INVITE));
  if (!url) {
    useUi.getState().set({ notice: LOGIN_ERRORS.not_configured! });
    return;
  }
  if (returnTo) sessionStorage.setItem(AFTER_LOGIN, returnTo);
  location.href = url;
}

/** Use an invite link's code once signed in; before that, say what to do. */
async function openWaitingInvite(): Promise<void> {
  const code = sessionStorage.getItem(INVITE);
  if (!code) return;
  if (!sessionToken() || !useUi.getState().me) {
    useUi.getState().set({ notice: "You have an invite! Sign in with Google or GitHub to accept it. Any account works." });
    return;
  }
  const r = await acceptInvite(code);
  // A network hiccup keeps the invite for another try; an answer, good or bad, uses it up.
  if (!r.ok && r.status === 0) return useUi.getState().set({ notice: r.message });
  sessionStorage.removeItem(INVITE);
  if (r.ok) await refreshMe();
  useUi.getState().set({ notice: !r.ok ? r.message : r.data.outcome === "joined" ? `Welcome! You joined ${r.data.guildName} in ${r.data.realmName}.` : `Your invite to ${r.data.guildName} in ${r.data.realmName} is waiting for whoever sent it to confirm. Come back in a moment.` });
}

/** Handle `?login=`, `?login_error=`, `#invite=`, `/device`, and `?guest=1` when the page opens. */
export async function bootAccount(): Promise<void> {
  const s = useUi.getState();
  const invited = inviteCodeIn(location.hash);
  if (invited) {
    sessionStorage.setItem(INVITE, invited);
    history.replaceState(null, "", `${location.pathname}${location.search}`);
  }
  const params = new URLSearchParams(location.search);
  const code = params.get("login");
  const error = params.get("login_error");
  if (code || error) {
    params.delete("login");
    params.delete("login_error");
    history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
  }
  if (error) s.set({ notice: LOGIN_ERRORS[error] ?? "Sign-in didn't work. Try again." });
  if (code) {
    const problem = await redeemLogin(code);
    if (problem) s.set({ notice: problem });
    const after = sessionStorage.getItem(AFTER_LOGIN);
    sessionStorage.removeItem(AFTER_LOGIN);
    if (!problem && after?.startsWith("/") && !after.startsWith("//")) history.replaceState(null, "", after);
  }
  await refreshMe();
  await openWaitingInvite();
  if (location.pathname === "/device") useUi.getState().set({ screen: "device" });
  else if (params.get("guest") === "1") useUi.getState().set({ entry: { kind: "guest" }, screen: "world" });
}

/** The title screen's account area: sign in, pick a Realm, or install the App. */
export function AccountPanel() {
  const me = useUi((s) => s.me);
  const status = useUi((s) => s.meStatus);
  const set = useUi((s) => s.set);
  const enterRealm = (realmId: string) => {
    const token = sessionToken();
    if (!token) return;
    set({ entry: { kind: "player", realmId, token }, screen: "world", notice: null });
  };
  if (status === "loading" || status === "unknown") return <div className="ink-text-sm text-center text-[14px] text-parch-300">Checking your sign-in…</div>;
  if (!me) return <SignInButtons />;
  const name = me.player.name || me.player.login;
  return (
    <div className="flex flex-col gap-2">
      <div className="ink-text-sm text-center text-[14px] text-parch-100">
        Signed in as <b>{name}</b>
        {me.player.login ? ` (@${me.player.login})` : " with Google"}
      </div>
      {me.realms.length === 0 && me.player.via === "google" ? (
        <div className="ink-text-sm text-center text-[13px] text-parch-300">You aren't in a company yet. Ask your company admin or project manager to add your email, or to send you an invite link.</div>
      ) : me.realms.length === 0 ? (
        <div className="flex flex-col gap-2 text-center">
          <div className="ink-text-sm text-[13px] text-parch-300">You aren't in a company here yet. If yours uses RepoRealm, ask your admin or project manager for an invite link. To start one, install the GitHub App on your organization (or your own account) and choose its repositories.</div>
          <a className="btn btn-moss inline-flex justify-center" href={me.installUrl} target="_blank" rel="noreferrer">
            Install RepoRealm on GitHub
          </a>
          <Btn onClick={() => void refreshMe()}>I've installed it</Btn>
        </div>
      ) : (
        me.realms.map((r) => (
          <Btn key={r.id} tone="moss" onClick={() => enterRealm(r.id)} title={r.guilds.length ? `Your Guilds: ${r.guilds.map((g) => g.name).join(", ")}` : "You aren't in a team yet: you'll start in the Tavern"}>
            Enter {r.name}
          </Btn>
        ))
      )}
      <button
        className="ink-text-sm cursor-pointer border-0 bg-transparent text-[12px] text-parch-300 underline"
        onClick={() => {
          signOut();
          set({ me: null, meStatus: "signedOut", entry: null });
        }}
      >
        Sign out
      </button>
    </div>
  );
}

/** GitHub for developers; Google for everyone else, when the Server offers it (Requirement 56). */
function SignInButtons() {
  const [google, setGoogle] = useState(false);
  useEffect(() => {
    let live = true;
    void signInOptions().then((o) => live && setGoogle(o.google));
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="flex flex-col gap-2">
      <Btn onClick={() => startSignIn()} title="Sign in with your GitHub account">
        Sign in with GitHub
      </Btn>
      {google && (
        <>
          <Btn tone="moss" onClick={() => startSignIn(undefined, "google")} title="Sign in with your Google account">
            Sign in with Google
          </Btn>
          <div className="ink-text-sm text-center text-[12px] text-parch-300">Not a developer? Google works with an invite. Code stays behind GitHub's own access.</div>
        </>
      )}
    </div>
  );
}

/** A lookup's `createdAt` as local date and time, or null when missing or unreadable. */
function requestedAt(at: string | number | undefined): string | null {
  if (typeof at !== "string" && typeof at !== "number") return null;
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** `/device`: approve the code `rr login` printed, choosing which Realm the token is for. */
export function DeviceScreen() {
  const me = useUi((s) => s.me);
  const status = useUi((s) => s.meStatus);
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get("code") ?? "");
  const [realmId, setRealmId] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "busy" | "done" | "error"; text?: string }>({ kind: "idle" });
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const complete = code.replace(/[^a-z]/gi, "").length === 8;
  useEffect(() => {
    if (me && !realmId && me.realms[0]) setRealmId(me.realms[0].id);
  }, [me, realmId]);
  // Show which terminal asked for this code before anyone approves it.
  useEffect(() => {
    setDevice(null);
    if (!me || !complete) return;
    let live = true;
    void deviceLookup(code).then((r) => {
      if (live && r.ok) setDevice(r.data);
    });
    return () => {
      live = false;
    };
  }, [me, code, complete]);
  const leave = () => {
    history.replaceState(null, "", "/");
    useUi.getState().set({ screen: "title" });
  };
  const approve = async () => {
    setState({ kind: "busy" });
    const found = await deviceLookup(code);
    if (!found.ok) return setState({ kind: "error", text: found.message });
    const r = await deviceApprove(code, realmId);
    setState(r.ok ? { kind: "done", text: `Approved. Your terminal is now connected to ${r.data.realmName}. You can close this tab.` } : { kind: "error", text: r.message });
  };
  const deny = async () => {
    await deviceDeny(code);
    setState({ kind: "done", text: "Denied. The terminal won't get a token." });
  };
  return (
    <div className="flex h-full w-full items-center justify-center" style={{ background: "radial-gradient(ellipse at 50% 40%, #2a1e2e 0%, #0b0a10 100%)" }}>
      <Panel style="parchment" title="Connect the rr command" className="w-[min(480px,92vw)]">
        {status === "loading" || status === "unknown" ? (
          <p>Checking your sign-in…</p>
        ) : !me ? (
          <div className="flex flex-col gap-3">
            <p>Sign in with GitHub to approve this terminal.</p>
            <Btn tone="moss" onClick={() => startSignIn(`/device${code ? `?code=${encodeURIComponent(code)}` : ""}`)}>
              Sign in with GitHub
            </Btn>
          </div>
        ) : me.realms.length === 0 ? (
          <p>You aren't in any Realm yet. Install the RepoRealm GitHub App on an organization first.</p>
        ) : state.kind === "done" ? (
          <div className="flex flex-col gap-3">
            <p>{state.text}</p>
            <Btn onClick={leave}>Back to RepoRealm</Btn>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-[14px]">
              Code shown by <code>rr login</code>
              <input className="border-[3px] border-ink bg-parch-50 px-2 py-1 font-pixel text-[20px] uppercase tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH" autoFocus maxLength={12} />
            </label>
            <label className="flex flex-col gap-1 text-[14px]">
              Realm
              <select className="border-[3px] border-ink bg-parch-50 px-2 py-1 text-[16px]" value={realmId} onChange={(e) => setRealmId(e.target.value)}>
                {me.realms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            {device && (
              <div className="border-[3px] border-ink bg-parch-50 px-2 py-1 text-[14px]">
                {typeof device.label === "string" && device.label && (
                  <div>
                    Requested by <b>{device.label}</b>
                  </div>
                )}
                {requestedAt(device.createdAt) && <div className="text-parch-700">at {requestedAt(device.createdAt)}</div>}
                <div className="mt-1 font-semibold text-crimson-700">Only approve this if you just ran rr login on that machine.</div>
              </div>
            )}
            {state.kind === "error" && <p className="text-crimson-700">{state.text}</p>}
            <div className="flex gap-2">
              <Btn tone="moss" className="flex-1" disabled={state.kind === "busy" || !complete || !realmId} onClick={() => void approve()}>
                Approve
              </Btn>
              <Btn tone="crimson" className="flex-1" disabled={state.kind === "busy" || !code} onClick={() => void deny()}>
                Deny
              </Btn>
            </div>
            <p className="text-[12px] text-parch-700">Only approve a code you just saw in your own terminal. The token lets that machine report test and lint runs for you.</p>
          </div>
        )}
      </Panel>
    </div>
  );
}
