const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const solc = require('solc');
const ganache = require('ganache');
const { BrowserProvider, ContractFactory, ZeroAddress, keccak256 } = require('ethers');

const source = readFileSync(join(__dirname, 'WTP.sol'), 'utf8');
const unit = 10n ** 18n;
const gasLimit = 2_000_000n;

function compile() {
  const input = {
    language: 'Solidity',
    sources: { 'WTP.sol': { content: source } },
    settings: {
      evmVersion: 'paris',
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } }
    }
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  assert.deepEqual((output.errors ?? []).filter(error => error.severity === 'error'), []);
  const { abi, evm } = output.contracts['WTP.sol'].WTP;
  const artifact = {
    compiler: solc.version(),
    evmVersion: input.settings.evmVersion,
    sourceSha256: createHash('sha256').update(source).digest('hex'),
    abi,
    bytecode: '0x' + evm.bytecode.object,
    runtimeTemplate: '0x' + evm.deployedBytecode.object
  };
  artifact.bytecodeKeccak256 = keccak256(artifact.bytecode);
  writeFileSync(join(__dirname, 'WTP.compiled.json'), JSON.stringify(artifact, null, 2) + '\n');
  return artifact;
}

async function localEvm(chainId) {
  const transport = ganache.provider({
    chain: { chainId, hardfork: 'shanghai' },
    logging: { quiet: true },
    wallet: { deterministic: true, totalAccounts: 4 }
  });
  const provider = new BrowserProvider(transport);
  provider.pollingInterval = 20;
  return { close: () => transport.disconnect(), provider };
}

async function mined(transaction) {
  const receipt = await (await transaction).wait();
  assert.equal(receipt.status, 1);
  return receipt;
}

async function reverted(transaction) {
  await assert.rejects(async () => (await transaction()).wait(),
    error => error.code === 'CALL_EXCEPTION' && error.receipt?.status === 0);
}

async function deploy(artifact, signer, restricted) {
  const factory = new ContractFactory(artifact.abi, artifact.bytecode, signer);
  const contract = await factory.deploy(restricted, { gasLimit });
  const receipt = await mined(Promise.resolve(contract.deploymentTransaction()));
  return { contract, receipt };
}

