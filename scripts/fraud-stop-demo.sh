#!/usr/bin/env bash
# The invoice-fraud stop, end to end, with no money at risk: a payee's address is "changed" (as a spoofed email would ask),
# the next payout to that payee is HELD by the policy before any quote or transaction, and the owner rejects it. Every step is
# a ledger line. Runs offline against a fresh tab (TAB_DIR); a held payout never reaches Textile or the wallet, so no session is needed.
set -euo pipefail
export TAB_DIR=${TAB_DIR:-$(mktemp -d)/tab}
unset SESSION_JSON SESSION_KEY
run() { echo "\$ payroll-tab $*"; npx tsx src/cli.ts "$@"; echo; }
run init 20 50 24 100
run payee ada 0x1111111111111111111111111111111111111111 cNGN
echo "# an email 'from Ada' asks to be paid at a new wallet; the agent records the change ..."
run payee ada 0x2222222222222222222222222222222222222222 cNGN
run pay inv-042 ada 15 "October invoice"
run reject inv-042
run ledger
