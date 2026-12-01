const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { beforeEach, test } = require("node:test");
const { Asset, PermissionLevel, Serializer, Transaction } = require("@greymass/eosio");
const { Blockchain, nameToBigInt, symbolCodeToBigInt } = require("@proton/vert");

const CONTRACT = "wtpsec";
const WASM_BASENAME = "assembly/target/wtpsec.contract";
const ROOT = "wtpsec@active";
const ADMIN = "registry@active";
const ISSUER = "issuer@active";
const CAP = "500000.000000 WTPSEC";
const CODE = symbolCodeToBigInt(Asset.SymbolCode.from("WTPSEC"));

let chain;
let contract;

beforeEach(() => {
    chain = new Blockchain();
    contract = loadContract(CONTRACT, WASM_BASENAME);
    chain.createAccounts("issuer", "registry", "registrytwo", "carol");
    loadContract("alice", WASM_BASENAME);
    loadContract("bob", WASM_BASENAME);
});

function loadContract(name, basename) {
    return chain.createAccount({
        name,
        abi: readFileSync(basename + ".abi", "utf8"),
        wasm: readFileSync(basename + ".wasm"),
        enableInline: false,
    });
}

const send = (action, args, auth) => contract.actions[action](args).send(auth);
const create = (cap = CAP) => send("create", ["issuer", cap], ROOT);
const admin = () => send("setadmin", ["registry"], [ROOT, ADMIN]);
const eligible = (account, allowed = true) => send("setholder", [account, allowed], ADMIN);
const issue = (amount = "10.000000 WTPSEC") => send("issue", ["issuer", amount, ""], ISSUER);
const move = (from, to, amount, memo = "") =>
    send("transfer", [from, to, amount, memo], from + "@active");

function balance(account) {
    return contract.tables.accounts(nameToBigInt(account)).getTableRow(CODE)?.balance;
}

function stat() {
    return contract.tables.stat(CODE).getTableRow(CODE);
}

async function ready() {
    await create();
    await admin();
    for (const account of ["issuer", "alice", "bob"]) {
        await eligible(account);
    }
    await send("setpause", [false], ROOT);
}

test("creation enforces root, a distinct existing issuer, ticker, precision and XPR ceiling", async () => {
    await assert.rejects(send("create", ["issuer", CAP], ADMIN), /missing required authority wtpsec/);
    await assert.rejects(send("create", ["unknown", CAP], ROOT), /separate existing account/);
    await assert.rejects(send("create", [CONTRACT, CAP], ROOT), /separate existing account/);
    await assert.rejects(create("500000.000001 WTPSEC"), /allocation ceiling/);
    await assert.rejects(create("1000000.000000 WTPSEC"), /allocation ceiling/);
    await assert.rejects(create("1.000000 WTPUTIL"), /expected WTPSEC/);
    await assert.rejects(create("1.0000 WTPSEC"), /expected WTPSEC/);
    await assert.rejects(create("0.000000 WTPSEC"), /valid positive asset/);
    assert.equal(stat(), undefined);
    await create();
    await assert.rejects(create(), /WTPSEC already exists/);
    assert.deepEqual(stat(), { supply: "0.000000 WTPSEC", max_supply: CAP, issuer: "issuer" });
});

test("issuance fails closed before policy initialization, while paused and for an ineligible issuer", async () => {
    await create();
    await assert.rejects(issue(), /holder policy is not initialized/);
    await admin();
    await assert.rejects(issue(), /WTPSEC is paused/);
    await send("setpause", [false], ROOT);
    await assert.rejects(issue(), /not eligible: issuer/);
    assert.equal(stat().supply, "0.000000 WTPSEC");
    assert.equal(balance("issuer"), undefined);
});

test("issuer, administrator and root have distinct action authority", async () => {
    await ready();
    for (const auth of [ADMIN, ROOT, "alice@active"]) {
        await assert.rejects(send("issue", ["issuer", "1.000000 WTPSEC", ""], auth), /missing required authority issuer/);
    }
    await assert.rejects(send("issue", ["alice", "1.000000 WTPSEC", ""], ISSUER), /issue only to issuer/);
    for (const auth of [ISSUER, ROOT, "alice@active"]) {
        await assert.rejects(send("setholder", ["carol", true], auth), /missing required authority registry/);
    }
    for (const auth of [ADMIN, ISSUER, "alice@active"]) {
        await assert.rejects(send("setpause", [true], auth), /missing required authority wtpsec/);
    }
    await assert.rejects(send("setholder", ["unknown", true], ADMIN), /holder account does not exist/);
    assert.equal(stat().supply, "0.000000 WTPSEC");
});