test('WTP Solidity bytecode on an in-process EVM', async t => {
  const artifact = compile();
  const vm = await localEvm(1740);
  t.after(vm.close);
  const [admin, alice, bob, spender] = await Promise.all([0,1,2,3].map(i => vm.provider.getSigner(i)));

  await t.test('Compile with Solidity 0.8.24 and emit nonempty creation and runtime bytecode', () => {
    assert.match(artifact.compiler, /^0\.8\.24\+/);
    assert(artifact.bytecode.length > 2);
    assert(artifact.runtimeTemplate.length > 2);
  });

  const utility = await deploy(artifact, admin, false);
  const security = await deploy(artifact, admin, true);
  const util = utility.contract;
  const sec = security.contract;

  await t.test('Deploy both forms on 1740 and verify their on-chain parameters', async () => {
    assert.equal((await vm.provider.getNetwork()).chainId, 1740n);
    for (const [deployment, symbol, cap, restricted] of [
      [utility, 'WTPUTIL', 50_000_000n * unit, false],
      [security, 'WTPSEC', 500_000n * unit, true]
    ]) {
      const { contract, receipt } = deployment;
      assert.notEqual(await vm.provider.getCode(await contract.getAddress()), '0x');
      assert.equal(await contract.symbol(), symbol);
      assert.equal(await contract.decimals(), 18n);
      assert.equal(await contract.cap(), cap);
      assert.equal(await contract.restricted(), restricted);
      assert.equal(await contract.admin(), admin.address);
      assert.equal(await contract.totalSupply(), 0n);
      console.log(symbol + ' local deployment gas: ' + receipt.gasUsed);
    }
  });

  await t.test('Reject deployment on a chain other than 1740', async () => {
    const other = await localEvm(31337);
    try {
      const factory = new ContractFactory(artifact.abi, artifact.bytecode, await other.provider.getSigner(0));
      await reverted(async () => (await factory.deploy(false, { gasLimit })).deploymentTransaction());
    } finally {
      await other.close();
    }
  });

  await t.test('Reject non-admin mint and policy changes', async () => {
    for (const token of [util, sec]) {
      await reverted(() => token.connect(alice).mint(alice.address, unit, { gasLimit }));
      await reverted(() => token.connect(alice).setEligible(alice.address, true, { gasLimit }));
      await reverted(() => token.connect(alice).setPaused(true, { gasLimit }));
      assert.equal(await token.totalSupply(), 0n);
    }
  });

  await t.test('Transfer utility tokens without any holder registration', async () => {
    await mined(util.mint(alice.address, 100n * unit));
    await mined(util.connect(alice).transfer(bob.address, 10n * unit));
    assert.equal(await util.balanceOf(bob.address), 10n * unit);
    await reverted(() => util.connect(alice).transfer(ZeroAddress, unit, { gasLimit }));
    assert.equal(await util.balanceOf(alice.address), 90n * unit);
  });

  await t.test('Require eligibility for restricted minting and transfers', async () => {
    await reverted(() => sec.mint(alice.address, unit, { gasLimit }));
    await mined(sec.setEligible(alice.address, true));
    await mined(sec.mint(alice.address, 100n * unit));
    await reverted(() => sec.connect(alice).transfer(bob.address, unit, { gasLimit }));
    await mined(sec.setEligible(bob.address, true));
    await mined(sec.connect(alice).transfer(bob.address, 20n * unit));
    assert.equal(await sec.balanceOf(alice.address), 80n * unit);
    assert.equal(await sec.balanceOf(bob.address), 20n * unit);
  });

  await t.test('Delegated transfer enforces allowance and revocation with rollback', async () => {
    await mined(sec.setEligible(spender.address, true));
    await mined(sec.connect(alice).approve(spender.address, 10n * unit));
    const delegated = sec.connect(spender);
    await reverted(() => delegated.transferFrom(alice.address, bob.address, 11n * unit, { gasLimit }));
    await mined(sec.setEligible(spender.address, false));
    await reverted(() => delegated.transferFrom(alice.address, bob.address, unit, { gasLimit }));
    await mined(sec.setEligible(spender.address, true));
    await mined(sec.setEligible(bob.address, false));
    await reverted(() => delegated.transferFrom(alice.address, bob.address, unit, { gasLimit }));
    assert.equal(await sec.allowance(alice.address, spender.address), 10n * unit);
    await mined(sec.setEligible(bob.address, true));
    await mined(delegated.transferFrom(alice.address, bob.address, 5n * unit));
    assert.equal(await sec.allowance(alice.address, spender.address), 5n * unit);
    assert.equal(await sec.balanceOf(bob.address), 25n * unit);
  });

  await t.test('Pause stops mint and movement and unpause restores movement', async () => {
    await mined(sec.setPaused(true));
    await reverted(() => sec.mint(alice.address, unit, { gasLimit }));
    await reverted(() => sec.connect(alice).transfer(bob.address, unit, { gasLimit }));
    await reverted(() => sec.connect(spender).transferFrom(alice.address, bob.address, unit, { gasLimit }));
    assert.equal(await sec.allowance(alice.address, spender.address), 5n * unit);
    await mined(sec.setPaused(false));
    await mined(sec.connect(alice).transfer(bob.address, unit));
    assert.equal(await sec.balanceOf(bob.address), 26n * unit);
  });

  await t.test('A single base unit can move without rounding at 18 decimals', async () => {
    for (const token of [util, sec]) {
      const before = await token.balanceOf(bob.address);
      const supply = await token.totalSupply();
      await mined(token.connect(alice).transfer(bob.address, 1n));
      assert.equal(await token.balanceOf(bob.address), before + 1n);
      assert.equal(await token.totalSupply(), supply);
    }
  });

  await t.test('Both supply caps are reachable exactly and reject one more base unit', async () => {
    for (const token of [util, sec]) {
      const cap = await token.cap();
      await mined(token.mint(alice.address, cap - await token.totalSupply()));
      await reverted(() => token.mint(alice.address, 1n, { gasLimit }));
      assert.equal(await token.totalSupply(), cap);
      const balances = await Promise.all([alice,bob,spender].map(signer => token.balanceOf(signer.address)));
      assert.equal(balances.reduce((sum, balance) => sum + balance, 0n), cap);
    }
  });
});
