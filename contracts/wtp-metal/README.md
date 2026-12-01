# WTP Metal local release tests

Run `npm ci --ignore-scripts --no-audit --no-fund` followed by `npm test` with Node.js 24.
The suite compiles WTP.sol with Solidity 0.8.24 for Paris and executes both variants
on in-process Ganache using synthetic accounts and chain ID 1740. It writes
`WTP.compiled.json` for local review.

The caps are 50,000,000 WTPUTIL and 500,000 WTPSEC at six decimals. These are per-network
caps. The suite covers constructor chain gating, permissions, supply invariants,
restricted transfers, delegated transfers, revocation, and pause. The Solidity
contract targets the test configuration and has no production deployment workflow.
