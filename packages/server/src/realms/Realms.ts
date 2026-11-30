import type { Logger } from "pino";
import type { Db } from "../db.ts";
import type { GitHubApi } from "../github/api.ts";
import { realmIdFor, syncRealm } from "../github/sync.ts";
import { RealmRuntime, realScheduler, type Scheduler } from "../runtime/RealmRuntime.ts";
import { RealmHost } from "./RealmHost.ts";

/**
 * Every Realm this Server runs: the bundled Demo_Realm (always, in memory) and the GitHub
 * Realms in the database, loaded on first use.
 */
export class Realms {
  readonly demo: RealmRuntime;
  private hosts = new Map<string, Promise<RealmHost | null>>();
  private syncing = new Map<number, Promise<string>>();

  constructor(
    private deps: { db: Db | null; gh: GitHubApi | null; log: Logger; allowDebug: boolean; scheduler?: Scheduler; now?: () => number },
  ) {
    this.demo = new RealmRuntime(deps.scheduler ?? realScheduler, { allowDebug: deps.allowDebug });
  }

  /** Whether GitHub Realms are available (a database and a GitHub App or fixture are configured). */
  get enabled(): boolean {
    return !!this.deps.db && !!this.deps.gh;
  }

  start(): void {
    this.demo.start();
  }

  async stop(): Promise<void> {
    this.demo.stop();
    for (const p of this.hosts.values()) (await p.catch(() => null))?.stop();
    this.hosts.clear();
  }

  host(realmId: string): Promise<RealmHost | null> {
    const { db, gh } = this.deps;
    if (!db || !gh || realmId === "demo") return Promise.resolve(null);
    let p = this.hosts.get(realmId);
    if (!p) {
      p = RealmHost.load(realmId, { db, gh, log: this.deps.log, allowDebug: this.deps.allowDebug, scheduler: this.deps.scheduler, now: this.deps.now });
      // Don't cache a failure or a Realm that doesn't exist yet.
      p.then(
        (h) => {
          if (!h) this.hosts.delete(realmId);
        },
        () => this.hosts.delete(realmId),
      );
      this.hosts.set(realmId, p);
    }
    return p;
  }

  /** The loaded host for a Realm, if any (webhooks for Realms nobody is in don't load them). */
  async loaded(realmId: string): Promise<RealmHost | null> {
    return (await this.hosts.get(realmId)?.catch(() => null)) ?? null;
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
    }
    await this.deps.db?.realm.updateMany({ where: { id: realmId }, data: { installationId: null } });
  }
}