test("administrator rotation requires root and incoming consent and removes prior privileges", async () => {
    await ready();
    const successor = "registrytwo@active";
    await assert.rejects(send("setadmin", ["registrytwo"], [ADMIN, successor]), /missing required authority wtpsec/);
    await assert.rejects(send("setadmin", ["registrytwo"], ROOT), /missing required authority registrytwo/);
    await assert.rejects(send("setadmin", ["issuer"], [ROOT, ISSUER]), /administrator must be a separate account/);
    await assert.rejects(send("setadmin", [CONTRACT], ROOT), /administrator must be a separate account/);
    await send("setadmin", ["registrytwo"], [ROOT, successor]);
    await assert.rejects(eligible("alice", false), /missing required authority registrytwo/);
    await send("setholder", ["carol", true], successor);
    await issue();
    await move("issuer", "carol", "1.000000 WTPSEC");
    assert.equal(balance("carol"), "1.000000 WTPSEC");
});

test("authorized transfers conserve supply and notify both parties", async () => {
    await ready();
    await issue();
    await move("issuer", "alice", "4.000000 WTPSEC");
    await move("alice", "bob", "1.000001 WTPSEC", "settlement test");
    assert.equal(balance("issuer"), "6.000000 WTPSEC");
    assert.equal(balance("alice"), "2.999999 WTPSEC");
    assert.equal(balance("bob"), "1.000001 WTPSEC");
    assert.equal(stat().supply, "10.000000 WTPSEC");
    const notifications = chain.executionTraces.filter(trace => trace.isNotification);
    assert.deepEqual(notifications.map(trace => trace.contract.toString()), ["alice", "bob"]);
    assert.ok(notifications.every(trace => trace.firstReceiver.toString() === CONTRACT));
});

test("an unregistered recipient or a missing sender authorization leaves balances unchanged", async () => {
    await ready();
    await issue();
    await assert.rejects(move("issuer", "carol", "1.000000 WTPSEC"), /not eligible: carol/);
    await assert.rejects(send("transfer", ["issuer", "alice", "1.000000 WTPSEC", ""], ADMIN), /missing required authority issuer/);
    assert.equal(balance("issuer"), "10.000000 WTPSEC");
    assert.equal(balance("alice"), undefined);
    assert.equal(balance("carol"), undefined);
});

test("revocation blocks receiving and sending, preserves balances and supports reauthorization", async () => {
    await ready();
    await issue();
    await move("issuer", "alice", "4.000000 WTPSEC");
    await eligible("alice", false);
    await eligible("alice", false);
    await assert.rejects(move("alice", "bob", "1.000000 WTPSEC"), /not eligible: alice/);
    await assert.rejects(move("issuer", "alice", "1.000000 WTPSEC"), /not eligible: alice/);
    assert.equal(balance("alice"), "4.000000 WTPSEC");
    await eligible("alice");
    await eligible("alice");
    await move("alice", "bob", "1.000000 WTPSEC");
    assert.equal(balance("alice"), "3.000000 WTPSEC");
    await eligible("issuer", false);
    await assert.rejects(issue(), /not eligible: issuer/);
});

test("pause stops both issuance and transfers and can be lifted by root", async () => {
    await ready();
    await issue();
    await send("setpause", [true], ROOT);
    await assert.rejects(issue(), /WTPSEC is paused/);
    await assert.rejects(move("issuer", "alice", "1.000000 WTPSEC"), /WTPSEC is paused/);
    assert.equal(balance("issuer"), "10.000000 WTPSEC");
    await send("setpause", [false], ROOT);
    await move("issuer", "alice", "1.000000 WTPSEC");
    assert.equal(balance("alice"), "1.000000 WTPSEC");
});

test("issuance cannot overrun the configured cap and rejected issues leave state intact", async () => {
    await create("100.000000 WTPSEC");
    await admin();
    await eligible("issuer");
    await send("setpause", [false], ROOT);
    await issue("99.999999 WTPSEC");
    await assert.rejects(issue("0.000002 WTPSEC"), /exceeds available supply/);
    assert.equal(balance("issuer"), "99.999999 WTPSEC");
    assert.equal(stat().supply, "99.999999 WTPSEC");
    await issue("0.000001 WTPSEC");
    await assert.rejects(issue("0.000001 WTPSEC"), /exceeds available supply/);
    assert.equal(stat().supply, "100.000000 WTPSEC");
    assert.equal(balance("issuer"), "100.000000 WTPSEC");
});

