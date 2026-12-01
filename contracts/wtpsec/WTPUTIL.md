# WTPUTIL on XPR

The test candidate uses the standard xtokens WASM and ABI packaged by the pinned
`proton-tsc` 0.3.58 dependency. The test fixture creates WTPUTIL with maximum
supply `50000000.0000 WTPUTIL` and a separate issuer. The generic contract enforces
the cap and precision supplied at initialization. Contract authority controls
that initial configuration.

The standard contract and WTPSEC's custom restricted-transfer contract run in
separate VeRT instances. From this directory, use `npm ci --ignore-scripts
--no-audit --no-fund`, then `npm test` to build WTPSEC and run both suites.

[Standard token documentation](https://docs.xprnetwork.org/guides/create-token.html)

