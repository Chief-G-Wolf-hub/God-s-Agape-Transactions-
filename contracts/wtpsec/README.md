# WTPSEC restricted-transfer contract

This testnet review candidate uses the official XPR AssemblyScript SDK and the standard token shapes for `create`, `issue`, `transfer`, `open`, `close`, `stat` and `accounts`. Transfers notify the sender and recipient. A custom holder registry adds eligibility checks. The existing factory uses standard xtokens and must not be used to prepare WTPSEC setup.

## Token specification

| Item | Value |
| --- | --- |
| Symbol and precision | WTPSEC, six decimals |
| WTPSEC program maximum | 1,000,000 across both approved networks |
| Proposed XPR ceiling | 500,000 WTPSEC, based on the December 1 prototype's half-per-network allocation |
| Configured cap | A positive amount up to the XPR ceiling. Set once and immutable under this contract code |
| Mint destination | The registered issuer account. Distribution uses the restricted transfer action |
| Revocation | Blocks sending and receiving immediately. Existing balances stay in the holder's account |
| Supply accounting | Transfers conserve supply. No retirement, seizure, recovery, delegation or bridge action is implemented |

The reviewed `wtp_testnet.zip` contains a Metal L2 Solidity prototype with a 500,000 WTPSEC cap and six decimals, plus an offline Python model that doubles the per-network cap for the program total. The XPR ceiling is a proposed interpretation of that allocation. It needs owner confirmation before any network use. This contract tracks supply under its own contract account only. The issuer must reconcile the approved XPR and Metal L2 allocations before signing issuance on either network. WTPUTIL is outside this change.

## Authority and policy

| Actor | Contract authority |
| --- | --- |
| Contract account | Initializes the currency, controls the pause and appoints or rotates the holder administrator with the incoming administrator's consent |
| Issuer | Issues only to itself, only while eligible and unpaused, up to the configured cap |
| Holder administrator | Registers and revokes existing accounts. Cannot issue tokens or move holder balances by virtue of this role |
| Holder | Authorizes its own transfers. Both sides must be eligible. A holder can close its own zero-balance row |
| RAM payer | Can open a zero-balance row for an eligible holder. Must authorize the action |

The contract enforces distinct account names for root, administrator and issuer. The initial holder policy is paused. Account-level authorization uses the XPR permission system. Independent key custody, action-linked permissions, multisig thresholds, and control of contract upgrades need a separate configuration and review. The holder administrator can register its own account and still needs valid holder authorization to move its own tokens.

The administrator funds new eligibility rows. A new balance row uses the issuer, sender, authorized receiver, or explicitly authorized RAM payer, depending on the action. Existing balance updates preserve the row's RAM payer. Removing a holder row releases that row's RAM and leaves any token balance intact. On-chain eligibility and action history are public. Keep supporting identity records off-chain. Transfers from another token contract can send that external asset into the contract account. Such notifications do not credit the WTPSEC ledger. There is no application-level recovery for external deposits.

## Build and test locally

From `contracts/wtpsec`, use a clean Node.js 24 environment.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Dependencies are pinned in `package-lock.json`. The install needs package registry access or a populated npm cache. Build and tests run locally. `npm run build` produces `assembly/target/wtpsec.contract.wasm` and `assembly/target/wtpsec.contract.abi`. VeRT executes that WASM against synthetic accounts. It does not establish live protocol behavior, RAM consumption, the intended permission configuration, or wallet and exchange compatibility.

## Decisions before any network work

1. Confirm the final per-network allocation and precision. Identify the exact XPR testnet contract account and verify whether WTPSEC already exists there, including issuer, precision, current and maximum supply, code and signing authority. The ticker alone is insufficient.
2. Approve the governance and contract upgrade policy. Verify actual permission and multisig behavior, RAM funding and measured resource needs on a separately authorized environment. Review the exact WASM and ABI independently.
3. Confirm how the off-chain eligibility register handles onboarding, changes, revocation, restricted resales and records. An on-chain allowlist enforces account eligibility only. Counsel must assess classification, registration or exemptions, resale restrictions and applicable state requirements based on the actual offering and transfer program.
4. Record distinct approvals for GitHub publication, buying network resources, deployment and minting.

References

- [XPR Network token guide](https://docs.xprnetwork.org/guides/create-token.html)
- [XPR token contract SDK reference](https://github.com/XPRNetwork/ts-smart-contracts/blob/bf7180292d7190298b2685e9703e3ee60268621a/assembly/token/token.contract.ts)
- [XPR Network VeRT testing guide](https://docs.xprnetwork.org/contract-sdk/testing)
- [SEC exempt-offering and resale guidance](https://www.sec.gov/resources-small-businesses/exempt-offerings/frequently-asked-questions-about-exempt-offerings)
