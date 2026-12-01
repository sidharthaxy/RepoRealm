import type { Logger } from "pino";
import type { Db } from "../db.ts";
import type { GitHubApi } from "../github/api.ts";
import { realmIdFor, syncRealm } from "../github/sync.ts";
import { EventQueue } from "../runtime/EventQueue.ts";
import { RealmRuntime, realScheduler, type Scheduler } from "../runtime/RealmRuntime.ts";
import { RealmHost } from "./RealmHost.ts";

/** A loaded GitHub Realm nobody has used for this long, with no one in it, is unloaded. */
export const IDLE_UNLOAD_MS = 15 * 60_000;

/**
 * Every Realm this Server runs: the bundled Demo_Realm (always, in memory) and the GitHub
 * Realms in the database, loaded on first use by a member and unloaded when idle.
 */
export class Realms {
  readonly demo: RealmRuntime;
  private hosts = new Map<string, Promise<RealmHost | null>>();
  /** Hosts that finished loading, for the idle sweep. */
  private ready = new Map<string, RealmHost>();
  /** When each Realm was last asked for (epoch ms). */
  private used = new Map<string, number>();
  /**
   * Webhook changes for Realms that aren't loaded, written straight to the database one at a
   * time per Realm (the serial Event_Queue while there is no host). A load waits for them.
   */
  private offline = new Map<string, EventQueue>();
  private syncing = new Map<number, Promise<string>>();
  private stops: (() => void)[] = [];

  constructor(
    private deps: { db: Db | null; gh: GitHubApi | null; log: Logger; allowDebug: boolean; scheduler?: Scheduler; now?: () => number; idleUnloadMs?: number },
  ) {
    this.demo = new RealmRuntime(deps.scheduler ?? realScheduler, { allowDebug: deps.allowDebug, clock: () => this.now() });
  }

