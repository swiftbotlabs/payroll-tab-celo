// Build the public payout ledger page (one static HTML file) from tab/ledger.jsonl. No secrets: the ledger holds only public data.
//   tsx src/page.ts [tab/ledger.jsonl] [out/index.html]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import { Ledger } from "./ledger.js";
import { PAYOUT_TOKENS, fromUnits } from "./tokens.js";

const [src = "tab/ledger.jsonl", out = "out/index.html"] = process.argv.slice(2);
const L = new Ledger(src);
const n = L.verify();
const raw = readFileSync(src, "utf8").trim().split("\n").filter(Boolean);
const head = raw.length ? createHash("sha256").update(raw[raw.length - 1]).digest("hex") : "genesis";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const word: Record<string, string> = { allow: "paid", hold: "held", deny: "refused", "dry-run": "dry run", payee: "payee set" };
const rows = L.lines().reverse().map((e) => {
  const t = PAYOUT_TOKENS[e.token];
  const got = e.buyAmount && t ? `${fromUnits(BigInt(e.buyAmount), t.decimals)} ${t.symbol}` : "";
  const tx = e.tx ? `<a href="https://celoscan.io/tx/${esc(e.tx)}">${esc(e.tx.slice(0, 10))}…</a>` : "";
  return `<tr class="${esc(e.decision)}"><td>${e.seq}</td><td>${esc(e.at.slice(0, 16).replace("T", " "))}</td><td>${esc(e.payoutId)}</td><td>${esc(e.payee)}${e.to ? ` <code>${esc(e.to.slice(0, 6) + "…" + e.to.slice(-4))}</code>` : ""}</td>` +
    `<td class="n">${e.usdt === "0" ? "" : esc(fromUnits(BigInt(e.usdt), 6)) + " USDT"}</td><td class="n">${esc(got)}</td>` +
    `<td>${esc(word[e.decision] ?? e.decision)}${e.reason ? ": " + esc(e.reason) : ""}</td><td>${tx}</td></tr>`;
}).join("\n");
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Payroll Tab payout ledger</title><style>
:root{--bg:#f7f6f2;--fg:#1b1f1c;--mut:#5b625e;--line:#d9dbd5;--ok:#17703f;--hold:#8a5a00;--no:#a3271b}
@media (prefers-color-scheme:dark){:root{--bg:#111412;--fg:#ebeee9;--mut:#9aa39d;--line:#2a312d;--ok:#6fd39a;--hold:#f0c060;--no:#ff8a7a}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}main{max-width:1000px;margin:0 auto;padding:28px 16px}
h1{font-size:1.6rem;margin:0 0 6px}p{color:var(--mut);margin:6px 0 14px}.wrap{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:.9rem}td,th{border-bottom:1px solid var(--line);padding:7px 6px;text-align:left;white-space:nowrap}
.n{text-align:right;font-variant-numeric:tabular-nums}tr.allow td:nth-child(7){color:var(--ok)}tr.hold td:nth-child(7){color:var(--hold)}tr.deny td:nth-child(7){color:var(--no)}
code{font:.85em ui-monospace,monospace;word-break:break-all}</style></head><body><main>
<h1>Payroll Tab payout ledger</h1>
<p>Every decision the payout agent made, newest first: paid, held for the owner, or refused, with the Celo transaction for each payout.
Freelancers are paid in their own stablecoin through Textile FX, from an Altana wallet under a capped session key.</p>
<p>${n} entries. Hash chain verified when this page was built (${esc(new Date().toISOString().slice(0, 16).replace("T", " "))} UTC). Head: <code>${head}</code>.
Re-check it yourself: download <a href="ledger.jsonl">ledger.jsonl</a> and run <code>npx tsx src/cli.ts ledger</code>.</p>
<div class="wrap"><table><tr><th>#</th><th>UTC</th><th>Payout</th><th>Payee</th><th class="n">Amount</th><th class="n">Received</th><th>Decision</th><th>Tx</th></tr>
${rows}</table></div></main></body></html>`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
writeFileSync(dirname(out) + "/ledger.jsonl", raw.join("\n") + (raw.length ? "\n" : ""));
console.log(`${out}: ${n} entries, head ${head.slice(0, 12)}`);
