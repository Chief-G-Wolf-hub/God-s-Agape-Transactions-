# Token Repo Audit — 2026-12-09

**Requested by:** Washington, 2026-12-09 — "Go through the repo for the tokens. Anything that you can test on TestNet that I can authorize on my laptop. And you can do without my authorization. I need you to get that done."
**Done by:** Vesper (Muse), same day. Local test execution and read-only fetching only.
**Hard limits honored:** No deployments, no minting, no on-chain transactions of any kind, no mainnet anything, no repos created, nothing pushed to GitHub.

**Repos audited:**
- `Chief-G-Wolf-hub/graywolf-private-terminal` (private, branch `master`, HEAD `4de5c0e5e0decdc8ee8521bd881d14a41d1f8759`) — fully reconstructed locally at `~/workspace/token-audit/graywolf/` (manifest: `~/workspace/token-audit/manifest.json`).
- `Chief-G-Wolf-hub/God-s-Agape-Transactions-` (public) — verified stub: root contains exactly one file, `README.md` (52 bytes, two lines: "# God-s-Agape-Transactions-" / "Abtract, intent purpose"). No code at all.

**Repo map (graywolf-private-terminal, 33 files):**
- Root: `README.md`, `requirements.txt` (fastapi, uvicorn, pydantic, httpx, pytest), `.gitignore`, `web/index.html`
- `docs/`: `SPEC.md`, `DEX.md`, `LEGAL-BOUNDARY.md`
- `terminal/` (Python package): `app.py`; `core/` (ledger.py, settlement.py, approvals.py); `modules/` (dex.py, pos.py, staking.py, trading.py)
- `tests/`: `test_terminal.py`, `test_api.py`, `test_dex.py`, `bench.py`
- `dex/` (TypeScript): `package.json`, `tsconfig.json`, `.env.example`, `src/config.ts`, `src/terminal.ts`, `src/util/tx.ts`, `src/openbook/` (create-market.ts, place-ask.ts, settle.ts), `src/meteora/` (limit-order.ts), `src/dvp/` (issuance.ts)

---

## A. What Vesper tested/verified itself vs. what is only repo-reported

### A.1 Verified by Vesper in this audit (evidence in hand)

| Check | Command | Result |
|---|---|---|
| Full repo reconstruction | Fetched all 33 files individually via the GitHub connector (`get_file_contents`, recursive) | 33/33 files, manifest saved. Local line count for .py+.ts files: 2,967 lines (repo claims 3,530 lines across all 33 files incl. docs/HTML — consistent) |
| Python test suite | `python3 -m venv venv && pip install -r requirements.txt` (exit 0), then `~/workspace/token-audit/venv/bin/python -m pytest -q tests` (Python 3.12.3, pytest 9.2.0) | **22 passed, 0 failed, in 1.13s.** Per file: test_terminal.py 16 passed, test_api.py 3 passed, test_dex.py 3 passed. One non-fatal warning (Starlette `httpx` TestClient deprecation in test_api/test_dex) |
| Benchmark | `python tests/bench.py` | Ran clean: journal.post ≈7,894 ops/s; settlement.create ≈2,656 ops/s; verify_audit_chain ≈515,324 ops/s; API POST /pos/sell p50 4.28 ms |
| DEX TypeScript typecheck | `cd dex && npm install` (Node v24.22.1, npm 10.9.4 — **168 packages added, exit 0**; network was available in this sandbox), then `npm run typecheck` = `tsc --noEmit` (TypeScript 5.9.3) | **Exit 0, zero errors — type-checks clean.** This is now Vesper-verified, not just repo-reported |
| God-s-Agape-Transactions- contents | Root listing + README read via connector | README-only stub, confirmed |
| Token-term searches | Full-text grep over the complete local copy of both repos | See Section A.3 |

### A.2 Repo-reported only (NOT independently verified — would need chain access or Washington's machine)

- Everything on-chain: that the OpenBook V2 / Meteora DLMM / DvP scripts actually place, settle, or deliver against a live cluster. The code type-checks and the ledger-side flow is unit-tested with fake signatures, but **no script was run against any RPC in this audit** (per the no-on-chain-calls limit).
- `docs/DEX.md` §4's corrections table (claims about Raydium, Balancer, Jupiter routing rules, etc.) — documentation assertions, not re-verified here.
- SOL rent estimates for OpenBook market creation in `docs/DEX.md` §1 ("a few SOL of rent").

### A.3 Token inventory — what token code/specs actually exist

