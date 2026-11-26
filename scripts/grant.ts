// Owner step: grant (or revoke) the agent's session on the Altana wallet.
//   ADMIN_KEY=0x… tsx scripts/grant.ts grant <dailyUSDT> <hours> [--testnet]   -> prints wallet, tx, writes session.json (no secrets)
//   ADMIN_KEY=0x… tsx scripts/grant.ts revoke [--testnet]                       -> revokes the stored session in one tx
// The session key is written to the file named by SESSION_KEY_FILE (default ./session.key, chmod 600). Keep it out of git.
import { writeFileSync, readFileSync, chmodSync } from "node:fs";
import type { Hex } from "viem";
import { grant, client } from "../src/altana.js";
import { signerFromPrivateKey } from "@altananetwork/sdk";
import { toUnits } from "../src/tokens.js";

const [cmd, ...a] = process.argv.slice(2);
const testnet = a.includes("--testnet");
const admin = process.env.ADMIN_KEY as Hex;
if (!/^0x[0-9a-fA-F]{64}$/.test(admin ?? "")) throw new Error("ADMIN_KEY missing");
const keyFile = process.env.SESSION_KEY_FILE ?? "session.key";

if (cmd === "grant") {
  const r = await grant(admin, toUnits(a[0], 6), Number(a[1]), testnet);
  writeFileSync(keyFile, r.sessionKey + "\n"); chmodSync(keyFile, 0o600);
  writeFileSync("session.json", JSON.stringify(r.session, null, 1));
  console.log(JSON.stringify({ wallet: r.wallet, tx: r.tx, expiry: r.session.expiry, calls: r.session.permissions.calls?.length }, null, 1));
} else if (cmd === "revoke") {
  const c = client(testnet);
  const signer = signerFromPrivateKey(admin);
  const { wallet } = (await c.createWallet({ signer })) as any;
  const stored = JSON.parse(readFileSync("session.json", "utf8"));
  const r: any = await c.revokeSession({ wallet, signer, session: stored.publicKey });
  console.log(JSON.stringify({ revoked: stored.publicKey.slice(0, 18) + "…", tx: r.transactionHash }, null, 1));
} else throw new Error("usage: grant <dailyUSDT> <hours> [--testnet] | revoke [--testnet]");
