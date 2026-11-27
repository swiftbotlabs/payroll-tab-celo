// Payroll Tab playground: the REAL payout policy (src/policy.ts) running in your browser on a sample tab.
// Nothing here moves money: decisions and the hash-chained ledger are computed locally. The agent's ERC-8004 record is read live from Celo.
import { check, record, setPayee, validate, type Policy, type State } from "../src/policy.js";

const U = 1_000_000n;                          // USDT has 6 decimals
const usd = (x: bigint) => (Number(x) / 1e6).toFixed(2);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const AGENT = JSON.parse(document.body.dataset.agent || "{}") as { chainId?: number; rpc?: string; registry?: string; agentId?: string; tx?: string; explorer?: string };

let now = Math.floor(Date.UTC(2026, 11, 1, 9, 0) / 1000);   // a fixed sample clock: Tue 1 Dec 2026, 09:00 UTC
const T0 = now;
let policy: Policy = { perPayout: 50n * U, dailyCap: 120n * U, payeeHoldSecs: 86400, expiresAt: 0, payees: [] };
policy = setPayee(policy, "ada", "0x1111111111111111111111111111111111111111", "cNGN", now - 7 * 86400);
policy = setPayee(policy, "bruno", "0x2222222222222222222222222222222222222222", "wBRL", now - 7 * 86400);
let state: State = { spentToday: 0n, spentDay: 0, frozen: false, balance: 300n * U };
type Line = { seq: number; at: string; what: string; decision: string; reason: string; prev: string };
const lines: string[] = [];
let head = "genesis";   // hash of the newest line, kept outside the ledger (like a published head)


