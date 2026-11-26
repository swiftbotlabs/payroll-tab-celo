import { describe, it, expect } from "vitest";
import { encodeFunctionData, erc20Abi } from "viem";
import { checkQuote, type Quote } from "../src/textile.js";
import { USDT, PAYOUT_TOKENS } from "../src/tokens.js";
import { goodQuote, WALLET, NOW } from "./fakes.js";

const X = { taker: WALLET, sellToken: USDT.address, buyToken: PAYOUT_TOKENS.cNGN.address, maxSell: 10_000_000n, minBuy: 14_000_000_000n, now: NOW };
const EVIL = "0x6666666666666666666666666666666666666666";

describe("checkQuote (planted bad quotes must all be refused)", () => {
  it("accepts a good quote", () => expect(checkQuote(goodQuote(), X)).toBe(""));
  const cases: Array<[string, (q: Quote) => void]> = [
    ["not quoted", (q) => (q.status = "no_quote")],
    ["other taker", (q) => (q.quote.taker = EVIL as any)],
    ["unknown reactor", (q) => (q.quote.reactor = EVIL as any)],
    ["pays more than asked", (q) => (q.quote.takerPays = "10000001")],
    ["buys less than floor", (q) => (q.quote.buyAmount = "13999999999")],
    ["expires in 5 s", (q) => (q.quote.expiresAt = new Date(NOW + 5000).toISOString())],
    ["swap to another contract", (q) => (q.transactions.swap.to = EVIL as any)],
    ["swap with value", (q) => (q.transactions.swap.value = "1")],
    ["approval on another token", (q) => (q.transactions.approval!.to = EVIL as any)],
    ["approval to another spender", (q) => (q.transactions.approval!.data = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [EVIL, 10_000_000n] }))],
    ["unlimited approval", (q) => (q.transactions.approval!.data = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [q.quote.reactor, 2n ** 256n - 1n] }))],
    ["approval is a transfer", (q) => (q.transactions.approval!.data = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [EVIL, 1n] }))],
    ["garbage amounts", (q) => (q.quote.buyAmount = "lots")],
  ];
  for (const [name, mut] of cases) it(`refuses: ${name}`, () => { const q = goodQuote(); mut(q); expect(checkQuote(q, X)).not.toBe(""); });
});
