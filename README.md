# Payroll Tab

**Let your AI agent pay the people you work with, in their own currency, from a wallet it can't empty.**

How one payout runs: the owner approves an invoice for 15 USD to a payee who chose cNGN. The agent asks Textile for a quote
(our live price check on 26 Nov: 10 USDT quoted 14,385.59 cNGN), checks it, and sends one batch that swaps and pays the payee's
wallet. If the payee's address on file changes, the next payout is held until the owner looks, and the agent can never spend more than
the daily cap set on chain.

A client pays in USDT. The agent converts on [Textile FX](https://fx-docs.textilecredit.com) and pays each freelancer in the
stablecoin they live in (cNGN, wBRL, wARS, wMXN, wCOP, IDRX), in one transaction. It acts from a non-custodial
[Altana](https://docs.altana.network) smart wallet under a session key the owner grants, so its limits hold on chain, not just in our code.

**Try it live (no wallet, nothing moves):** https://apps.swiftbotlab.workers.dev/payroll-tab/ runs the agent's real payout policy
(`src/policy.ts`) in your browser on a sample tab: a payout inside the limits, one over the per-payout limit held for the owner, a changed
payee address held for 24 hours, an unknown payee refused, a freeze, and the hash-chained ledger breaking when a line is edited. It also reads
the agent's ERC-8004 record live from Celo.

## Agent identity (ERC-8004)
<!-- AGENT:BEGIN -->
**Agent ID 1109** in the ERC-8004 identity registry on Celo Sepolia (testnet) (`0x8004A818BFB912233c491871b3d84c89A494BD9e`), owned by the agent wallet `0xF5C4354f104ef634de2F9fd02F8C51B9927911de` (ownerOf 1109); record name "Payroll Tab", service endpoint = this repo.
Registration tx: https://celo-sepolia.blockscout.com/tx/0x89831e762bbe3917d81164e7199a6be21b8514127e93b91a94531fc2a55f3863 . The playground reads the record live from the registry: https://apps.swiftbotlab.workers.dev/payroll-tab/
<!-- AGENT:END -->

## Two layers of limits

| On chain (Altana session key) | In the agent (payout policy) |
|---|---|
| Spend cap: USDT per day | Cap per payout and per UTC day; over a cap, the payout waits for the owner |
| Call allowlist: USDT, the Textile reactor, the payout tokens. Nothing else is callable | Payee allowlist: anyone else is refused |
| Expiry, and revoke in one transaction | A new payee, or a changed payee address, waits out a hold period (the invoice-fraud move) |
| | Freeze: every payout refused at once |
| | Payout ids are idempotent: a retry never pays twice |

An owner approval lifts the soft limits (caps, payee hold). It never lifts a hard one (frozen, expired, unknown payee, not enough USDT).

## Every quote is checked before anything is signed

Textile's firm quote comes back with ready calldata. The agent executes it only if all of these hold
(`src/textile.ts`, `checkQuote`; each one has a test that plants the bad case):

- the quote is bound to our wallet, and the reactor is the one in Textile's published address book;
- `takerPays` is no more than we asked to spend, and `buyAmount` is no worse than the preview minus 1%;
- the approval is exactly `approve(reactor, amount)` on USDT, with the amount between `takerPays` and what we asked: no unlimited approvals;
- the swap is a zero-value call to the reactor, and the quote has at least 15 s left.

Then one atomic batch: approve, swap, transfer exactly `buyAmount` to the payee. If any step fails, nothing moves.
Every decision (paid, held, refused, dry run) is written to a sha256-chained ledger (`src/ledger.ts`): editing a past line breaks the chain.

## Status (26 Nov 2026)

- Built and tested: the policy, the quote checks, the payout flow, the ledger, the Altana session adapter. `npm test`: 34 tests.
- Live and read-only: Textile previews on Celo mainnet (`npm run payout -- quote 10 cNGN` -> 14,385.59 cNGN on 26 Nov).
- Not yet run: the session grant and a mainnet payout. Textile has no Celo testnet, so the first real payout is on mainnet, to a real
  freelancer for real work (see below), not a test transfer.
- Every transaction carries the ERC-8021 tag `altana,celo_6bce1fd61389` (Altana `appCode`).

## How a payout reaches the chain (relay setup)

The agent never holds a funded EOA. Every action is an Altana `execute` from the owner's EIP-7702 smart wallet, signed by the agent's
session key and submitted by Altana's relay, which takes its fee in CELO or a listed stablecoin from the wallet. Signers and authorisers:
the owner's admin key signs only the session grant and revoke; the session key signs each payout batch; the relay submits it. Each
transaction carries the ERC-8021 tag `altana,celo_6bce1fd61389`. The wallet registers its agent identity in Celo's ERC-8004 registry
after its first confirmed action (Altana `agentIdentity`: name "Payroll Tab", this repository as the endpoint).

## How payees are onboarded

A payee (a freelancer, staff member or supplier) gives the owner a Celo address they already control and the currency they want.
Payroll Tab never creates, holds or funds payee wallets. The owner adds the payee with `payroll-tab payee <name> <address> <token>`;
the address waits out the payee hold before the first payout, and any later change of address restarts the hold.

## What it costs (no hidden margin)

| Item | Who charges it | Amount |
|---|---|---|
| Payroll Tab | us | nothing: no fee, no spread, open source |
| FX conversion | Textile FX makers | the quoted spread, shown before anything is signed (`npm run payout -- quote 15 cNGN`); the agent refuses a firm quote more than 1% worse than the preview |
| Textile protocol fee | Textile FX | 0.02% (2 bps) taker fee on Celo, per its address book |
| Network / relay fee | Altana relay | a few cents, paid in CELO or a listed stablecoin |
| Minimum size | Textile FX | about 1 USD per conversion on mainnet (corridor floor) |
Limits are yours: per-payout cap, daily cap and payee list in the agent; a USDT daily spend cap, call allowlist and expiry on chain.

## Compliance stance (what this is, and what it is not)

- Payroll Tab is non-custodial software you run yourself. Your funds stay in your own Altana smart wallet; we never hold them.
- It moves stablecoins between wallets on Celo and never touches fiat. A payee paid in cNGN can cash out to naira on their own
  through the Textile app's Withdraw NGN screen (the app only: Textile's Ramp API has no Celo naira liquidity) (offers from third-party providers such as Noblocks and Onstacks, about ₦0.9998 per
  cNGN as shown in the app on 26 Nov); we do not operate, integrate or vouch for that step.
- It does no KYC, AML screening or sanctions screening of payees. If you pay people in a regulated context, you remain responsible
  for those checks. Sanctions screening of payee addresses is a planned addition, not a feature today.
- There is no legal entity offering this as a service. It is open-source tooling from Swift Bot Labs, under the MIT licence.
- No third-party audit. The code has 34 tests, the safety checks are listed above, and SECURITY notes live in this README.

## Use

```bash
npm install && npm test
npm run payout -- init 20 50 1               # 20 USDT per payout, 50 a day, 1 h payee hold
npm run payout -- payee ada 0x… cNGN         # usable after the hold
npm run payout -- quote 15 cNGN              # indicative, no wallet
SESSION_JSON=… SESSION_KEY=… TEXTILE_API_KEY=… npm run payout -- pay inv-001 ada 15 "logo" --dry-run
```

Secrets only from the environment. The session key never leaves the agent; the owner's admin key is needed only to grant or revoke the
session (and, without a Textile API key, to sign Textile's proof of control for the wallet).

## Licence

MIT. Code written from 20 Nov 2026 for Celo's Agents Open for Business. The payout policy follows the rules of our Bar Tab realm on
Gno.land (same idea, new code).
