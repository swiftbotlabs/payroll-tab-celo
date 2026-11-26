import { describe, it, expect } from "vitest";
import { grant, sessionPermissions } from "../src/altana.js";
import { TEXTILE_CELO, USDT, PAYOUT_TOKENS } from "../src/tokens.js";

const W = "0x5555555555555555555555555555555555555555";
describe("altana grant (fake client, same shapes as SDK 1.2.0: createWallet returns the Wallet itself)", () => {
  it("grants with the allowlist + daily cap and returns a serializable session", async () => {
    let seen: any;
    const fake: any = {
      createWallet: async () => ({ address: W, signer: {} }),
      grantSession: async (o: any) => { seen = o; return { walletAddress: W, signer: o.sessionSigner, publicKey: o.sessionSigner.publicKey, permissions: o.permissions, expiry: o.expiry, keyId: "0x01", transactionHash: "0xabc" }; },
    };
    const r = await grant(("0x" + "11".repeat(32)) as any, 50_000_000n, 24, false, fake);
    expect(r.wallet).toBe(W);
    expect(r.tx).toBe("0xabc");
    expect(seen.wallet.address).toBe(W);
    expect(seen.permissions.spend).toEqual([{ token: USDT.address, limit: 50_000_000n, period: "day" }]);
    expect(JSON.stringify(r.session)).not.toContain(r.sessionKey.slice(2)); // no key material in the stored half
  });
  it("allowlist is exactly USDT, the reactor and the payout tokens", () => {
    const to = sessionPermissions(1n).calls.map((c) => c.to);
    expect(to).toEqual([USDT.address, TEXTILE_CELO.reactor, ...Object.values(PAYOUT_TOKENS).map((t) => t.address)]);
  });
});
