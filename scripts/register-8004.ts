// Register Payroll Tab's agent in the ERC-8004 identity registry on Celo, from the agent wallet's own key (the Altana wallet address:
// an EIP-7702 wallet keeps its EOA address). Two txs: register(uri, [createdWith=altana]) -> agentId from the Registered event, then
// setAgentURI(agentId, record with its own registration). Writes agent.json (public data only) for the README and the playground.
//   ADMIN_KEY=0x… tsx scripts/register-8004.ts --network celo|celo-sepolia [--dry]
// --dry: estimates gas and prints the cost; sends nothing. Refuses if the wallet already owns an agent there (no duplicate identity).
import { writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseEventLogs, formatEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo, celoSepolia } from "viem/chains";
import { ERC8004_ADDRESSES, buildErc8004RegisterCall, buildErc8004SetAgentUriCall, encodeErc8004AgentUri, withErc8004Registration, ALTANA_AGENT_TAG } from "@altananetwork/sdk";

const args = process.argv.slice(2), dry = args.includes("--dry");
const net = args[args.indexOf("--network") + 1];
const NET = net === "celo" ? { chain: celo, rpc: "https://forno.celo.org", explorer: "https://celoscan.io" }
  : net === "celo-sepolia" ? { chain: celoSepolia, rpc: "https://forno.celo-sepolia.celo-testnet.org", explorer: "https://celo-sepolia.blockscout.com" } : null;
if (!NET) throw new Error("usage: --network celo|celo-sepolia [--dry]");
const key = process.env.ADMIN_KEY as Hex;
if (!/^0x[0-9a-fA-F]{64}$/.test(key ?? "")) throw new Error("ADMIN_KEY missing");
const account = privateKeyToAccount(key), chainId = NET.chain.id, registry = ERC8004_ADDRESSES[chainId];
const pub = createPublicClient({ chain: NET.chain, transport: http(NET.rpc) });
if ((await pub.getChainId()) !== chainId) throw new Error("RPC chain mismatch");
if (!(await pub.getCode({ address: registry }))) throw new Error(`no ERC-8004 registry code at ${registry} on ${net}`);
const BAL = [{ name: "balanceOf", type: "function", stateMutability: "view", inputs: [{ name: "owner", type: "address" }], outputs: [{ type: "uint256" }] }] as const;
if ((await pub.readContract({ address: registry, abi: BAL, functionName: "balanceOf", args: [account.address] })) > 0n) throw new Error("this wallet already owns an agent here: not registering twice");

const PAGE = "https://apps.swiftbotlab.workers.dev/payroll-tab/";
const record = {
  type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  name: "Payroll Tab",
  description: "Pays freelancers abroad in their own stablecoin (USDT -> local stablecoin via Textile FX) from an Altana agent wallet on Celo, under a session key and a payout policy: per-payout and daily limits, a 24-hour hold on new or changed payee addresses, owner approval, a hash-chained payout ledger.",
  image: PAGE + "logo.png",
  services: [{ name: "web", endpoint: PAGE }, { name: "source", endpoint: "https://github.com/swiftbotlabs/payroll-tab-celo" }],
  registrations: [],
} as any;
const reg = buildErc8004RegisterCall(chainId, encodeErc8004AgentUri(record), [ALTANA_AGENT_TAG]);
const gasPrice = await pub.getGasPrice(), bal = await pub.getBalance({ address: account.address });
const g1 = await pub.estimateGas({ account: account.address, to: reg.to, data: reg.data });
const est = (g1 * 2n + 20_000n) * gasPrice;   // the setAgentURI tx is about the size of the register tx
console.log(JSON.stringify({ network: net, chainId, registry, wallet: account.address, balance: formatEther(bal), gasRegister: g1.toString(), gasPriceGwei: Number(gasPrice) / 1e9, estCostCelo: formatEther(est) }));
if (dry) process.exit(0);
if (bal < (est * 12n) / 10n) throw new Error(`balance ${formatEther(bal)} CELO is below 1.2x the estimate (${formatEther(est)}): fund the wallet from the faucet first`);

const w = createWalletClient({ account, chain: NET.chain, transport: http(NET.rpc) });
const tx1 = await w.sendTransaction({ to: reg.to, data: reg.data });
const r1 = await pub.waitForTransactionReceipt({ hash: tx1 });
if (r1.status !== "success") throw new Error("register reverted " + tx1);
const EV = [{ type: "event", name: "Registered", inputs: [{ name: "agentId", type: "uint256", indexed: true }, { name: "agentURI", type: "string", indexed: false }, { name: "owner", type: "address", indexed: true }] }] as const;
const ev = parseEventLogs({ abi: EV, logs: r1.logs }).find((l) => l.address.toLowerCase() === registry.toLowerCase() && l.args.owner.toLowerCase() === account.address.toLowerCase());
if (!ev) throw new Error("no Registered event for this wallet in " + tx1);
const agentId = ev.args.agentId;
const set = buildErc8004SetAgentUriCall(chainId, agentId, encodeErc8004AgentUri(withErc8004Registration(record, agentId, chainId)));
const tx2 = await w.sendTransaction({ to: set.to, data: set.data });
const r2 = await pub.waitForTransactionReceipt({ hash: tx2 });
if (r2.status !== "success") throw new Error("setAgentURI reverted " + tx2);
const out = { chainId, rpc: NET.rpc, registry, agentId: agentId.toString(), tx: tx1, explorer: NET.explorer };
writeFileSync("agent.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, setUriTx: tx2, wallet: account.address }));
