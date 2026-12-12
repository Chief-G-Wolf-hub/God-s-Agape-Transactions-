# Token Audit Follow-up — Devnet Simulate-Only Dry Runs + meteora:claim Build — 2026-12-09

**Requested by:** Washington, 2026-12-09 — "continue to execute all assignments."
**Done by:** Vesper (Muse), same day. This executes §B(i) of the token audit
(`~/workspace/crosswalk/token-audit-2026-12-09.md`) — everything that needs **no** authorization
from Washington — plus the repo's own known gap, the missing `meteora:claim` script.
**Hard limits honored:** `--send` was **never** passed to any script. No transaction was broadcast.
No minting. Nothing touched mainnet — every run below targeted devnet, proven in §1. The only
signatures made were in-memory simulation signatures and the DvP `--build` attempt (which failed
before any signature was produced), all with a **throwaway keypair generated inside
`~/workspace/token-audit/`** that holds nothing and is not Washington's. No GitHub writes of any kind.
**Logs:** full output of every run is in `~/workspace/token-audit/devnet/logs/` (file names cited per run).

---

## 1. Environment — cluster proof and throwaway material

Every script run used this environment (sourced from `~/workspace/token-audit/devnet/devnet.env`,
also written to `graywolf/dex/.env`; each run's log header prints it):

```
RPC_URL=https://api.devnet.solana.com
CLUSTER=devnet
KEYPAIR_PATH=/home/hatch/workspace/token-audit/devnet/throwaway-keypair.json
TERMINAL_URL=http://127.0.0.1:8787   (local ledger terminal, see §2)
```

**Proof the endpoint is devnet** (read-only RPC, `logs/rpc-setup.log` + `logs/rpc-readonly.log`):

- `getGenesisHash` → `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG` — the devnet genesis hash
  (mainnet-beta's is `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d`).
- `getVersion` → solana-core `4.5.0-rc.1`, health `ok`.

**Throwaway keypairs (generated in `~/workspace/token-audit/devnet/`, file mode 600, never funded
with anything of value, never Washington's):**

- Signer/payer: `7jJCBAgqANzLF2vsCwiVan8fZK77wS8meFccMVtZ9mKm`
- DvP buyer: `3jnJKn8v1tm9UXd1ndY5w1d1bCKx9pqLPyNXsCWDPmTx`

**The funding blocker (root cause for two of the failures below).** A devnet airdrop to the
throwaway signer was attempted first, as the task allowed. The public devnet RPC faucet is
**closed**: `requestAirdrop` returns, verbatim (×6 attempts, `logs/rpc-setup.log`):

```
410 Gone: {"code": 410, "message": "The RPC faucet is closed on this cluster. Request test SOL at https://faucet.solana.com"}
```

The web faucet at faucet.solana.com requires a browser session with a GitHub login — outside what
this run could do (no browser task, and no credentials of Washington's were or would be used).
The throwaway signer's devnet balance therefore stayed **0 SOL**, which is exactly what the two
`InvalidAccountForFee` simulation failures below are. Simulation still ran against real devnet
state in both cases; the fee-payer account simply does not exist on devnet to debit.

**Read-only devnet checks (all passed, `logs/rpc-readonly.log`):**

| Check | Result |
|---|---|
| OpenBook V2 program `opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb` on devnet | exists, `executable=true` |
| Meteora DLMM program `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo` on devnet | exists, `executable=true` |
| `getMint` wrapped SOL `So11111111111111111111111111111111111111112` | exists on devnet, decimals 9 → used as the stand-in **base** mint (no Graywolf mint exists and minting was out of scope) |
| `getMint` devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (Circle's devnet mint) | exists on devnet, decimals 6 → used as the **quote** mint via create-market's `--quote` |
| `getMint` mainnet USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | **fails on devnet** — empirical confirmation of the audit's DvP blocker (§3.6) |

## 2. Local terminal state the scripts read (ledger only, no chain)

The terminal was run locally (`GWT_DB=~/workspace/token-audit/devnet/terminal.db`, uvicorn on
127.0.0.1:8787) and driven through the real two-person flow (`logs/terminal-intents.log`):

- Bootstrap admin → operators: Desk (operator), A1 + A2 (approvers), signer-script (**agent** key,
  used as the scripts' `TERMINAL_KEY`).
- Entity `ent_cf98345bf645` ("Graywolf Treasury"); inventory recorded for the stand-in base mint
  (WSOL, decimals 9, qty 100000, basis 0 — ledger record only).
- Venue `venue_a15670a92806` registered on chain label `solana-devnet`, protocol `openbook_v2`,
  address = the would-be market pubkey printed by the create-market dry run (§3.1). **Ledger
  record only — that market does not exist on devnet**, which is precisely the §3.2 blocker.
- Intent `intent_429935fe82b2` — `ask`, 10 WSOL @ 1.00 → approved by both approvers
  (proposal `pending -> executed`, intent status verified `approved` via the agent key).
- Intent `intent_ba4a0b54e169` — second `ask`, 10 WSOL @ 1,000,000,000,000 → approved
  (created for the Meteora price-guard reason in §3.5).
- Intent `intent_bc1affbc2aa4` — `issuance`, 100 WSOL @ 1.00, counterparty = buyer throwaway
  pubkey → approved.

## 3. Dry runs — simulate only, no `--send`, in execution order

### 3.1 OpenBook create-market — built against real devnet mints; simulation stopped at the fee payer

```
npm run openbook:create-market -- --base So11111111111111111111111111111111111111112 \
    --quote 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU --name TEST-WSOL-USDC
```
Log: `logs/01-create-market.log`. Output (key lines):

```
market (Market ID once confirmed): 32rkkvD247cnV2aAdrxejBCS6C7ZZfxdZXwxbALk74ck
baseLotSize=1000000 quoteLotSize=1 (base decimals 9, quote 6)
preflight failed: "InvalidAccountForFee"
Error: preflight failed; nothing sent        (exit code 1)
```

**Result:** the script read both real devnet mints (lot sizes computed from live decimals 9/6),
built the full create-market instruction set with a fresh market keypair, and the devnet RPC
simulation rejected it only because the fee payer is the unfunded throwaway account
(`InvalidAccountForFee`). **Blocker:** devnet SOL for the throwaway signer; obtainable only via
the web faucet (see §1) or Washington's laptop airdrop step (audit §B(ii).1). Nothing was sent.

### 3.2 OpenBook place-ask — gate passed; stopped at the market that does not exist on devnet

```
npm run openbook:place-ask -- --intent intent_429935fe82b2 --market 32rkkvD247cnV2aAdrxejBCS6C7ZZfxdZXwxbALk74ck
```
Log: `logs/02-place-ask.log`. Output (key lines):

```
Error: Account does not exist or has no data 32rkkvD247cnV2aAdrxejBCS6C7ZZfxdZXwxbALk74ck
    at async <anonymous> (.../src/openbook/place-ask.ts:29:17)     (exit code 1)
```

**Result:** `requireIntent` accepted the approved intent (no gate error — the two-person gate was
exercised live and passed), then the script stopped at its first chain read: the market account
fetch. **Blocker:** exact and expected — a market exists on devnet only after a create-market
transaction is *broadcast* (`--send`) by a funded wallet, which is laptop-only (audit §B(ii).3).
A simulate-only run cannot create it, by design.

### 3.3 OpenBook settle — the two-person/state gate refused, exactly as designed

```
npm run openbook:settle -- --intent intent_429935fe82b2 --market 32rkkvD247cnV2aAdrxejBCS6C7ZZfxdZXwxbALk74ck
```
Log: `logs/03-settle.log`. Output (key lines):

```
Error: intent intent_429935fe82b2 is 'approved', need 'placed'. Nothing was signed.
    at requireIntent (.../src/terminal.ts:28:35)
    at async <anonymous> (.../src/openbook/settle.ts:19:16)        (exit code 1)
```

**Result:** settle never reached the chain: the intent is `approved`, not `placed` (no placement
ever happened — §3.2), and the gate refused before any signing. This is the control working,
verified live. The deeper blocker behind the gate is §3.2's: no market, no open-orders account,
nothing to settle.

### 3.4 Meteora limit-order, first attempt — live devnet pool found; script's own price guard refused

No devnet DLMM pool address exists in either repo (audit blocker), so one was found by read-only
discovery: `getProgramAccounts` on the DLMM program filtered to LbPair-sized accounts returned
**12,660 accounts on devnet**; the first 10 sampled all decode as LB pairs and all report
`isSupportLimitOrder = true` (`logs/find-devnet-pool.log`). The run used:

```
pool  1JYgx6TL7oDBULLB1Q46gYEngqYRbDe7G6X8ECUa2De   (binStep 25)
tokenX So11111111111111111111111111111111111111112  (= the ask intent's mint, as the script requires)
tokenY 3GCYH2pgesyYyfY27Y6i1k2bZYSSYiabEhkWk2DuJvrh
```

```
npm run meteora:limit-order -- --intent intent_429935fe82b2 --pool 1JYgx6TL7oDBULLB1Q46gYEngqYRbDe7G6X8ECUa2De
```
Log: `logs/04-meteora-limit-order.log`. Output (key line):

```
Error: limit bin -2766 is not above the active bin 5665; an ask here would execute immediately
    at <anonymous> (.../src/meteora/limit-order.ts:36:37)          (exit code 1)
```

**Result:** gate, pool load, limit-order support check, and mint check all passed against live
devnet state; the script then refused on its own safety rule — the test intent's limit price
(1.00) sits far below this test pool's active-bin price, so the "ask" would have executed
immediately instead of resting as a limit order. The guard working is the finding; §3.5 removes
the obstacle with a second test intent.

### 3.5 Meteora limit-order, second attempt (high-price intent) — full build; simulation stopped at the fee payer

A second ledger `ask` intent was created and two-approved with limit price 1,000,000,000,000
(`intent_ba4a0b54e169`, §2) so its first bin sits above the pool's active bin. Same pool.

```
npm run meteora:limit-order -- --intent intent_ba4a0b54e169 --pool 1JYgx6TL7oDBULLB1Q46gYEngqYRbDe7G6X8ECUa2De
```
Log: `logs/05-meteora-limit-order-highprice.log`. Output (key lines):

```
approved: sell 10.00000000 @ >= 1000000000000.00000000; bins 8300..8300; rent ~0.07215844 SOL
preflight failed: "InvalidAccountForFee"
Error: preflight failed; nothing sent        (exit code 1)
```

**Result:** the deepest simulate-only run of the set — the script quoted the limit-order cost
against the live pool (`quoteCreateLimitOrder`: ~0.0722 SOL rent), built the place-limit-order
transaction with a fresh limit-order keypair, and devnet simulation rejected it only on the
unfunded throwaway fee payer, same root blocker as §3.1. Nothing was sent.

### 3.6 DvP issuance `--build` — gate passed; failed on the mainnet USDC mint, confirming audit blocker 1

```
npm run dvp:issuance -- --intent intent_bc1affbc2aa4 --buyer 3jnJKn8v1tm9UXd1ndY5w1d1bCKx9pqLPyNXsCWDPmTx --build
```
Log: `logs/06-dvp-build.log`. Output (key lines):

```
TokenInvalidAccountOwnerError
    at getMint (.../@solana/spl-token/src/state/mint.ts:82:12)
    at async buildIxs (.../src/dvp/issuance.ts:27:18)
    at async <anonymous> (.../src/dvp/issuance.ts:50:15)           (exit code 1)
```

**Result:** `requireIntent` accepted the approved issuance intent and the buyer matched the
approved counterparty; the build then failed at `issuance.ts:50` — the line that passes
`USDC_MAINNET` unconditionally — when `getMint` tried to unpack that account on devnet. The
audit's static finding is now an observed devnet failure: **DvP cannot build on devnet as
written**; it needs a devnet quote mint (a `--quote` parameter like create-market's, or a
cluster-aware quote mint) before any DvP simulation is possible. No partial signature was
produced and nothing was broadcast. `--cosign` and `--record` were **not run**: there is no
built transaction to cosign and no settlement signature to record — both are downstream of
this same blocker (and `--cosign --send` / the real build remain on Washington's laptop list,
audit §B(ii).6, in any case).

### 3.7 Summary table

| Script | Reached | Stopped at | Root blocker |
|---|---|---|---|
| create-market | Full ix build from live devnet mints; RPC simulation ran | `InvalidAccountForFee` in simulation | Throwaway payer has 0 devnet SOL; RPC faucet closed (410), web faucet needs a browser+GitHub session |
| place-ask | Terminal gate passed (approved intent read live) | Market account fetch: `Account does not exist` | Market creation is a broadcast (`--send`) step — laptop-only |
| settle | Terminal gate (correct refusal) | `intent is 'approved', need 'placed'` | No placement exists (§3.2); gate working as designed |
| meteora:limit-order (price 1.00) | Pool load + support + mint checks on live devnet pool | Price guard: bin −2766 ≤ active bin 5665 | Test intent price below the test pool's market price; guard working as designed |
| meteora:limit-order (price 10¹²) | Rent quote (~0.0722 SOL) + full tx build; RPC simulation ran | `InvalidAccountForFee` in simulation | Same funding blocker as create-market |
| dvp:issuance `--build` | Terminal gate + counterparty check passed | `TokenInvalidAccountOwnerError` in `getMint(USDC_MAINNET)` at issuance.ts:50 | Code: quote mint is hardcoded to mainnet USDC; needs a devnet quote (small patch) |

**Net:** every script was executed against devnet (or its ledger gate) in simulate-only mode.
No script has a code defect that stopped it early except DvP's known hardcoded quote mint.
The two simulation failures share one external cause — an unfunded throwaway payer, because
Solana's RPC faucet is closed and the replacement web faucet is a browser flow. With ~5 SOL of
devnet faucet SOL in a throwaway wallet, §3.1 and §3.5 would be expected to reach
"preflight ok … DRY RUN … unsigned transaction base64" — that expectation is inference from
the failure mode, not an observed result.

## 4. The missing `meteora:claim` script — built, type-checked, gate-tested

Written in the local reconstruction only (`~/workspace/token-audit/graywolf/dex/src/meteora/claim.ts`;
nothing pushed anywhere), following the existing scripts' patterns:

- **Gate:** `requireIntent(intent, "placed")` — the same state gate as `openbook:settle` — and the
  intent-mint == pool token-X check from `limit-order.ts`. CLI shape mirrors settle:
  `npm run meteora:claim -- --intent <id> --pool <LB_PAIR> --order <LIMIT_ORDER_PUBKEY> [--send]`,
  where `--order` is the limit-order account pubkey that `limit-order.ts` stores as the intent's
  order_id at placement.
- **Claim mechanics (SDK `@meteora-ag/dlmm@1.9.14`):** there is no dedicated claim instruction
  for limit orders in this SDK version. The script reads the parsed limit-order account via
  `pool.getLimitOrder(order)`, selects the bins whose `filledAmountX/Y` are non-zero, and claims
  them with `pool.cancelLimitOrder({ limitOrderPubkey, owner, rentReceiver, binIds })` — which
  returns those bins' proceeds to the owner's token accounts. If the order is fully filled
  (total unfilled X and Y both zero) it appends `pool.closeLimitOrderIfEmpty(...)` in the same
  transaction to reclaim the account rent. Unfilled bins are left resting.
- **Evidence:** fill quantities are summed from the parsed on-chain account (per-bin
  `filledAmountX/Y`, `feeAmountY`), never from CLI values, and on `--send` confirmation are
  recorded via `recordFill(intent, sig, baseUi, quoteUi, feeUi, "meteora_dlmm claim; limit_order=…; bins=…")`.
  Broadcast only with `--send`, through the same `preflightThenMaybeSend` simulate-first helper.
- **Registration:** added `"meteora:claim": "tsx src/meteora/claim.ts"` to `dex/package.json`
  scripts, and updated the `docs/DEX.md` §6 known-limits bullet that named this gap.

**Verification (logs: `logs/typecheck-after-claim.log`, `logs/pytest-after-claim.log`,
`logs/07-meteora-claim-gate.log`):**

```
npm run typecheck   (tsc --noEmit, dex/ incl. src/meteora/claim.ts)  -> exit 0, zero errors
python -m pytest -q tests                                            -> 22 passed, 0 failed (1 warning, same Starlette deprecation as the audit)
python tests/bench.py                                                -> ran clean
npm run meteora:claim -- --intent intent_429935fe82b2 --pool 1JYgx6TL7oDBULLB1Q46gYEngqYRbDe7G6X8ECUa2De --order <pubkey>
    -> Error: intent intent_429935fe82b2 is 'approved', need 'placed'. Nothing was signed.
       (claim.ts:25 -> terminal.ts requireIntent; exit code 1)
```

The claim script's gate fires live exactly like settle's. A deeper claim run is impossible
until a limit order has actually been *placed* on devnet (a `--send` step — laptop-only),
because there is no placed order, and therefore no filled bins, to claim.

## 5. What remains blocked, and by what

1. **Devnet SOL for simulation payers** — the RPC faucet is closed (410 Gone). Funding a
   throwaway devnet wallet now requires the web faucet at faucet.solana.com (browser + GitHub
   sign-in) or Washington's laptop step (audit §B(ii).1). With that one input, create-market
   and meteora:limit-order simulations can run to the unsigned-base64 stage.
2. **DvP on devnet** — needs the small code patch the audit identified: take the quote mint
   from `--quote` / cluster instead of the hardcoded `USDC_MAINNET` (issuance.ts:50). The
   patch itself is local development Vesper can do on Washington's word; it was **not** made
   in this run, which was scoped to dry runs + the claim script.
3. **Everything downstream of a broadcast** — a real devnet market, a placed order, settle,
   and a claim with filled bins — requires `--send` with a funded key, i.e. audit §B(ii)
   (Washington's laptop), unchanged.
4. **WTP / ROYPUB / SNIPS / XPR** — untouched by this run; still source-blocked exactly as
   the audit's §C records. WTP RELEASE HOLD unaffected.

*Artifacts: this report; run logs in `~/workspace/token-audit/devnet/logs/`; drivers and state
in `~/workspace/token-audit/devnet/` (rpc-setup.mjs, rpc-readonly.mjs, find-devnet-pool.mjs,
terminal-setup.py, terminal-intents.py, run-dry.sh, terminal-state.json, terminal.db,
throwaway-keypair.json, buyer-throwaway-keypair.json — keypair files are throwaway testnet
material generated for these runs and hold nothing); the claim script in
`~/workspace/token-audit/graywolf/dex/src/meteora/claim.ts`. No GitHub writes, no broadcasts,
no minting, no mainnet contact were made.*
