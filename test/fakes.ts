import { encodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { TEXTILE_CELO, USDT } from "../src/tokens.js";
import type { Quote } from "../src/textile.js";
import type { AgentWallet, Call } from "../src/payout.js";

export const WALLET = "0x9999999999999999999999999999999999999999" as Address;
export const NOW = Date.parse("2026-11-26T12:00:00Z");

export function goodQuote(over: Partial<Quote["quote"]> = {}, sell = 10_000_000n, buy = 14_200_000_000n): Quote {
  return {
    rfqId: "rfq_1", claimToken: "rfqc_1", status: "quoted",
    quote: { sellAmount: sell.toString(), buyAmount: buy.toString(), feeAmount: "2000", takerPays: sell.toString(),
      expiresAt: new Date(NOW + 60_000).toISOString(), reactor: TEXTILE_CELO.reactor, taker: WALLET, ...over },
    transactions: {
      approval: { to: USDT.address, value: "0", data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [TEXTILE_CELO.reactor, sell] }) },
      swap: { to: TEXTILE_CELO.reactor, value: "0", data: "0xdeadbeef" as Hex },
    },
  };
}

export class FakeTextile {
  calls: string[] = [];
  constructor(public quote: Quote | ((n: number) => Quote) = goodQuote(), public previewBuy = 14_200_000_000n) {}
  async preview() { this.calls.push("preview"); return { status: "preview", buyAmount: this.previewBuy.toString() }; }
  async request() { this.calls.push("request"); return typeof this.quote === "function" ? this.quote(this.calls.length) : this.quote; }
  async submit() { this.calls.push("submit"); return {}; }
  async cancel() { this.calls.push("cancel"); return {}; }
}

export class FakeWallet implements AgentWallet {
  address = WALLET; batches: Call[][] = [];
  async execute(calls: Call[]) { this.batches.push(calls); return ("0x" + "ab".repeat(32)) as Hex; }
  async takerProof() { return undefined; }
}