  /** Whether GitHub Realms are available (a database and a GitHub App or fixture are configured). */
  get enabled(): boolean {
    return !!this.deps.db && !!this.deps.gh;
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  start(): void {
    this.demo.start();
    this.stops.push((this.deps.scheduler ?? realScheduler).every(60_000, () => this.sweep()));
  }

  async stop(): Promise<void> {
    for (const s of this.stops.splice(0)) s();
    this.demo.stop();
    for (const p of this.hosts.values()) (await p.catch(() => null))?.stop();
    this.hosts.clear();
    this.ready.clear();
    this.used.clear();
  }

  /**
   * A GitHub Realm's host, loading it if needed. Callers check that the Player belongs to the
   * Realm first (`hostForMember`), or hold a Repo_Token issued to a member.
   */
  host(realmId: string): Promise<RealmHost | null> {
    const { db, gh } = this.deps;
    if (!db || !gh || realmId === "demo") return Promise.resolve(null);
    this.used.set(realmId, this.now());
    let p = this.hosts.get(realmId);
    if (!p) {
      // Webhook changes written while the Realm was unloaded go in first.
      const pending = this.offline.get(realmId)?.idle() ?? Promise.resolve();
      p = pending.then(() => RealmHost.load(realmId, { db, gh, log: this.deps.log, allowDebug: this.deps.allowDebug, scheduler: this.deps.scheduler, now: this.deps.now }));
      const mine = p;
      // Don't cache a failure or a Realm that doesn't exist yet.
      p.then(
        (h) => {
          if (h && this.hosts.get(realmId) === mine) this.ready.set(realmId, h);
          else if (!h && this.hosts.get(realmId) === mine) this.hosts.delete(realmId);
        },
        () => {
          if (this.hosts.get(realmId) === mine) this.hosts.delete(realmId);
        },
      );
      this.hosts.set(realmId, p);
    }
    return p;
  }

  /** A Realm's host for one of its members: membership is checked before anything is loaded (rule 5). */
  async hostForMember(realmId: string, playerId: string): Promise<RealmHost | null> {
    const { db } = this.deps;
    if (!db || !this.enabled || realmId === "demo") return null;
    const member = await db.orgMember.findUnique({ where: { realmId_playerId: { realmId, playerId } }, select: { playerId: true } });
    return member ? this.host(realmId) : null;
  }

  /** The loaded host for a Realm, if any (webhooks for Realms nobody is in don't load them). */
  async loaded(realmId: string): Promise<RealmHost | null> {
    return (await this.hosts.get(realmId)?.catch(() => null)) ?? null;
  }

  /**
   * Route a webhook's change: through the Realm's Event_Queue when its host is loaded (or
   * loading), else persisted directly without loading it. The job is queued before this
   * returns its promise, so a request that arrives after the webhook's answer comes after it.
   */
  forRealm(realmId: string, onHost: (host: RealmHost) => Promise<void>, persistOnly: (db: Db, gh: GitHubApi) => Promise<void>): Promise<void> {
    const { db, gh } = this.deps;
    if (!db || !gh) return Promise.resolve();
    const p = this.hosts.get(realmId);
    if (p) return p.then((h) => (h ? onHost(h) : this.runOffline(realmId, () => persistOnly(db, gh))));
    return this.runOffline(realmId, () => persistOnly(db, gh));
  }

  private runOffline(realmId: string, job: () => Promise<void>): Promise<void> {
    let q = this.offline.get(realmId);
    if (!q) {
      q = new EventQueue();
      this.offline.set(realmId, q);
    }
    const queue = q;
    return queue.run(job).finally(() => {
      if (queue.size === 0 && this.offline.get(realmId) === queue) this.offline.delete(realmId);
    });
  }

  /**
   * Unload GitHub Realms nobody has asked for in `idleUnloadMs`: no Players in the world (grace
   * periods included), no Familiar_Bridge, nothing queued. The Demo_Realm is never unloaded.
   */
  sweep(now = this.now()): string[] {
    const idle = this.deps.idleUnloadMs ?? IDLE_UNLOAD_MS;
    const out: string[] = [];
    for (const realmId of this.used.keys()) if (!this.hosts.has(realmId)) this.used.delete(realmId);
    for (const [realmId, host] of this.ready) {
      if (now - (this.used.get(realmId) ?? 0) < idle) continue;
      if (host.runtime.playerCount() > 0 || host.runtime.connectedPlayers().length > 0 || host.familiars.count() > 0 || host.queue.size > 0) continue;
      this.hosts.delete(realmId);
      this.ready.delete(realmId);
      this.used.delete(realmId);
      host.stop();
      out.push(realmId);
    }
    if (out.length) this.deps.log.info({ realms: out }, "unloaded idle realms");
    return out;
  }

  /**
   * Sync an installation from GitHub. A loaded Realm syncs through its Event_Queue; a new
   * one syncs directly, once at a time per installation.
   */
  async syncInstallation(installationId: number, accountId?: number): Promise<string> {
    const { db, gh } = this.deps;
    if (!db || !gh) throw new Error("GitHub Realms are not configured");
    if (accountId !== undefined) {
      const host = await this.loaded(realmIdFor(accountId));
      if (host) {
        await host.resync();
        return host.realmId;
      }
    }
    let p = this.syncing.get(installationId);
    if (!p) {
      p = syncRealm(db, gh, installationId).then(async (r) => {
        const host = await this.loaded(r.realmId);
        if (host) await host.resync();
        return r.realmId;
      });
      p.finally(() => this.syncing.delete(installationId)).catch(() => undefined);
      this.syncing.set(installationId, p);
    }
    return p;
  }

  /** An installation was removed: unload its Realm and forget its installation id. */
  async uninstall(accountId: number): Promise<void> {
    const realmId = realmIdFor(accountId);
    const host = await this.loaded(realmId);
    if (host) {
      for (const pid of host.runtime.connectedPlayers()) host.runtime.kick(pid, "RepoRealm was uninstalled from this organization.");
      host.stop();
      this.hosts.delete(realmId);
      this.ready.delete(realmId);
      this.used.delete(realmId);
    }
    await this.deps.db?.realm.updateMany({ where: { id: realmId }, data: { installationId: null } });
  }
}
