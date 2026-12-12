# DvP Quote-Mint Patch — Local Reconstruction Only — 2026-12-11

**Requested by:** Washington, 2026-12-11 20:48 EST — "Finish anything else."
**Done by:** Ember (subagent run), same evening. Local reconstruction only
(`~/workspace/token-audit/graywolf/`); **nothing pushed to GitHub**, no comments posted.
**Hard limits honored:** $0 spend; no `--send` passed to any script; nothing broadcast, minted,
or deployed; no mainnet contact (all chain reads were devnet RPC); only the existing throwaway
sandbox keypairs were used; no secrets in this report.

## The bug (observed 2026-12-09)

`dex/src/dvp/issuance.ts` hardcoded the mainnet USDC mint
(`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`) in both `--build` and `--record`. On devnet
that mint does not exist, so `--build` died at `getMint(USDC_MAINNET)` with
`TokenInvalidAccountOwnerError` (log: `~/workspace/token-audit/devnet/logs/06-dvp-build.log`).

## The patch (2 files, local only)

- **`dex/src/config.ts`**
  - Added `USDC_DEVNET` = Circle's devnet USDC mint
    `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`.
  - Added `defaultQuoteMint()`: returns devnet USDC when `CLUSTER=devnet`, mainnet USDC
    otherwise. **Mainnet behavior is unchanged by default** (`CLUSTER` still defaults to
    `mainnet-beta`).
- **`dex/src/dvp/issuance.ts`**
  - Quote mint now resolves as `--quote <QUOTE_MINT>` if given, else `defaultQuoteMint()`
    (same `--quote` pattern `openbook/create-market.ts` already used).
  - The resolved quote mint is used in both `--build` (instruction building) and `--record`
    (payment-leg verification), so a devnet settlement can be recorded with the same `--quote`.
  - Mismatch guard: explicitly passing the mainnet USDC mint on devnet (or the devnet mint on
    mainnet-beta) now fails fast with a clear error instead of `TokenInvalidAccountOwnerError`.
  - Header usage docs updated (`[--quote <QUOTE_MINT>]` on steps 1 and 3).

## Verification (all run 2026-12-11 evening, devnet only)

| Check | Result |
|---|---|
| `npm run typecheck` (`tsc --noEmit`) in `dex/` | **PASS**, exit 0, zero errors |
| pytest suite (`~/workspace/token-audit/venv`) | **22 passed**, 0 failed (1 unrelated Starlette deprecation warning) |
| DvP `--build` with explicit `--quote 4zMMC9…` (devnet USDC), intent `intent_bc1affbc2aa4`, throwaway buyer | **Exit 0** — got past `getMint`, built all 4 instructions, printed issuer-partially-signed base64 tx (log `08-dvp-build-quote-patch.log`) |
| DvP `--build` with **no** `--quote`, `CLUSTER=devnet` (cluster-aware default) | **Exit 0** — same success via the devnet default (log `09-dvp-build-cluster-default.log`) |
| DvP `--build` with explicit mainnet USDC `--quote` on devnet (guard test) | **Exit 1 by design** — clear error: "--quote is the mainnet USDC mint, which does not exist on devnet…" (log `10-dvp-build-mainnet-quote-guard.log`) |
| DvP `--cosign <built tx>` **without** `--send` (simulate-only preflight, throwaway buyer keypair) | Preflight failed, nothing sent (log `11-dvp-cosign-simulate-only.log`) — see blocker below |

Logs: `~/workspace/token-audit/devnet/logs/08-*.log` through `11-*.log`. The local ledger
terminal was run on 127.0.0.1:8787 against the existing devnet test DB for the intent gate and
stopped afterward. The partially signed transactions in the logs are throwaway-keypair,
devnet, blockhash-expired, and were never broadcast.

## Where it stops now — the only remaining blocker is funding

The quote-mint blocker is **fixed**: `--build` now completes on devnet. The next step,
`--cosign` preflight simulation, fails because both throwaway accounts hold **0 lamports**
on devnet (verified read-only via `getBalance`, slot ~532,103,375): the buyer is the fee
payer and would need devnet SOL for fees/ATA rent plus devnet USDC and the issuer would need
the base tokens. The devnet RPC faucet remains closed (2026-12-09 finding), so funding needs
the web faucet (browser + GitHub session) or Washington's laptop airdrop step. `--record`
was not run — there is no settled transaction to record, and it is downstream of a broadcast.

## Still Washington's / laptop-only

1. Push decision: this patch lives only in the local reconstruction. Pushing it to
   `graywolf-private-terminal` needs Washington's go-ahead (and the usual approval tap).
2. Devnet funding (web faucet or laptop airdrop), then cosign `--send` / record remain
   laptop steps with his local keypair, per the 2026-12-09 audit split.
