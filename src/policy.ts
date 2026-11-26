// Payout policy: the same rules as Bar Tab (gno.land/r/.../bartab), written for an off-chain payout agent.
// Pure functions: no I/O, no clock. Amounts are USDT base units (6 decimals) on the funding side.
// Hard limits (Deny) are checked before soft limits (Hold); an owner approval lifts a Hold, never a Deny.
import type { Address } from "viem";

export type Kind = "allow" | "hold" | "deny";
export type Decision = { kind: Kind; reason: string };

export type Payee = {
  name: string;          // a-z 0-9 - _ , 1-32 chars
  address: Address;      // where their stablecoin goes
  token: string;         // payout token symbol, e.g. "cNGN"
  usableAt: number;      // unix s; a new payee or a changed address waits out the hold
};

export type Policy = {
  perPayout: bigint;     // largest single payout (USDT units) without approval
  dailyCap: bigint;      // total per UTC day without approval
  payeeHoldSecs: number; // wait before a new or changed payee address is usable
  expiresAt: number;     // unix s, 0 = never
  payees: Payee[];
};

export type State = { spentToday: bigint; spentDay: number; frozen: boolean; balance: bigint };

export type Request = { payee: string; amount: bigint; now: number; sessionExpiresAt?: number; ownerApproved?: boolean };

export const DAY = 86400;
export const MAX_PAYEES = 64;
export const dayOf = (t: number) => Math.floor(t / DAY);
export const spentOn = (s: State, now: number) => (s.spentDay === dayOf(now) ? s.spentToday : 0n);

export function findPayee(p: Policy, name: string): Payee | undefined {
  return p.payees.find((x) => x.name === name);
}

export function check(p: Policy, s: State, r: Request): Decision {
  if (s.frozen) return { kind: "deny", reason: "frozen" };
  if (p.expiresAt > 0 && r.now >= p.expiresAt) return { kind: "deny", reason: "policy-expired" };
  if (r.sessionExpiresAt && r.now >= r.sessionExpiresAt) return { kind: "deny", reason: "session-expired" };
  if (r.amount <= 0n) return { kind: "deny", reason: "bad-amount" };
  const payee = findPayee(p, r.payee);
  if (!payee) return { kind: "deny", reason: "unknown-payee" };
  if (r.amount > s.balance) return { kind: "deny", reason: "insufficient-balance" };
  const after = spentOn(s, r.now) + r.amount;
  if (r.ownerApproved) return { kind: "allow", reason: "" };
  if (r.now < payee.usableAt) return { kind: "hold", reason: "payee-hold" };
  if (r.amount > p.perPayout) return { kind: "hold", reason: "over-per-payout" };
  if (after > p.dailyCap) return { kind: "hold", reason: "over-daily-cap" };
  return { kind: "allow", reason: "" };
}

/** State after a payout of `amount` went out at `now`. Throws on misuse: a wrong ledger is worse than a failed run. */
export function record(s: State, amount: bigint, now: number): State {
  if (amount <= 0n || amount > s.balance) throw new Error("record: bad amount");
  return { ...s, spentToday: spentOn(s, now) + amount, spentDay: dayOf(now), balance: s.balance - amount };
}

const NAME = /^[a-z0-9_-]{1,32}$/;

export function validate(p: Policy): string {
  if (p.perPayout < 0n || p.dailyCap < 0n || p.payeeHoldSecs < 0 || p.expiresAt < 0) return "negative value";
  if (p.perPayout > p.dailyCap) return "per-payout cap above daily cap";
  if (p.payees.length > MAX_PAYEES) return `more than ${MAX_PAYEES} payees`;
  const names = new Set<string>(), addrs = new Set<string>();
  for (const x of p.payees) {
    if (!NAME.test(x.name)) return `bad payee name ${JSON.stringify(x.name)}`;
    if (!/^0x[0-9a-fA-F]{40}$/.test(x.address)) return `bad address for ${x.name}`;
    if (names.has(x.name)) return `duplicate payee ${x.name}`;
    if (addrs.has(x.address.toLowerCase())) return `duplicate address ${x.address}`;
    names.add(x.name); addrs.add(x.address.toLowerCase());
  }
  return "";
}

/** Add a payee or change one's address/token. A new address always restarts the hold. Same address + token: unchanged. */
export function setPayee(p: Policy, name: string, address: Address, token: string, now: number): Policy {
  const old = findPayee(p, name);
  if (old && old.address.toLowerCase() === address.toLowerCase() && old.token === token) return p;
  const usableAt = old && old.address.toLowerCase() === address.toLowerCase() ? old.usableAt : now + p.payeeHoldSecs;
  const next = { ...p, payees: [...p.payees.filter((x) => x.name !== name), { name, address, token, usableAt }] };
  const e = validate(next);
  if (e) throw new Error(e);
  return next;
}