async function sha(s: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function append(e: Omit<Line, "seq" | "prev">) { const prev = lines.length ? await sha(lines[lines.length - 1]) : "genesis"; const l = JSON.stringify({ seq: lines.length + 1, ...e, prev }); lines.push(l); head = await sha(l); }
async function verify(): Promise<number> { let prev = "genesis"; for (let i = 0; i < lines.length; i++) { const e = JSON.parse(lines[i]); if (e.prev !== prev || e.seq !== i + 1) return i + 1; prev = await sha(lines[i]); } return lines.length && prev !== head ? lines.length + 1 : 0; }

const WORD: Record<string, string> = { allow: "paid (simulated)", hold: "held for the owner", deny: "refused", payee: "payee changed" };
const WHY: Record<string, string> = { "payee-hold": "new or changed payee address: it waits 24 h before it can be paid", "over-per-payout": "above the 50 USDT per-payout limit",
  "over-daily-cap": "above the 120 USDT daily limit", "unknown-payee": "not a payee on this tab", frozen: "the owner froze the tab", "insufficient-balance": "more than the tab holds",
  "bad-amount": "amount must be above zero", "": "inside every limit" };

async function pay(payee: string, amount: bigint, approved = false) {
  const d = check(policy, state, { payee, amount, now, ownerApproved: approved });
  if (d.kind === "allow") state = record(state, amount, now);
  await append({ at: new Date(now * 1000).toISOString(), what: `${payee} ${usd(amount)} USDT${approved ? " (owner approved)" : ""}`, decision: d.kind, reason: d.reason });
  const why = approved && d.kind === "allow" ? "The owner approved it; hard limits (balance, freeze, unknown payee) still apply" : (WHY[d.reason] ?? d.reason);
  render(`${payee}, ${usd(amount)} USDT: ${WORD[d.kind]}. ${why[0].toUpperCase() + why.slice(1)}.`, d.kind);
}

function render(msg?: string, kind?: string) {
  if (msg) { const m = $("msg"); m.textContent = msg; m.className = "msg " + (kind || ""); }
  $("clock").textContent = new Date(now * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  $("spent").textContent = `${usd(state.spentDay === Math.floor(now / 86400) ? state.spentToday : 0n)} of 120.00 USDT today · balance ${usd(state.balance)} USDT${state.frozen ? " · FROZEN" : ""}`;
  $("payees").innerHTML = policy.payees.map((p) => `<li><b>${esc(p.name)}</b> ${esc(p.token)} <code>${esc(p.address.slice(0, 8))}…</code>${now < p.usableAt ? ` <span class="tag hold">on hold until ${esc(new Date(p.usableAt * 1000).toISOString().slice(5, 16).replace("T", " "))}</span>` : ""}</li>`).join("");
  $("ledger").innerHTML = lines.slice().reverse().map((l) => { const e = JSON.parse(l) as Line; return `<tr class="${esc(e.decision)}"><td>${e.seq}</td><td>${esc(e.at.slice(5, 16).replace("T", " "))}</td><td>${esc(e.what)}</td><td>${esc(WORD[e.decision] || e.decision)}</td><td>${esc(e.reason || "ok")}</td><td><code>${esc(e.prev.slice(0, 10))}</code></td></tr>`; }).join("");
}

const act: Record<string, () => Promise<void> | void> = {
  "pay-small": () => pay("ada", 15n * U),
  "pay-big": () => pay("ada", 80n * U),
  "pay-unknown": () => pay("mallory", 10n * U),
  "change-addr": async () => { policy = setPayee(policy, "bruno", "0x3333333333333333333333333333333333333333", "wBRL", now); await append({ at: new Date(now * 1000).toISOString(), what: "bruno's address changed to 0x3333…", decision: "payee", reason: "hold 24 h" }); render("bruno's payout address changed: an invoice email could have done this. The new address is held for 24 hours.", "hold"); },
  "pay-bruno": () => pay("bruno", 20n * U),
  "approve-big": () => pay("ada", 80n * U, true),
  "freeze": async () => { state = { ...state, frozen: !state.frozen }; await append({ at: new Date(now * 1000).toISOString(), what: state.frozen ? "owner froze the tab" : "owner unfroze the tab", decision: "payee", reason: "" }); render(state.frozen ? "Frozen: every payout is refused until the owner unfreezes." : "Unfrozen.", state.frozen ? "deny" : ""); },
  "wait-day": () => { now += 86400; render("A day passes: the daily limit resets and a held address becomes usable."); },
  "verify": async () => { const bad = await verify(); render(bad ? (bad > lines.length ? `Ledger BROKEN: the newest line no longer matches the published head hash.` : `Ledger BROKEN: line ${bad - 1} no longer matches the hash stored in line ${bad}.`) : `Ledger checks out: ${lines.length} lines, each carrying the hash of the line before.`, bad ? "deny" : "allow"); },
  "tamper": async () => { if (!lines.length) return; const e = JSON.parse(lines[0]); e.what = e.what.replace(/[\d.]+ USDT/, "1.00 USDT"); lines[0] = JSON.stringify(e); render("Line 1 was edited (amount changed). Press Verify.", "hold"); },
  "reset": () => location.reload(),
};
document.querySelectorAll<HTMLButtonElement>("button[data-a]").forEach((b) => b.addEventListener("click", () => act[b.dataset.a!]?.()));
if (validate(policy)) throw new Error("sample policy invalid");
render("Try a payout. Every decision below comes from the same policy code the agent runs.");
void T0;

// The agent's ERC-8004 identity, read live from the registry on Celo (tokenURI + ownerOf). Shown only once registered.
async function rpc(method: string, params: unknown[]) { const r = await fetch(AGENT.rpc!, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result as string; }
function abiString(hex: string) { const b = hex.slice(2); const len = parseInt(b.slice(64, 128), 16); const bytes = b.slice(128, 128 + len * 2); return new TextDecoder().decode(new Uint8Array(bytes.match(/../g)!.map((x) => parseInt(x, 16)))); }
(async () => {
  const box = $("agent");
  if (!AGENT.agentId || !AGENT.rpc || !AGENT.registry) { box.innerHTML = "<p>ERC-8004 registration: pending.</p>"; return; }
  try {
    const id = BigInt(AGENT.agentId).toString(16).padStart(64, "0");
    const owner = "0x" + (await rpc("eth_call", [{ to: AGENT.registry, data: "0x6352211e" + id }, "latest"])).slice(-40);
    const uri = abiString(await rpc("eth_call", [{ to: AGENT.registry, data: "0xc87b56dd" + id }, "latest"]));
    const rec = uri.startsWith("data:application/json;base64,") ? JSON.parse(atob(uri.slice(29))) : null;
    box.innerHTML = `<p><b>${esc(rec?.name || "agent")}</b> · agent #${esc(AGENT.agentId)} on chain ${esc(AGENT.chainId)} · owner <code>${esc(owner)}</code></p>`
      + `<p>${esc(rec?.description || "")}</p><p>Read just now from the ERC-8004 registry <code>${esc(AGENT.registry)}</code>.`
      + (AGENT.tx && AGENT.explorer ? ` Registration tx: <a href="${esc(AGENT.explorer)}/tx/${esc(AGENT.tx)}">${esc(AGENT.tx.slice(0, 12))}…</a>` : "") + `</p>`;
  } catch (e) { box.innerHTML = `<p>Could not read the registry right now (${esc((e as Error).message)}).</p>`; }
})();
