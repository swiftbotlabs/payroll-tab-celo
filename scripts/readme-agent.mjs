// Fills the README's ERC-8004 block (between the AGENT markers) from agent.json. Public data only.
import { readFileSync, writeFileSync } from "node:fs";
const a = JSON.parse(readFileSync("agent.json", "utf8"));
for (const k of ["chainId", "registry", "agentId", "tx", "explorer"]) if (!a[k]) throw new Error("agent.json: missing " + k);
if (!/^0x[0-9a-fA-F]{64}$/.test(a.tx) || !/^\d+$/.test(a.agentId)) throw new Error("agent.json: bad tx or agentId");
const net = a.chainId === 42220 ? "Celo mainnet" : a.chainId === 11142220 ? "Celo Sepolia (testnet)" : "chain " + a.chainId;
const block = `<!-- AGENT:BEGIN -->
**Agent ID ${a.agentId}** in the ERC-8004 identity registry on ${net} (\`${a.registry}\`), owned by the agent wallet \`0xF5C4354f104ef634de2F9fd02F8C51B9927911de\` (ownerOf ${a.agentId}); record name \"Payroll Tab\", service endpoint = this repo.
Registration tx: ${a.explorer}/tx/${a.tx} . The playground reads the record live from the registry: https://apps.swiftbotlab.workers.dev/payroll-tab/
<!-- AGENT:END -->`;
const r = readFileSync("README.md", "utf8");
if (!/<!-- AGENT:BEGIN -->[\s\S]*<!-- AGENT:END -->/.test(r)) throw new Error("README has no AGENT markers");
writeFileSync("README.md", r.replace(/<!-- AGENT:BEGIN -->[\s\S]*<!-- AGENT:END -->/, block));
console.log(block);
