// Textile FX RFQ v2 client (https://fx-docs.textilecredit.com/api/v2/rfq.html) and a fail-closed check of every quote
// before anything is signed. The quote comes from a third party: we never trust its addresses, amounts or clock.
import { decodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { TEXTILE_CELO } from "./tokens.js";

export const TEXTILE_API = "https://api.textilecredit.com";

export type TakerProof = { nonce: Hex; issuedAt: number; signature: Hex };
export type Tx = { to: Address; data: Hex; value: string };
export type Quote = {
  rfqId: string; claimToken: string; status: string;
  quote: { sellAmount: string; buyAmount: string; feeAmount: string; takerPays: string; expiresAt: string; reactor: Address; taker: Address };
  transactions: { approval?: Tx | null; swap: Tx };
};

type Fetch = typeof fetch;

export class Textile {
  constructor(private f: Fetch = fetch, private base = TEXTILE_API, private apiKey?: string) {}

  private async post(path: string, body: unknown, timeoutMs: number, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { "Content-Type": "application/json", ...headers };
    if (this.apiKey) h.Authorization = `Bearer ${this.apiKey}`;
    const r = await this.f(this.base + path, { method: "POST", headers: h, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    const text = await r.text();
    if (text.length > 200_000) throw new Error(`textile ${path}: response too large`);
    let j: any;
    try { j = JSON.parse(text); } catch { throw new Error(`textile ${path}: HTTP ${r.status}, not JSON`); }
    if (!r.ok) throw new Error(`textile ${path}: HTTP ${r.status} ${String(j?.error?.code ?? j?.error ?? "").slice(0, 80)}`);
    return j.data;
  }

  /** Indicative price, no wallet, no lock. */
  preview(chainId: number, sellToken: Address, buyToken: Address, sellAmount: bigint) {
    return this.post("/v2/rfq/preview", { chainId, sellToken, buyToken, sellAmount: sellAmount.toString() }, 30_000);
  }

  /** Firm quote bound to `taker`. Blocks up to ~70 s by design (docs: set the client timeout to 75 s). */
  async request(chainId: number, sellToken: Address, buyToken: Address, sellAmount: bigint, taker: Address, takerProof?: TakerProof): Promise<Quote> {
    const body: Record<string, unknown> = { chainId, sellToken, buyToken, sellAmount: sellAmount.toString(), taker };
    if (takerProof && !this.apiKey) body.takerProof = takerProof;
    return this.post("/v2/rfq/request", body, 75_000);
  }

  submit(rfqId: string, claimToken: string, txHash: Hex) {
    return this.post(`/v2/rfq/${encodeURIComponent(rfqId)}/submit`, { txHash }, 30_000, { "X-Rfq-Claim": claimToken });
  }

  cancel(rfqId: string, claimToken: string) {
    return this.post(`/v2/rfq/${encodeURIComponent(rfqId)}/cancel`, {}, 30_000, { "X-Rfq-Claim": claimToken });
  }
}

/** EIP-712 TakerControl v1 (docs: api/v2/authentication.html "Proof of control"). Signed by the wallet's admin key. */
export function takerControlTypedData(taker: Address, chainId: number, nonce: Hex, issuedAt: number) {
  return {
    domain: { name: "Textile Taker Control", version: "1", chainId },
    types: { TakerControl: [
      { name: "taker", type: "address" }, { name: "chainId", type: "uint256" },
      { name: "nonce", type: "bytes32" }, { name: "issuedAt", type: "uint256" }] },
    primaryType: "TakerControl" as const,
    message: { taker, chainId: BigInt(chainId), nonce, issuedAt: BigInt(issuedAt) },
  };
}

export type Expect = {
  taker: Address; sellToken: Address; buyToken: Address;
  maxSell: bigint;          // what we asked to spend: takerPays may never exceed it
  minBuy: bigint;           // floor from the preview minus our slippage budget
  now: number;              // unix ms
  minTtlMs?: number;        // refuse a quote about to expire (default 15 s)
  reactor?: Address;
};

const eq = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Returns "" if the quote is safe to execute exactly as given, else the first reason it is not. */
export function checkQuote(q: Quote, x: Expect): string {
  const reactor = x.reactor ?? TEXTILE_CELO.reactor;
  if (q.status !== "quoted") return `status ${q.status}`;
  const Q = q.quote;
  if (!eq(Q.taker, x.taker)) return "quote is bound to another taker";
  if (!eq(Q.reactor, reactor)) return "unknown reactor";
  let pays: bigint, buy: bigint;
  try { pays = BigInt(Q.takerPays); buy = BigInt(Q.buyAmount); } catch { return "bad amounts"; }
  if (pays <= 0n || pays > x.maxSell) return "takerPays above what we asked to spend";
  if (buy < x.minBuy) return "buyAmount below our floor";
  const exp = Date.parse(Q.expiresAt);
  if (!Number.isFinite(exp) || exp - x.now < (x.minTtlMs ?? 15_000)) return "quote expires too soon";
  const sw = q.transactions?.swap;
  if (!sw || !eq(sw.to, reactor) || sw.value !== "0" || !/^0x[0-9a-fA-F]*$/.test(sw.data)) return "swap tx is not a zero-value call to the reactor";
  const ap = q.transactions.approval;
  if (ap) {
    if (!eq(ap.to, x.sellToken) || ap.value !== "0") return "approval is not on the sell token";
    try {
      const d = decodeFunctionData({ abi: erc20Abi, data: ap.data });
      if (d.functionName !== "approve") return "approval is not approve()";
      const [spender, amount] = d.args as [Address, bigint];
      if (!eq(spender, reactor)) return "approval spender is not the reactor";
      if (amount < pays || amount > x.maxSell) return "approval amount outside [takerPays, maxSell]";
    } catch { return "approval data does not decode"; }
  }
  return "";
}
