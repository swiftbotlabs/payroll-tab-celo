# Payroll Tab

**An agent that pays freelancers in their own stablecoin on Celo, from a wallet it can't empty.**

A client pays in USDT. The agent converts on [Textile FX](https://fx-docs.textilecredit.com) and pays each freelancer in the
stablecoin they live in (cNGN, wBRL, wARS, wMXN, wCOP, IDRX), in one transaction. It acts from a non-custodial
[Altana](https://docs.altana.network) smart wallet under a session key the owner grants, so its limits hold on chain, not just in our code.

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

- Built and tested: the policy, the quote checks, the payout flow, the ledger, the Altana session adapter. `npm test`: 32 tests.
- Live and read-only: Textile previews on Celo mainnet (`npm run payout -- quote 10 cNGN` -> 14,385.59 cNGN on 26 Nov).
- Not yet run: the session grant and a mainnet payout. Textile has no Celo testnet, so the first real payout is on mainnet, to a real
  freelancer for real work (see below), not a test transfer.
- Every transaction carries the ERC-8021 tag `altana,celo_6bce1fd61389` (Altana `appCode`).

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
