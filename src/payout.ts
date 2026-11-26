// One payout: policy check -> Textile quote (USDT -> the payee's stablecoin) -> fail-closed quote check ->
// one atomic batch from the agent wallet [approve, swap, transfer to payee] -> ledger line.
import { encodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { check, findPayee, record, type Policy, type State } from "./policy.js";
import { checkQuote, type Textile, type TakerProof, type Tx } from "./textile.js";
import { CELO_CHAIN_ID, USDT, payoutToken } from "./tokens.js";
import type { Ledger, Entry } from "./ledger.js";

export type Call = { to: Address; data: Hex; value: bigint };

export interface AgentWallet {
  address: Address;
  /** Run all calls in ONE transaction (all or nothing). Returns the tx hash. */
  execute(calls: Call[]): Promise<Hex>;
  /** EIP-712 TakerControl proof for Textile (admin key), or undefined when an API key is used. */
  takerProof(chainId: number): Promise<TakerProof | undefined>;
  sessionExpiresAt?: number;
}

export type PayoutRequest = { payoutId: string; payee: string; usdt: bigint; note?: string; ownerApproved?: boolean };

export type Deps = {
  policy: Policy; state: State; textile: Textile; wallet: AgentWallet; ledger: Ledger;
  nowMs: () => number; slippageBps?: number; dryRun?: boolean; chainId?: number;
};

export type Result = { entry: Entry; state: State; calls?: Call[] };

const ID = /^[A-Za-z0-9._:-]{1,64}$/;
const toCall = (t: Tx): Call => ({ to: t.to, data: t.data, value: BigInt(t.value) });

export async function payout(req: PayoutRequest, d: Deps): Promise<Result> {
  if (!ID.test(req.payoutId)) throw new Error("payoutId: 1-64 of A-Z a-z 0-9 . _ : -");
  const prior = d.ledger.find(req.payoutId);
  // Idempotency: a paid or refused id is final; a held id moves only with the owner's approval; dry runs never count.
  if (prior && (prior.decision === "allow" || prior.decision === "deny")) return { entry: prior, state: d.state };
  if (prior && prior.decision === "hold" && !req.ownerApproved) return { entry: prior, state: d.state };

  const now = Math.floor(d.nowMs() / 1000);
  const payee = findPayee(d.policy, req.payee);
  const base = { at: new Date(d.nowMs()).toISOString(), payoutId: req.payoutId, payee: req.payee, to: payee?.address ?? "",
    token: payee?.token ?? "", usdt: req.usdt.toString(), note: req.note };
  const dec = check(d.policy, d.state, { payee: req.payee, amount: req.usdt, now, sessionExpiresAt: d.wallet.sessionExpiresAt, ownerApproved: req.ownerApproved });
  if (dec.kind !== "allow") return { entry: d.ledger.append({ ...base, decision: dec.kind, reason: dec.reason }), state: d.state };

  const chainId = d.chainId ?? CELO_CHAIN_ID;
  const tok = payoutToken(payee!.token);
  const pv = await d.textile.preview(chainId, USDT.address, tok.address, req.usdt);
  if (pv?.status !== "preview" || !pv?.buyAmount) return { entry: d.ledger.append({ ...base, decision: "deny", reason: `no-preview:${pv?.reason ?? pv?.status}` }), state: d.state };
  const minBuy = (BigInt(pv.buyAmount) * BigInt(10_000 - (d.slippageBps ?? 100))) / 10_000n;

  const proof = await d.wallet.takerProof(chainId);
  const q = await d.textile.request(chainId, USDT.address, tok.address, req.usdt, d.wallet.address, proof);
  if (q.status !== "quoted") return { entry: d.ledger.append({ ...base, decision: "deny", reason: `no-quote:${(q as any).reason ?? q.status}` }), state: d.state };
  const bad = checkQuote(q, { taker: d.wallet.address, sellToken: USDT.address, buyToken: tok.address, maxSell: req.usdt, minBuy, now: d.nowMs() });
  if (bad) {
    await d.textile.cancel(q.rfqId, q.claimToken).catch(() => {});
    return { entry: d.ledger.append({ ...base, decision: "deny", reason: `quote-rejected:${bad}`, rfqId: q.rfqId }), state: d.state };
  }
  const buy = BigInt(q.quote.buyAmount);
  const calls: Call[] = [
    ...(q.transactions.approval ? [toCall(q.transactions.approval)] : []),
    toCall(q.transactions.swap),
    { to: tok.address, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [payee!.address, buy] }) },
  ];
  if (d.dryRun) {
    await d.textile.cancel(q.rfqId, q.claimToken).catch(() => {});
    return { entry: d.ledger.append({ ...base, decision: "dry-run", reason: "", rfqId: q.rfqId, buyAmount: buy.toString() }), state: d.state, calls };
  }
  const tx = await d.wallet.execute(calls);
  await d.textile.submit(q.rfqId, q.claimToken, tx).catch(() => {}); // courtesy; settlement is reconciled on chain
  const state = record(d.state, BigInt(q.quote.takerPays), now);
  return { entry: d.ledger.append({ ...base, decision: "allow", reason: req.ownerApproved ? "owner-approved" : "", rfqId: q.rfqId, buyAmount: buy.toString(), tx }), state, calls };
}
