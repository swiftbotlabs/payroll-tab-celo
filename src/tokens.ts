// Celo mainnet addresses, copied from Textile FX's address book (fx-docs.textilecredit.com/protocol/address-book.html, read 2026-11-26).
// "Always verify against this page before interacting with a contract directly."
import type { Address } from "viem";

export const CELO_CHAIN_ID = 42220;

export const TEXTILE_CELO = {
  reactor: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3" as Address, // LimitOrderReactor
  feeController: "0x356f4FBe18893997D2F893AE8860eD6060b4521d" as Address, // 2 bps taker fee
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address,
};

export type Token = { symbol: string; address: Address; decimals: number; currency: string };

export const USDT: Token = { symbol: "USDT", address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", decimals: 6, currency: "USD" };

// Local stablecoins with a live <token> <-> USDT corridor on Celo.
export const PAYOUT_TOKENS: Record<string, Token> = {
  cNGN: { symbol: "cNGN", address: "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f", decimals: 6, currency: "NGN" },
  wBRL: { symbol: "wBRL", address: "0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0", decimals: 18, currency: "BRL" },
  wARS: { symbol: "wARS", address: "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D", decimals: 18, currency: "ARS" },
  wMXN: { symbol: "wMXN", address: "0x337E7456B420bD3481e7FA61fA9850343d610d34", decimals: 18, currency: "MXN" },
  wCOP: { symbol: "wCOP", address: "0x8a1D45e102e886510e891d2Ec656a708991e2D76", decimals: 18, currency: "COP" },
  IDRX: { symbol: "IDRX", address: "0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22", decimals: 2, currency: "IDR" },
};

export function payoutToken(symbol: string): Token {
  const t = PAYOUT_TOKENS[symbol];
  if (!t) throw new Error(`unsupported payout token ${symbol} (supported: ${Object.keys(PAYOUT_TOKENS).join(", ")})`);
  return t;
}

/** Parse a decimal string ("12.5") into base units, exactly, refusing extra precision. */
export function toUnits(amount: string, decimals: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(amount)) throw new Error(`bad amount ${amount}`);
  const [w, f = ""] = amount.split(".");
  if (f.length > decimals) throw new Error(`${amount} has more than ${decimals} decimals`);
  return BigInt(w) * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

export function fromUnits(v: bigint, decimals: number): string {
  const s = v.toString().padStart(decimals + 1, "0");
  const w = s.slice(0, s.length - decimals), f = s.slice(s.length - decimals).replace(/0+$/, "");
  return f ? `${w}.${f}` : w;
}
