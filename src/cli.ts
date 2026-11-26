#!/usr/bin/env node
// payroll-tab CLI. State lives in ./tab (policy.json, state.json, ledger.jsonl). Secrets come from the environment only.
//   init <perPayoutUSDT> <dailyCapUSDT> <payeeHoldHours> [offlineBalanceUSDT]   create a tab
//   payee <name> <0xaddress> <token>                          add or change a payee (a new address waits out the hold)
//   quote <USDT> <token>                                      indicative price, no wallet
//   pay <payoutId> <payee> <USDT> [note] [--dry-run]          pay through policy -> Textile -> wallet
//   approve <payoutId>                                        owner: pay a held payout (soft limits only)
//   reject <payoutId>                                         owner: refuse a held payout for good
//   freeze | unfreeze                                         kill switch
//   ledger                                                    print + verify the hash chain
// Env for pay/approve: SESSION_JSON (serialized session), SESSION_KEY, and TEXTILE_API_KEY or PROOF_KEY (the wallet's admin key).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Address, Hex } from "viem";
import { setPayee, validate, type Policy, type State } from "./policy.js";
import { Ledger } from "./ledger.js";
import { Textile } from "./textile.js";
import { payout } from "./payout.js";
import { CELO_CHAIN_ID, USDT, payoutToken, toUnits, fromUnits } from "./tokens.js";

const DIR = process.env.TAB_DIR ?? "tab";
const J = (o: unknown) => JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v), 1);
const load = () => {
  const p = JSON.parse(readFileSync(`${DIR}/policy.json`, "utf8"));
  const s = JSON.parse(readFileSync(`${DIR}/state.json`, "utf8"));
  return { policy: { ...p, perPayout: BigInt(p.perPayout), dailyCap: BigInt(p.dailyCap) } as Policy,
    state: { ...s, spentToday: BigInt(s.spentToday), balance: BigInt(s.balance) } as State };
};
const save = (p: Policy, s: State) => { writeFileSync(`${DIR}/policy.json`, J(p)); writeFileSync(`${DIR}/state.json`, J(s)); };
const now = () => Math.floor(Date.now() / 1000);

async function main() {
  const [cmd, ...a] = process.argv.slice(2);
  const ledger = new Ledger(`${DIR}/ledger.jsonl`);
  if (cmd === "init") {
    mkdirSync(DIR, { recursive: true });
    if (existsSync(`${DIR}/policy.json`)) throw new Error("tab exists");
    const p: Policy = { perPayout: toUnits(a[0], 6), dailyCap: toUnits(a[1], 6), payeeHoldSecs: Math.round(Number(a[2]) * 3600), expiresAt: 0, payees: [] };
    const e = validate(p); if (e) throw new Error(e);
    save(p, { spentToday: 0n, spentDay: 0, frozen: false, balance: a[3] ? toUnits(a[3], 6) : 0n }); return console.log("tab created");
  }
  if (cmd === "quote") {
    const t = payoutToken(a[1]);
    const r = await new Textile().preview(CELO_CHAIN_ID, USDT.address, t.address, toUnits(a[0], 6));
    return console.log(r.status === "preview" ? `${a[0]} USDT -> ${fromUnits(BigInt(r.buyAmount), t.decimals)} ${t.symbol} (indicative)` : J(r));
  }
  const { policy, state } = load();
  if (cmd === "payee") {
    payoutToken(a[2]);
    const old = policy.payees.find((x) => x.name === a[0]);
    const p = setPayee(policy, a[0], a[1] as Address, a[2], now()); save(p, state);
    const reason = !old ? "added" : old.address.toLowerCase() !== a[1].toLowerCase() ? "address-changed: hold restarts" : "token-changed";
    ledger.append({ at: new Date().toISOString(), payoutId: `payee:${a[0]}`, payee: a[0], to: a[1], token: a[2], usdt: "0", decision: "payee", reason });
    return console.log(`${a[0]} usable from ${new Date(p.payees.find((x) => x.name === a[0])!.usableAt * 1000).toISOString()}`);
  }
  if (cmd === "reject") {
    const prior = ledger.find(a[0]);
    if (prior?.decision !== "hold") throw new Error("nothing held under that id");
    ledger.append({ at: new Date().toISOString(), payoutId: a[0], payee: prior.payee, to: prior.to, token: prior.token, usdt: prior.usdt, decision: "deny", reason: "owner-rejected" });
    return console.log("rejected");
  }
  if (cmd === "freeze" || cmd === "unfreeze") { save(policy, { ...state, frozen: cmd === "freeze" }); return console.log(cmd + " ok"); }
  if (cmd === "ledger") { console.log(readFileSync(ledger.path, "utf8")); return console.log(`chain ok: ${ledger.verify()} lines`); }
  if (cmd === "pay" || cmd === "approve") {
    // Without a session in the env the agent can still decide: a held or refused payout never needs the wallet.
    let wallet: any = { get address(): never { throw new Error("no session: set SESSION_JSON and SESSION_KEY to pay"); },
      execute: async () => { throw new Error("no session"); }, takerProof: async () => undefined, sessionExpiresAt: undefined };
    if (process.env.SESSION_JSON) {
      const { AltanaWallet, loadSession, client } = await import("./altana.js");
      const session = loadSession(JSON.parse(process.env.SESSION_JSON), process.env.SESSION_KEY as Hex);
      wallet = new AltanaWallet(session, client(), process.env.TEXTILE_API_KEY ? undefined : (process.env.PROOF_KEY as Hex));
    }
    const textile = new Textile(fetch, undefined, process.env.TEXTILE_API_KEY);
    const dryRun = a.includes("--dry-run");
    const args = a.filter((x) => x !== "--dry-run");
    const prior = cmd === "approve" ? ledger.find(args[0]) : undefined;
    if (cmd === "approve" && prior?.decision !== "hold") throw new Error("nothing held under that id");
    const req = cmd === "approve" ? { payoutId: args[0], payee: prior!.payee, usdt: BigInt(prior!.usdt), ownerApproved: true }
      : { payoutId: args[0], payee: args[1], usdt: toUnits(args[2], 6), note: args[3] };
    // the tab's balance = the wallet's on-chain USDT (with a session); offline it is the balance kept in state.json
    let bal = state.balance;
    if (process.env.SESSION_JSON) {
      const { createPublicClient, http, erc20Abi } = await import("viem");
      const { celo } = await import("viem/chains");
      bal = await createPublicClient({ chain: celo, transport: http() }).readContract({ address: USDT.address, abi: erc20Abi, functionName: "balanceOf", args: [wallet.address] });
    }
    const r = await payout(req, { policy, state: { ...state, balance: bal }, textile, wallet, ledger, nowMs: Date.now, dryRun });
    save(policy, r.state);
    return console.log(J(r.entry));
  }
  throw new Error("usage: see the header of src/cli.ts");
}
main().catch((e) => { console.error("error:", e.message); process.exit(1); });
