const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const { join } = require("node:path");
const { Asset } = require("@greymass/eosio");
const { Blockchain, nameToBigInt, symbolCodeToBigInt } = require("@proton/vert");

const CONTRACT = "wtputil";
const ROOT = "wtputil@active";
const ISSUER = "issuer@active";
const HOLDER = "alice@active";
const CAP = "50000000.0000 WTPUTIL";
const CODE = symbolCodeToBigInt(Asset.SymbolCode.from("WTPUTIL"));
const ARTIFACT = join(__dirname, "../node_modules/proton-tsc/external/xtokens/xtokens");

let token;

beforeEach(() => {
    const chain = new Blockchain();
    token = chain.createContract(CONTRACT, ARTIFACT);
    chain.createAccounts("issuer", "alice");
});

const create = (authority = ROOT) => token.actions.create(["issuer", CAP]).send(authority);
const issue = (amount, authority = ISSUER) =>
    token.actions.issue(["issuer", amount, ""]).send(authority);
const stat = () => token.tables.stat(CODE).getTableRow(CODE);
const balance = (holder) =>
    token.tables.accounts(nameToBigInt(holder)).getTableRow(CODE)?.balance;

test("WTPUTIL initializes only with contract authority at the approved cap and precision", async () => {
    await assert.rejects(create(HOLDER), /missing required authority wtputil/);
    assert.equal(stat(), undefined);
    await create();
    assert.deepEqual(stat(), { supply: "0.0000 WTPUTIL", max_supply: CAP, issuer: "issuer" });
});

test("WTPUTIL rejects unauthorized issuance and a quantity with the wrong precision", async () => {
    await create();
    await assert.rejects(issue("1.0000 WTPUTIL", HOLDER), /missing required authority issuer/);
    await assert.rejects(issue("1.000000 WTPUTIL"), /precision mismatch/);
    assert.equal(stat().supply, "0.0000 WTPUTIL");
    assert.equal(balance("issuer"), undefined);
});

test("WTPUTIL reaches its configured cap and rejects one more base unit", async () => {
    await create();
    await issue(CAP);
    await assert.rejects(issue("0.0001 WTPUTIL"), /exceeds available supply/);
    assert.equal(stat().supply, CAP);
    assert.equal(balance("issuer"), CAP);
});

test("WTPUTIL transfers one base unit without holder registration and conserves supply", async () => {
    await create();
    await issue("1.0000 WTPUTIL");
    await token.actions.transfer(["issuer", "alice", "0.0001 WTPUTIL", ""]).send(ISSUER);
    assert.equal(balance("issuer"), "0.9999 WTPUTIL");
    assert.equal(balance("alice"), "0.0001 WTPUTIL");
    assert.equal(stat().supply, "1.0000 WTPUTIL");
});