**The DEX desk (real code, all Solana):**
- **OpenBook V2** — `dex/src/openbook/create-market.ts`, `place-ask.ts`, `settle.ts` against `@openbook-dex/openbook-v2@0.2.10`. Post-only limit asks; settle derives fills from the open-orders account.
- **Meteora DLMM** — `dex/src/meteora/limit-order.ts` against `@meteora-ag/dlmm@1.9.14`. Checks `isSupportLimitOrder` and that the intent mint is the pool's token X before building. **Gap noted in the repo itself** (`docs/DEX.md` §6): a `meteora:claim` script does not exist yet.
- **Atomic DvP issuance** — `dex/src/dvp/issuance.ts`. Two `transferChecked` instructions (buyer USDC payment + issuer token delivery) in one transaction; 3 steps: issuer `--build` (partial sign) → buyer `--cosign --send` → issuer `--record <sig>` (re-reads the confirmed tx and books quantities from it, not from the CLI).
- **Signing model** — `dex/src/config.ts` `signer()` loads a keypair JSON file from `KEYPAIR_PATH` **on the operator's local machine only**; the terminal never sees a key. Every script is gated by `requireIntent` (`dex/src/terminal.ts`): it refuses to sign unless the ledger intent is `approved` (the two-person rule), and signs the intent's frozen qty/price, not CLI values.
- **Dry-run safety** — `dex/src/util/tx.ts`: RPC `simulateTransaction` preflight **always** runs; broadcast happens only with an explicit `--send` flag; without it the script prints the unsigned transaction as base64 and sends nothing.
- **Ledger side (Python)** — `terminal/modules/dex.py` is a book of record only (no keys, no chain calls): token inventory per mint, venues, intents, fills, journals. Chain labels it accepts: `solana-mainnet`, `solana-devnet`, `ethereum-mainnet`, `ethereum-sepolia` (`dex.py:27`). Rule enforced in code: no chain tx signature, no record; duplicate signatures rejected; kill switch blocks placements.
- **Staking "mint"** — `terminal/modules/staking.py` / `POST /staking/mint` is an internal practice-module faucet (`mint_test_tokens`) inside the ledger. It is **not** on-chain minting; SPEC.md labels staking and paper trading as practice modules.

**Token names / symbols / supplies hardcoded anywhere:**
- **The only production-code mint constant is USDC (mainnet):** `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` in `dex/src/config.ts:4` (`USDC_MAINNET`), used as the default quote mint and as the DvP payment mint. (It is Circle's real mainnet USDC mint — a public identifier, not one of Washington's tokens.)
- **No project token is hardcoded at all.** No mint address, name, symbol, decimals, or supply for any Graywolf token exists in code. Mint, symbol, decimals, qty, and price are all **runtime inputs** (ledger intents and `POST /dex/inventory`) — exactly the "facts only you hold" list in `docs/DEX.md` §1.
- **"GWLF" appears only as example/test data:** default market *name* `GWLF-USDC` (`create-market.ts:25` and docs examples), and test fixtures in `tests/test_dex.py` — symbol `GWLF`, decimals 6, fake mint `GwLFTokenMint1111111111111111111111111111111`, quantities 100000 / 20000 / 10000 at price 1.00. **These are test fixtures, not a confirmed token spec. No supply cap is stated anywhere in either repo.**
- **No Solidity / EVM contract code** (no `.sol` files), **no XPR / Proton code**, anywhere in either repo. Ethereum is mentioned only as a ledger chain label and an unscripted docs section (`docs/DEX.md` §5: "not yet scripted").

**Zero-hit searches (searched the full local copy of graywolf-private-terminal AND the God-s stub):**
`WTP` — 0 · `WTPUTIL` — 0 · `WTPSEC` — 0 · `ROYPUB` — 0 · `SNIPS` — 0 · `Snipverse` — 0 · `XPR` — 0.
(Present, for contrast: Solana 7 files, OpenBook 15 hits, Meteora 9, DLMM 11, DvP 15, devnet 7.)

**Two testnet-relevant code facts:**
1. `dex/src/config.ts` `cluster()` accepts only `mainnet-beta` | `devnet` and **defaults to `mainnet-beta`**; `.env.example` also defaults to mainnet RPC + `CLUSTER=mainnet-beta`. Any testnet run must explicitly set `CLUSTER=devnet` and a devnet `RPC_URL` — nothing in the repo defaults to a test cluster.
2. The DvP script passes `USDC_MAINNET` as its quote mint **unconditionally** (`issuance.ts:50`), and create-market defaults its quote to the same mainnet mint. That mainnet USDC mint is not a devnet mint, so a devnet DvP / market run needs a devnet quote mint supplied (create-market accepts `--quote`) or a small code change for issuance. place-ask/settle read mints from the created market, so they follow whatever the market was built with.

---

## B. TestNet-ready items

### B(i). Vesper can do without Washington's authorization (no signing with his keys, no funds, read-only / dry-run / simulation only)

**Already done in this audit (local, no chain contact):** pytest suite (22/22), bench, dex typecheck — see A.1.

