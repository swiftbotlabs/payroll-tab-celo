// Builds the public playground (static: index.html + app.js + style.css + logo.png) into out/playground/.
//   node scripts/build-playground.mjs [agent.json]
// agent.json (optional, public data only): {"chainId":42220,"rpc":"https://forno.celo.org","registry":"0x8004…","agentId":"12","tx":"0x…","explorer":"https://celoscan.io"}
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
const out = "out/playground"; mkdirSync(out, { recursive: true });
const agent = process.argv[2] && existsSync(process.argv[2]) ? JSON.parse(readFileSync(process.argv[2], "utf8")) : {};
for (const k of Object.keys(agent)) if (!["chainId", "rpc", "registry", "agentId", "tx", "explorer", "page"].includes(k)) throw new Error("agent.json: unexpected key " + k);
await build({ entryPoints: ["web/app.ts"], bundle: true, format: "iife", target: "es2020", minify: true, outfile: `${out}/app.js`, logLevel: "error" });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
writeFileSync(`${out}/style.css`, `:root{color-scheme:light dark;--fg:#17191d;--mut:#5d636c;--bg:#fbfaf7;--card:#fff;--ln:#e4e2dc;--ok:#127a52;--hold:#946200;--deny:#b3261e;--acc:#35d07f}
@media (prefers-color-scheme:dark){:root{--fg:#eef0f2;--mut:#a4abb4;--bg:#121416;--card:#1b1e21;--ln:#2c3035;--ok:#4cc38a;--hold:#f2c14e;--deny:#ff8a80}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:960px;margin:0 auto;padding:28px 16px 48px}header{display:flex;gap:14px;align-items:center}header img{width:48px;height:48px;border-radius:12px}
h1{font-size:28px;margin:0}h2{font-size:18px;margin:28px 0 10px}p{margin:6px 0}.lede{color:var(--mut);max-width:62ch}
.card{background:var(--card);border:1px solid var(--ln);border-radius:14px;padding:16px;margin:12px 0}
.row{display:flex;flex-wrap:wrap;gap:8px}button{font:inherit;font-size:15px;padding:9px 14px;border-radius:10px;border:1px solid var(--ln);background:var(--card);color:var(--fg);cursor:pointer}
button:hover{border-color:var(--fg)}button.pri{background:var(--fg);color:var(--bg);border-color:var(--fg)}
.msg{font-weight:600;padding:10px 12px;border-radius:10px;background:color-mix(in srgb,var(--fg) 6%,transparent)}.msg.allow{color:var(--ok)}.msg.hold{color:var(--hold)}.msg.deny{color:var(--deny)}
ul{margin:6px 0;padding-left:18px}code{font-size:13px}.tag{font-size:12px;padding:2px 6px;border-radius:6px}.tag.hold{color:var(--hold);border:1px solid var(--hold)}
.wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--ln);white-space:nowrap}th{color:var(--mut);font-weight:600}
tr.allow td:nth-child(4){color:var(--ok)}tr.hold td:nth-child(4){color:var(--hold)}tr.deny td:nth-child(4){color:var(--deny)}.foot{color:var(--mut);font-size:14px;margin-top:28px}a{color:inherit}`);
if (existsSync("scripts/logo.png")) copyFileSync("scripts/logo.png", `${out}/logo.png`);
writeFileSync(`${out}/index.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Payroll Tab playground</title><meta name="description" content="Try Payroll Tab's payout policy in your browser: limits, payee holds, owner approval and a hash-chained ledger."><link rel="stylesheet" href="style.css"></head>
<body data-agent="${esc(JSON.stringify(agent))}"><main>
<header><img src="logo.png" alt=""><div><h1>Payroll Tab</h1><p class="lede">Pay freelancers abroad in their own stablecoin from an agent wallet on Celo, under limits the owner set. This page runs the agent's real payout policy in your browser on a sample tab. Nothing here moves money.</p></div></header>
<div class="card"><p id="msg" class="msg"></p><p><b>Clock</b> <span id="clock"></span> · <span id="spent"></span></p>
<p><b>Limits</b> 50 USDT per payout without approval, 120 USDT a day, a new or changed payee address waits 24 h.</p><p><b>Payees</b></p><ul id="payees"></ul></div>
<h2>Try it</h2><div class="row">
<button class="pri" data-a="pay-small">Pay ada 15 USDT</button><button data-a="pay-big">Pay ada 80 USDT</button><button data-a="approve-big">Owner approves ada 80</button>
<button data-a="change-addr">Change bruno's address</button><button data-a="pay-bruno">Pay bruno 20 USDT</button><button data-a="pay-unknown">Pay someone not on the tab</button>
<button data-a="wait-day">Wait a day</button><button data-a="freeze">Freeze / unfreeze</button></div>
<h2>Ledger</h2><p class="lede">Every decision is a line that carries the hash of the line before, so an edited history shows.</p>
<div class="row"><button data-a="verify">Verify ledger</button><button data-a="tamper">Edit line 1</button><button data-a="reset">Start over</button></div>
<div class="card wrap"><table><thead><tr><th>#</th><th>time</th><th>request</th><th>decision</th><th>rule</th><th>prev hash</th></tr></thead><tbody id="ledger"></tbody></table></div>
<h2>The agent's identity (ERC-8004)</h2><div class="card" id="agent"><p>Loading…</p></div>
<p class="foot">Real payouts go USDT to the payee's local stablecoin through Textile FX, from an Altana agent wallet under a session key. Code (MIT): <a href="https://github.com/swiftbotlabs/payroll-tab-celo">github.com/swiftbotlabs/payroll-tab-celo</a>. Swift Bot Labs.</p>
</main><script src="app.js"></script></body></html>`);
console.log(JSON.stringify({ out, agent: Object.keys(agent).length ? agent : "pending" }));