test("exact XPR ceiling can be reached without overflow", async () => {
    await ready();
    await issue(CAP);
    await assert.rejects(issue("0.000001 WTPSEC"), /exceeds available supply/);
    await move("issuer", "alice", "499999.999999 WTPSEC");
    assert.equal(balance("issuer"), "0.000001 WTPSEC");
    assert.equal(balance("alice"), "499999.999999 WTPSEC");
    assert.equal(stat().supply, CAP);
});

test("invalid quantities, oversized UTF-8 memos, self-transfers and overdrafts are rejected", async () => {
    await ready();
    await assert.rejects(issue("0.000000 WTPSEC"), /valid positive asset/);
    await assert.rejects(issue("-1.000000 WTPSEC"), /valid positive asset/);
    await assert.rejects(issue("1.0000 WTPSEC"), /expected WTPSEC/);
    await assert.rejects(send("issue", ["issuer", "10.000000 WTPSEC", "é".repeat(129)], ISSUER), /memo exceeds/);
    await issue();
    await assert.rejects(move("issuer", "alice", "0.000000 WTPSEC"), /valid positive asset/);
    await assert.rejects(move("issuer", "alice", "-1.000000 WTPSEC"), /valid positive asset/);
    await assert.rejects(move("issuer", "alice", "1.0000 WTPSEC"), /expected WTPSEC/);
    await assert.rejects(move("issuer", "issuer", "1.000000 WTPSEC"), /cannot transfer to self/);
    await assert.rejects(move("issuer", "alice", "10.000001 WTPSEC"), /overdrawn balance/);
    await assert.rejects(move("issuer", "alice", "1.000000 WTPSEC", "é".repeat(129)), /memo exceeds/);
    assert.equal(balance("issuer"), "10.000000 WTPSEC");
    await move("issuer", "alice", "1.000000 WTPSEC", "é".repeat(128));
    assert.equal(balance("alice"), "1.000000 WTPSEC");
});

test("balance row lifecycle cannot register a holder, spend funds or erase a funded balance", async () => {
    await ready();
    await assert.rejects(send("open", ["carol", "6,WTPSEC", "alice"], "alice@active"), /not eligible: carol/);
    await assert.rejects(send("open", ["bob", "6,WTPSEC", "alice"], "bob@active"), /missing required authority alice/);
    await send("open", ["bob", "6,WTPSEC", "alice"], "alice@active");
    assert.equal(balance("bob"), "0.000000 WTPSEC");
    await assert.rejects(send("close", ["bob", "6,WTPSEC"], "alice@active"), /missing required authority bob/);
    await eligible("bob", false);
    await send("close", ["bob", "6,WTPSEC"], "bob@active");
    assert.equal(balance("bob"), undefined);
    await issue();
    await assert.rejects(send("close", ["issuer", "6,WTPSEC"], ISSUER), /balance must be zero/);
    assert.equal(balance("issuer"), "10.000000 WTPSEC");
});

test("a rejected transfer rolls back an earlier transfer in the same transaction", async () => {
    await ready();
    await issue();
    const actions = ["alice", "carol"].map(to => ({
        account: CONTRACT,
        name: "transfer",
        authorization: [PermissionLevel.from(ISSUER)],
        data: Serializer.encode({
            abi: contract.abi,
            type: "transfer",
            object: { from: "issuer", to, quantity: "1.000000 WTPSEC", memo: "" },
        }).array,
    }));
    const tx = Transaction.from({ actions, expiration: 0, ref_block_num: 0, ref_block_prefix: 0 });
    await assert.rejects(chain.applyTransaction(tx), /not eligible: carol/);
    assert.equal(balance("issuer"), "10.000000 WTPSEC");
    assert.equal(balance("alice"), undefined);
    assert.equal(balance("carol"), undefined);
    assert.equal(stat().supply, "10.000000 WTPSEC");
});

test("another contract's same-symbol transfer notification leaves this ledger unchanged", async () => {
    await ready();
    await issue();

    const otherToken = loadContract("othertoken", "node_modules/proton-tsc/external/xtokens/xtokens");
    await otherToken.actions.create(["issuer", CAP]).send("othertoken@active");
    await otherToken.actions.issue(["issuer", "2.000000 WTPSEC", ""]).send(ISSUER);
    await otherToken.actions.transfer(["issuer", CONTRACT, "1.000000 WTPSEC", ""]).send(ISSUER);

    const trace = chain.executionTraces.find(entry => entry.contract.toString() === CONTRACT);
    assert.equal(trace?.isNotification, true);
    assert.equal(trace.firstReceiver.toString(), "othertoken");
    assert.equal(balance(CONTRACT), undefined);
    assert.equal(balance("issuer"), "10.000000 WTPSEC");
    assert.equal(stat().supply, "10.000000 WTPSEC");
});
