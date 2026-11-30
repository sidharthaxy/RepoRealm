import { randomBytes, randomInt } from "node:crypto";

/**
 * The device flow for `rr login` (RFC 8628 in spirit): the CLI gets a device code and a
 * short user code; the Player approves the user code in the browser while signed in; the
 * CLI's poll then receives a Repo_Token once. Pending codes live in memory (one instance).
 */

const ALPHABET = "BCDFGHJKLMNPQRSTVWXZ"; // no vowels: no accidental words, no 0/O or 1/I
const EXPIRES_MS = 10 * 60_000;
export const POLL_INTERVAL_S = 5;

interface Pending {
  deviceCode: string;
  userCode: string;
  label: string;
  /** When `rr login` asked (epoch ms). */
  createdAt: number;
  expiresAt: number;
  lastPollAt: number;
  /** Set once approved; handed out on the next poll, then forgotten. */
  result?: { token: string; realmId: string; realmName: string };
  denied?: boolean;
}

export type PollResult =
  | { status: "pending" }
  | { status: "slow_down" }
  | { status: "denied" }
  | { status: "expired" }
  | { status: "approved"; token: string; realmId: string; realmName: string };

export class DeviceFlow {
  private byDevice = new Map<string, Pending>();
  private byUser = new Map<string, Pending>();

  constructor(private now: () => number = Date.now) {}

  start(label: string): { deviceCode: string; userCode: string; expiresIn: number; interval: number } {
    this.sweep();
    if (this.byDevice.size > 10_000) throw new Error("too many pending logins");
    const deviceCode = randomBytes(32).toString("base64url");
    let userCode = "";
    do {
      const pick = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
      userCode = `${pick()}-${pick()}`;
    } while (this.byUser.has(userCode));
    const p: Pending = { deviceCode, userCode, label: label.slice(0, 80) || "rr CLI", createdAt: this.now(), expiresAt: this.now() + EXPIRES_MS, lastPollAt: 0 };
    this.byDevice.set(deviceCode, p);
    this.byUser.set(userCode, p);
    return { deviceCode, userCode, expiresIn: EXPIRES_MS / 1000, interval: POLL_INTERVAL_S };
  }

  /**
   * The pending login for a user code typed in the browser (case and dash insensitive): the
   * terminal that asked and when, so the Player can tell it is theirs before approving.
   */
  lookup(userCode: string): { label: string; createdAt: string } | null {
    const p = this.byUser.get(normalize(userCode));
    if (!p || p.expiresAt < this.now() || p.result || p.denied) return null;
    return { label: p.label, createdAt: new Date(p.createdAt).toISOString() };
  }

  approve(userCode: string, result: { token: string; realmId: string; realmName: string }): boolean {
    const p = this.byUser.get(normalize(userCode));
    if (!p || p.expiresAt < this.now() || p.result || p.denied) return false;
    p.result = result;
    return true;
  }

  deny(userCode: string): boolean {
    const p = this.byUser.get(normalize(userCode));
    if (!p || p.result) return false;
    p.denied = true;
    return true;
  }

  poll(deviceCode: string): PollResult {
    const p = this.byDevice.get(deviceCode);
    if (!p || p.expiresAt < this.now()) {
      if (p) this.forget(p);
      return { status: "expired" };
    }
    const t = this.now();
    if (t - p.lastPollAt < (POLL_INTERVAL_S * 1000) / 2) return { status: "slow_down" };
    p.lastPollAt = t;
    if (p.denied) {
      this.forget(p);
      return { status: "denied" };
    }
    if (!p.result) return { status: "pending" };
    this.forget(p);
    return { status: "approved", ...p.result };
  }

  private forget(p: Pending): void {
    this.byDevice.delete(p.deviceCode);
    this.byUser.delete(p.userCode);
  }

  private sweep(): void {
    const t = this.now();
    for (const p of this.byDevice.values()) if (p.expiresAt < t) this.forget(p);
  }
}

export function normalize(userCode: string): string {
  const s = userCode.toUpperCase().replace(/[^A-Z]/g, "");
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : s;
}

/** One-time codes that carry a fresh session from the OAuth callback back to the browser. */
export class LoginCodes {
  private codes = new Map<string, { session: string; expiresAt: number }>();
  constructor(private now: () => number = Date.now) {}

  issue(session: string): string {
    for (const [k, v] of this.codes) if (v.expiresAt < this.now()) this.codes.delete(k);
    const code = randomBytes(24).toString("base64url");
    this.codes.set(code, { session, expiresAt: this.now() + 60_000 });
    return code;
  }

  redeem(code: string): string | null {
    const v = this.codes.get(code);
    this.codes.delete(code);
    if (!v || v.expiresAt < this.now()) return null;
    return v.session;
  }
}