**Ready to run on request, all against Solana devnet with throwaway material only:**
1. Run the terminal locally and drive the full ledger flow end-to-end with test operators (bootstrap, inventory, intent, two approvals) — the same flow the 3 dex tests cover, but live against a local terminal instance so the TS scripts have real approved intents to read.
2. Point `dex/` at devnet (`CLUSTER=devnet`, devnet RPC URL) with a **fresh throwaway keypair generated in the sandbox (holds nothing, is not Washington's)** and run every script **without `--send`**: each one builds the transaction, runs the RPC `simulateTransaction` preflight, and prints the unsigned base64 transaction. Nothing is broadcast, nothing is signed by Washington, no funds move.
3. Read-only devnet RPC checks: confirm the OpenBook V2 and Meteora DLMM program accounts exist on devnet, and `getMint` lookups for any devnet mint Washington names.
4. Prepare the devnet runbook state: a `.env` template with devnet values and the exact command sequence for B(ii), so Washington's laptop steps are copy-and-run.

*None of B(i).2–4 was executed in this audit — this audit's runs were local-only by instruction. They involve devnet RPC reads/simulations only when Washington says go.*

### B(ii). Only Washington can authorize on his laptop (needs his local keypair signature or his wallet)

Short ready-to-run list — all devnet, all on the machine that holds `graywolf-treasury.json`:

1. **Fund the devnet wallet:** airdrop devnet SOL to the treasury wallet (devnet faucet) — covers rent/fees for the steps below.
2. **Create the throwaway test token** (not scripted in the repo; `docs/DEX.md` §1 calls it a separate step): SPL `create-token` / `create-account` / `mint` on devnet with his wallet, then record the receipt in the terminal via `POST /dex/inventory` with the real devnet mint + decimals.
3. **Create the OpenBook market:** `npm run openbook:create-market -- --base <DEVNET_MINT> --quote <DEVNET_QUOTE_MINT> ... --send` with `CLUSTER=devnet` in `.env` (his signature pays the market rent).
4. **Place and settle a test ask:** create + two-approve an `ask` intent in the terminal, then `openbook:place-ask -- --send` and later `openbook:settle -- --send`.
5. **Meteora test order:** `meteora:limit-order -- --intent <id> --pool <DEVNET_LB_PAIR> --send` against an existing devnet DLMM pool that supports limit orders.
6. **DvP test issuance:** issuer side `dvp:issuance -- --build` (his partial signature), buyer side `--cosign --send` (buyer's signature — his second wallet or the counterparty's), then `--record <sig>`.

Anything with `--send`, `--build`, or `--cosign`, and the token mint creation, is a signature only Washington (or the named buyer) can give. Vesper cannot do these from here and will not ask for the keypair — it never leaves his machine by design.

---

## C. Blocked — token work with NO source in either repo

| Token / work | Evidence | What exactly unblocks it |
|---|---|---|
| **WTP / WTPUTIL / WTPSEC** | 0 hits in both repos; no Solidity, no EVM toolchain files, nothing to compile or test. The "ten acceptance tests" (Crosswalk task pex6qp) have no code or test files here | The original WTP contract archive, recovered and authenticated (Crosswalk tasks wf5ain — Claude, vzc6k5 — ChatGPT), or the WTP source pushed to a repo Vesper can reach. **The WTP RELEASE HOLD remains in effect regardless** — reported caps (WTPUTIL 100,000,000 / WTPSEC 1,000,000, 18 EVM decimals / 4 XPR precision, network allocation unresolved) come from a forwarded report and are **not** confirmed by anything in these repos |
| **ROYPUB** | 0 hits in both repos; no contract source exists in any repo Vesper can access | The private repo `roypub-contract-source` gets created (handed to Chad/ChatGPT on GitHub issue #10 in God-s-Agape-Transactions-, comment 7557318177, after the Muse GitHub App returned 403 on repo creation and browser creation stalled at Washington's GitHub sign-in) **and** the ROYPUB source is pushed there, or the source is otherwise delivered to a place Vesper can read |
| **SNIPS / Snipverse token** | 0 hits in both repos. Confirmed separate from graywolf-private-terminal (Washington, 2026-11-15) | Washington's confirmed specs — chain (XPR or other), token name/symbol, total supply, owner wallet — plus any existing contract source. Nothing can be built or tested before those exist; Vesper will not guess them |
| **Anything XPR** | 0 hits; the ledger's chain list doesn't even include XPR (only solana-mainnet/devnet, ethereum-mainnet/sepolia) | XPR contract source/specs from Washington, as above. There is no XPR testnet path in the current code at all |
| **A real Graywolf token on Solana** | Code is complete and type-checked, but no real mint exists in the repo — `docs/DEX.md` §1 lists the mint address + decimals as facts only the owner holds; "GWLF" is test data only | Washington supplies/confirms the real mint + decimals, or does the devnet mint step in B(ii).2 on his laptop. Until then only throwaway-mint simulations (B(i)) are possible |
| **Meteora fill-claim recording** | `docs/DEX.md` §6 names it as missing | Development work, not source-blocked: a `meteora:claim` script behind the same `requireIntent` gate can be written and type-checked locally by Vesper on request |

---

*Audit artifacts: local repo copy + fetch manifest + venv under `~/workspace/token-audit/` (fetch.py, manifest.json, graywolf/, venv/). No GitHub writes, no chain calls, no transactions were made for this audit.*
