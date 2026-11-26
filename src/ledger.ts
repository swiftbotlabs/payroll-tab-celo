// Append-only payout ledger (JSONL). Each line carries the sha256 of the previous line, so an edited history shows.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Entry = {
  seq: number; at: string; payoutId: string; payee: string; to: string; token: string;
  usdt: string; decision: string; reason: string; rfqId?: string; buyAmount?: string; tx?: string; note?: string; prev: string;
};

const h = (s: string) => createHash("sha256").update(s).digest("hex");

export class Ledger {
  constructor(public path: string) {}
  lines(): Entry[] {
    if (!existsSync(this.path)) return [];
    return readFileSync(this.path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  }
  /** Throws if any line's prev hash does not match the line before it. */
  verify(): number {
    const raw = existsSync(this.path) ? readFileSync(this.path, "utf8").split("\n").filter(Boolean) : [];
    let prev = "genesis";
    raw.forEach((l, i) => { const e = JSON.parse(l); if (e.prev !== prev || e.seq !== i + 1) throw new Error(`ledger broken at line ${i + 1}`); prev = h(l); });
    return raw.length;
  }
  append(e: Omit<Entry, "seq" | "prev">): Entry {
    mkdirSync(dirname(this.path), { recursive: true });
    const raw = existsSync(this.path) ? readFileSync(this.path, "utf8").split("\n").filter(Boolean) : [];
    const full: Entry = { seq: raw.length + 1, ...e, prev: raw.length ? h(raw[raw.length - 1]) : "genesis" };
    appendFileSync(this.path, JSON.stringify(full) + "\n");
    return full;
  }
  /** The final entry for a payout id, if it was already decided (idempotency: never pay the same id twice). */
  find(payoutId: string): Entry | undefined {
    return this.lines().filter((x) => x.payoutId === payoutId && x.decision !== "error").pop();
  }
}
