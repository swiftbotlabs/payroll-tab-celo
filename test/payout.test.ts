import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeFunctionData, erc20Abi } from "viem";
import { payout, type Deps } from "../src/payout.js";
import { Ledger } from "../src/ledger.js";
import { PAYOUT_TOKENS, TEXTILE_CELO } from "../src/tokens.js";
import type { Policy, State } from "../src/policy.js";
import { FakeTextile, FakeWallet, goodQuote, NOW } from "./fakes.js";

const ADA = "0x1111111111111111111111111111111111111111";
const policy = (): Policy => ({ perPayout: 20_000_000n, dailyCap: 50_000_000n, payeeHoldSecs: 3600, expiresAt: 0,
  payees: [{ name: "ada", address: ADA, token: "cNGN", usableAt: 0 }] });
const state = (): State => ({ spentToday: 0n, spentDay: 0, frozen: false, balance: 100_000_000n });
function deps(over: Partial<Deps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pt-"));
  const t = new FakeTextile(), w = new FakeWallet();
  const d: Deps = { policy: policy(), state: state(), textile: t as any, wallet: w, ledger: new Ledger(join(dir, "l.jsonl")), nowMs: () => NOW, ...over };
  return { d, t: (over.textile as any) ?? t, w: (over.wallet as FakeWallet) ?? w };
}

describe("payout", () => {
  it("pays: one atomic batch = approve, swap, transfer of exactly buyAmount to the payee", async () => {
    const { d, w, t } = deps();
    const r = await payout({ payoutId: "inv-1", payee: "ada", usdt: 10_000_000n }, d);
    expect(r.entry.decision).toBe("allow");
    expect(w.batches).toHaveLength(1);
    const [ap, sw, tr] = w.batches[0];
    expect(sw.to).toBe(TEXTILE_CELO.reactor);
    expect(tr.to).toBe(PAYOUT_TOKENS.cNGN.address);
    const dec = decodeFunctionData({ abi: erc20Abi, data: tr.data });
    expect(dec.functionName).toBe("transfer");
    expect(dec.args).toEqual([ADA, 14_200_000_000n]);
    expect(ap.to).toBe("0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e");
    expect(r.state.spentToday).toBe(10_000_000n);
    expect(t.calls).toEqual(["preview", "request", "submit"]);
  });
  it("the same payout id never pays twice", async () => {
    const { d, w } = deps();
    await payout({ payoutId: "inv-1", payee: "ada", usdt: 10_000_000n }, d);
    const again = await payout({ payoutId: "inv-1", payee: "ada", usdt: 10_000_000n, ownerApproved: true }, d);
    expect(w.batches).toHaveLength(1);
    expect(again.entry.seq).toBe(1);
  });
  it("over the cap: held, nothing quoted; owner approval then pays it", async () => {
    const { d, w, t } = deps();
    const h = await payout({ payoutId: "inv-2", payee: "ada", usdt: 30_000_000n }, d);
    expect([h.entry.decision, h.entry.reason]).toEqual(["hold", "over-per-payout"]);
    expect(t.calls).toEqual([]);
    expect((await payout({ payoutId: "inv-2", payee: "ada", usdt: 30_000_000n }, d)).entry.decision).toBe("hold");
    t.quote = goodQuote({}, 30_000_000n, 42_600_000_000n); t.previewBuy = 42_600_000_000n;
    const p = await payout({ payoutId: "inv-2", payee: "ada", usdt: 30_000_000n, ownerApproved: true }, d);
    expect([p.entry.decision, p.entry.reason]).toEqual(["allow", "owner-approved"]);
    expect(w.batches).toHaveLength(1);
  });
  it("a bad quote is cancelled and refused, nothing is executed", async () => {
    const t = new FakeTextile(goodQuote({ reactor: "0x6666666666666666666666666666666666666666" as any }));
    const { d, w } = deps({ textile: t as any });
    const r = await payout({ payoutId: "inv-3", payee: "ada", usdt: 10_000_000n }, d);
    expect(r.entry.decision).toBe("deny");
    expect(r.entry.reason).toMatch(/^quote-rejected:unknown reactor/);
    expect(t.calls).toContain("cancel");
    expect(w.batches).toHaveLength(0);
  });
  it("a worse firm price than the preview (beyond 1%) is refused", async () => {
    const t = new FakeTextile(goodQuote({}, 10_000_000n, 14_000_000_000n), 14_200_000_000n);
    const { d, w } = deps({ textile: t as any });
    expect((await payout({ payoutId: "inv-4", payee: "ada", usdt: 10_000_000n }, d)).entry.reason).toMatch(/buyAmount below our floor/);
    expect(w.batches).toHaveLength(0);
  });
  it("dry run builds the batch, executes nothing and does not count as paid", async () => {
    const { d, w, t } = deps({ dryRun: true });
    const r = await payout({ payoutId: "inv-5", payee: "ada", usdt: 10_000_000n }, d);
    expect(r.entry.decision).toBe("dry-run");
    expect(r.calls).toHaveLength(3);
    expect(w.batches).toHaveLength(0);
    expect(t.calls).toContain("cancel");
    d.dryRun = false;
    expect((await payout({ payoutId: "inv-5", payee: "ada", usdt: 10_000_000n }, d)).entry.decision).toBe("allow");
  });
  it("frozen tab refuses before any network call", async () => {
    const { d, t } = deps({ state: { ...state(), frozen: true } });
    expect((await payout({ payoutId: "inv-6", payee: "ada", usdt: 1_000_000n }, d)).entry.reason).toBe("frozen");
    expect(t.calls).toEqual([]);
  });
  it("ledger is hash-chained: an edit is detected", async () => {
    const { d } = deps();
    await payout({ payoutId: "a", payee: "ada", usdt: 1_000_000n }, d);
    await payout({ payoutId: "b", payee: "eve", usdt: 1_000_000n }, d);
    expect(d.ledger.verify()).toBe(2);
    const raw = readFileSync(d.ledger.path, "utf8").replace('"usdt":"1000000"', '"usdt":"9000000"');
    writeFileSync(d.ledger.path, raw);
    expect(() => d.ledger.verify()).toThrow(/broken/);
  });
});
