import {
    Asset, Contract, Name, SAME_PAYER, Symbol, Table, TableStore,
    check, hasAuth, isAccount, requireAuth, requireRecipient,
} from "proton-tsc";

const WTPSEC = new Symbol("WTPSEC", 6);
const XPR_CAP_UNITS: i64 = 500_000_000_000;

@table("accounts")
export class Balance extends Table {
    constructor(public balance: Asset = new Asset()) {
        super();
    }

    @primary
    get primary(): u64 {
        return this.balance.symbol.code();
    }
}

@table("stat")
export class CurrencyStat extends Table {
    constructor(
        public supply: Asset = new Asset(),
        public max_supply: Asset = new Asset(),
        public issuer: Name = new Name(),
    ) {
        super();
    }

    @primary
    get primary(): u64 {
        return this.supply.symbol.code();
    }
}

@table("policy")
export class Policy extends Table {
    constructor(public administrator: Name = new Name(), public paused: bool = false) {
        super();
    }

    @primary
    get primary(): u64 {
        return 0;
    }
}

@table("holders")
export class Holder extends Table {
    constructor(public account: Name = new Name()) {
        super();
    }

    @primary
    get primary(): u64 {
        return this.account.N;
    }
}

@contract
export class Wtpsec extends Contract {
    @action("create")
    create(issuer: Name, maximum_supply: Asset): void {
        requireAuth(this.receiver);
        check(isAccount(issuer) && issuer != this.receiver, "issuer must be a separate existing account");
        this.validateQuantity(maximum_supply);
        check(maximum_supply.amount <= XPR_CAP_UNITS, "maximum exceeds XPR allocation ceiling");

        const stats = this.stats();
        check(!stats.exists(WTPSEC.code()), "WTPSEC already exists");
        stats.store(new CurrencyStat(new Asset(0, WTPSEC), maximum_supply, issuer), this.receiver);
    }

    @action("setadmin")
    setadmin(administrator: Name): void {
        requireAuth(this.receiver);
        const stat = this.currency();
        check(isAccount(administrator), "administrator account does not exist");
        check(administrator != this.receiver && administrator != stat.issuer, "administrator must be a separate account");
        requireAuth(administrator);

        const policies = this.policies();
        const policy = policies.get(0);
        if (policy == null) {
            // The initial administrator must finish holder registration before the root enables operations.
            policies.store(new Policy(administrator, true), this.receiver);
        } else {
            policy.administrator = administrator;
            policies.update(policy, SAME_PAYER);
        }
    }

    @action("setpause")
    setpause(paused: bool): void {
        requireAuth(this.receiver);
        const policy = this.policy();
        policy.paused = paused;
        this.policies().update(policy, SAME_PAYER);
    }

    @action("setholder")
    setholder(account: Name, eligible: bool): void {
        const administrator = this.policy().administrator;
        requireAuth(administrator);
        check(isAccount(account), "holder account does not exist");

        const holders = this.holders();
        const row = holders.get(account.N);
        if (eligible && row == null) {
            holders.store(new Holder(account), administrator);
        } else if (!eligible && row != null) {
            holders.remove(row);
        }
    }

    @action("issue")
    issue(to: Name, quantity: Asset, memo: string): void {
        const stat = this.currency();
        requireAuth(stat.issuer);
        check(to == stat.issuer, "issue only to issuer");
        this.requireOperating();
        this.requireHolder(to);
        this.validateQuantity(quantity);
        this.validateMemo(memo);
        check(quantity.amount <= stat.max_supply.amount - stat.supply.amount, "issue exceeds available supply");

        stat.supply = Asset.add(stat.supply, quantity);
        this.stats().update(stat, SAME_PAYER);
        this.credit(to, quantity, to);
    }

    @action("transfer")
    transfer(from: Name, to: Name, quantity: Asset, memo: string): void {
        requireAuth(from);
        check(from != to, "cannot transfer to self");
        this.currency();
        this.requireOperating();
        this.requireHolder(from);
        this.requireHolder(to);
        this.validateQuantity(quantity);
        this.validateMemo(memo);

        const balances = this.balances(from);
        const sender = balances.requireGet(WTPSEC.code(), "sender has no balance");
        check(sender.balance.amount >= quantity.amount, "overdrawn balance");
        sender.balance = Asset.sub(sender.balance, quantity);
        balances.update(sender, SAME_PAYER);
        this.credit(to, quantity, hasAuth(to) ? to : from);

        requireRecipient(from);
        requireRecipient(to);
    }

    @action("open")
    open(owner: Name, symbol: Symbol, ram_payer: Name): void {
        requireAuth(ram_payer);
        this.currency();
        this.requireSymbol(symbol);
        this.requireHolder(owner);
        const balances = this.balances(owner);
        if (!balances.exists(WTPSEC.code())) {
            balances.store(new Balance(new Asset(0, WTPSEC)), ram_payer);
        }
    }

    @action("close")
    close(owner: Name, symbol: Symbol): void {
        requireAuth(owner);
        this.requireSymbol(symbol);
        const balances = this.balances(owner);
        const balance = balances.requireGet(WTPSEC.code(), "balance row does not exist");
        check(balance.balance.amount == 0, "balance must be zero to close");
        balances.remove(balance);
    }

    private stats(): TableStore<CurrencyStat> {
        return new TableStore<CurrencyStat>(this.receiver, new Name(WTPSEC.code()));
    }

    private currency(): CurrencyStat {
        return this.stats().requireGet(WTPSEC.code(), "WTPSEC is not initialized");
    }

    private policies(): TableStore<Policy> {
        return new TableStore<Policy>(this.receiver);
    }

    private policy(): Policy {
        return this.policies().requireGet(0, "holder policy is not initialized");
    }

    private holders(): TableStore<Holder> {
        return new TableStore<Holder>(this.receiver);
    }

    private balances(owner: Name): TableStore<Balance> {
        return new TableStore<Balance>(this.receiver, owner);
    }

    private requireHolder(account: Name): void {
        check(this.holders().exists(account.N), "holder is not eligible: " + account.toString());
    }

    private requireOperating(): void {
        check(!this.policy().paused, "WTPSEC is paused");
    }

    private requireSymbol(symbol: Symbol): void {
        check(symbol == WTPSEC, "expected WTPSEC with six decimals");
    }

    private validateQuantity(quantity: Asset): void {
        this.requireSymbol(quantity.symbol);
        check(quantity.isValid() && quantity.amount > 0, "quantity must be a valid positive asset");
    }

    private validateMemo(memo: string): void {
        check(String.UTF8.byteLength(memo) <= 256, "memo exceeds 256 UTF-8 bytes");
    }

    private credit(owner: Name, amount: Asset, payer: Name): void {
        const balances = this.balances(owner);
        const balance = balances.get(WTPSEC.code());
        if (balance == null) {
            balances.store(new Balance(amount), payer);
        } else {
            balance.balance = Asset.add(balance.balance, amount);
            balances.update(balance, SAME_PAYER);
        }
    }
}
