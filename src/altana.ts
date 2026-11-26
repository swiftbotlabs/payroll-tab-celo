// Altana adapter: the payout agent acts from a non-custodial Altana smart wallet (EIP-7702) under a session key the
// owner grants: spend cap on USDT per day, a call allowlist (USDT, the Textile reactor, the payout tokens) and an expiry,
// all enforced on chain and revocable in one transaction. Every execute() carries the ERC-8021 tag "altana,<appCode>".
import { createClient, CELO, CELO_SEPOLIA, signerFromPrivateKey, serializeSession, deserializeSession } from "@altananetwork/sdk";
import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { randomBytes } from "node:crypto";
import { TEXTILE_CELO, USDT, PAYOUT_TOKENS } from "./tokens.js";
import { takerControlTypedData, type TakerProof } from "./textile.js";
import type { AgentWallet, Call } from "./payout.js";

export const APP_CODE = process.env.ATTRIBUTION_CODE ?? "celo_6bce1fd61389"; // our Loops attribution tag

export function client(testnet = false) {
  return createClient({ chains: [testnet ? CELO_SEPOLIA : CELO], appCode: APP_CODE,
    agentIdentity: { name: "Payroll Tab", description: "Pays freelancers in their own stablecoin, under a payout policy.", endpoint: "https://github.com/swiftbotlabs/payroll-tab-celo" } });
}

/** The exact session the owner grants: nothing else is callable, nothing beyond `dailyUsdt` can leave per day. */
export function sessionPermissions(dailyUsdt: bigint) {
  const tokens = Object.values(PAYOUT_TOKENS).map((t) => ({ to: t.address }));
  return {
    calls: [{ to: USDT.address }, { to: TEXTILE_CELO.reactor }, ...tokens],
    spend: [{ token: USDT.address, limit: dailyUsdt, period: "day" as const }],
  };
}

/** Owner step (admin key, run once): create/load the wallet and grant a session key. Returns what the agent needs. */
export async function grant(adminKey: Hex, dailyUsdt: bigint, hours: number, testnet = false, c: Pick<ReturnType<typeof client>, "createWallet" | "grantSession"> = client(testnet)) {
  const admin = signerFromPrivateKey(adminKey);
  const wallet = await c.createWallet({ signer: admin });
  const sessionKey = ("0x" + randomBytes(32).toString("hex")) as Hex;
  const res = await c.grantSession({ wallet, signer: admin, permissions: sessionPermissions(dailyUsdt),
    expiry: Math.floor(Date.now() / 1000) + hours * 3600, sessionSigner: signerFromPrivateKey(sessionKey) });
  return { wallet: wallet.address as Address, sessionKey, session: serializeSession(res), tx: res.transactionHash as Hex };
}

export class AltanaWallet implements AgentWallet {
  constructor(private session: any, private c = client(), private proofKey?: Hex) {}
  get address() { return this.session.walletAddress as Address; }
  get sessionExpiresAt() { return this.session.expiry as number; }
  async execute(calls: Call[]): Promise<Hex> {
    const r: any = await this.c.execute({ session: this.session, calls });
    if (!r?.transactionHash) throw new Error("altana: no transaction hash");
    return r.transactionHash as Hex;
  }
  /** Keyless Textile callers prove control of the taker with its admin key (valid ~12 h). With TEXTILE_API_KEY: none. */
  async takerProof(chainId: number): Promise<TakerProof | undefined> {
    if (!this.proofKey) return undefined;
    const acct = privateKeyToAccount(this.proofKey);
    if (acct.address.toLowerCase() !== this.address.toLowerCase()) throw new Error("proof key is not the wallet's admin key");
    const nonce = ("0x" + randomBytes(32).toString("hex")) as Hex, issuedAt = Date.now();
    const signature = await acct.signTypedData(takerControlTypedData(this.address, chainId, nonce, issuedAt) as any);
    return { nonce, issuedAt, signature };
  }
}

/** Agent side: rebuild the live session from its stored half + the session key from the secret store. */
export function loadSession(stored: any, sessionKey: Hex) {
  return deserializeSession(stored, signerFromPrivateKey(sessionKey));
}
