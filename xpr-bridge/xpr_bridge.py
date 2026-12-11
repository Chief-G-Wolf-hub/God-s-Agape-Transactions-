"""xpr_bridge.py - XPR Network token bridge.

Dual mode:
  * python xpr_bridge.py --direct-test   -> read-only RPC smoke test + unsigned issue tx
  * python xpr_bridge.py                 -> FastMCP server over stdio

Holds no private keys. Every prepare_* tool only returns an UNSIGNED transaction
for you to review and sign yourself (WebAuth or the `proton` CLI).
"""
import asyncio
import datetime
import json
import sys
from typing import Any, Dict, List, Optional

import httpx
from fastmcp import FastMCP

RPC_ENDPOINTS = {
    "mainnet": ["https://eosusa.io", "https://protonnz.com"],
    "testnet": ["https://alvosec.com", "https://eosusa.io"],
}

mcp = FastMCP("XPRNetworkTokenBridge")


class XPRTokenClient:
    """Direct HTTP/JSON-RPC client for XPR Network (mainnet and testnet)."""

    def __init__(self, network: str = "testnet", timeout: float = 10.0):
        if network not in RPC_ENDPOINTS:
            raise ValueError(f"Unsupported network '{network}'. Use 'mainnet' or 'testnet'.")
        self.network = network
        self.endpoints = RPC_ENDPOINTS[network]
        self.timeout = timeout

    async def _post(self, path: str, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """POST with automatic endpoint failover."""
        last_error: Optional[Exception] = None
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            for base_url in self.endpoints:
                url = f"{base_url.rstrip('/')}{path}"
                try:
                    resp = await client.post(url, json=payload or {})
                    resp.raise_for_status()
                    return resp.json()
                except Exception as exc:  # try next endpoint
                    last_error = exc
        raise RuntimeError(f"All RPC endpoints failed for {self.network} ({path}): {last_error}")

    # ---- read-only: node health and producers ----

    async def check_node_health(self) -> Dict[str, Any]:
        info = await self._post("/v1/chain/get_info")
        return {
            "network": self.network,
            "chain_id": info.get("chain_id"),
            "head_block_num": info.get("head_block_num"),
            "last_irreversible_block_num": info.get("last_irreversible_block_num"),
            "head_block_time": info.get("head_block_time"),
            "server_version": info.get("server_version_string"),
        }

    async def inspect_producers(self, limit: int = 25) -> Dict[str, Any]:
        data = await self._post(
            "/v1/chain/get_producers",
            {"json": True, "limit": limit, "lower_bound": ""},
        )
        producers = [
            {
                "owner": p.get("owner"),
                "total_votes": p.get("total_votes"),
                "url": p.get("url"),
                "is_active": p.get("is_active"),
            }
            for p in data.get("rows", [])
        ]
        return {
            "network": self.network,
            "total_producer_vote_weight": data.get("total_producer_vote_weight"),
            "producers": producers,
        }

    # ---- read-only: token tables ----

    async def get_token_stats(self, contract: str, symbol: str) -> Dict[str, Any]:
        """`stat` table, scoped by symbol code."""
        return await self._post(
            "/v1/chain/get_table_rows",
            {"json": True, "code": contract, "scope": symbol.upper(), "table": "stat", "limit": 1},
        )

    async def get_account_balance(self, contract: str, account: str) -> Dict[str, Any]:
        """`accounts` table, scoped by account name."""
        return await self._post(
            "/v1/chain/get_table_rows",
            {"json": True, "code": contract, "scope": account, "table": "accounts", "limit": 50},
        )

    # ---- unsigned transaction builders (no keys) ----

    async def _build_tapos_envelope(
        self, actions: List[Dict[str, Any]], expire_seconds: int = 300
    ) -> Dict[str, Any]:
        info = await self._post("/v1/chain/get_info")
        lib_num = info["last_irreversible_block_num"]
        lib_block = await self._post("/v1/chain/get_block", {"block_num_or_id": lib_num})

        expiration = (
            datetime.datetime.now(datetime.timezone.utc)
            + datetime.timedelta(seconds=expire_seconds)
        ).strftime("%Y-%m-%dT%H:%M:%S")

        return {
            "network": self.network,
            "chain_id": info["chain_id"],
            "signing_instructions": "Review, then sign via WebAuth or the `proton` CLI. No keys stored here.",
            "transaction": {
                "expiration": expiration,
                "ref_block_num": lib_num & 0xFFFF,
                "ref_block_prefix": lib_block["ref_block_prefix"],
                "max_net_usage_words": 0,
                "max_cpu_usage_ms": 0,
                "delay_sec": 0,
                "context_free_actions": [],
                "actions": actions,
                "transaction_extensions": [],
            },
            "signatures": [],
        }

    async def build_create_token_tx(self, contract: str, issuer: str, maximum_supply: str) -> Dict[str, Any]:
        action = {
            "account": contract,
            "name": "create",
            "authorization": [{"actor": contract, "permission": "active"}],
            "data": {"issuer": issuer, "maximum_supply": maximum_supply},
        }
        return await self._build_tapos_envelope([action])

    async def build_issue_token_tx(
        self, contract: str, issuer: str, to: str, quantity: str, memo: str = ""
    ) -> Dict[str, Any]:
        action = {
            "account": contract,
            "name": "issue",
            "authorization": [{"actor": issuer, "permission": "active"}],
            "data": {"to": to, "quantity": quantity, "memo": memo},
        }
        return await self._build_tapos_envelope([action])

    async def build_transfer_token_tx(
        self, contract: str, from_account: str, to_account: str, quantity: str, memo: str = ""
    ) -> Dict[str, Any]:
        action = {
            "account": contract,
            "name": "transfer",
            "authorization": [{"actor": from_account, "permission": "active"}],
            "data": {"from": from_account, "to": to_account, "quantity": quantity, "memo": memo},
        }
        return await self._build_tapos_envelope([action])

    async def build_retire_token_tx(
        self, contract: str, holder: str, quantity: str, memo: str = "Burn tokens"
    ) -> Dict[str, Any]:
        action = {
            "account": contract,
            "name": "retire",
            "authorization": [{"actor": holder, "permission": "active"}],
            "data": {"quantity": quantity, "memo": memo},
        }
        return await self._build_tapos_envelope([action])

    async def build_register_wallet_tx(
        self,
        tcontract: str,
        tname: str,
        url: str,
        desc: str,
        iconurl: str,
        symbol_with_precision: str,
    ) -> Dict[str, Any]:
        """token.proton::reg - symbol_with_precision example: '4,MYTKN'."""
        action = {
            "account": "token.proton",
            "name": "reg",
            "authorization": [{"actor": tcontract, "permission": "active"}],
            "data": {
                "tcontract": tcontract,
                "tname": tname,
                "url": url,
                "desc": desc,
                "iconurl": iconurl,
                "symbol": symbol_with_precision,
            },
        }
        return await self._build_tapos_envelope([action])


# ---------------- MCP tool wrappers ----------------

@mcp.tool()
async def xpr_check_node_health(network: str = "testnet") -> str:
    """Check XPR Network RPC node health and block height."""
    return json.dumps(await XPRTokenClient(network).check_node_health(), indent=2)


@mcp.tool()
async def xpr_inspect_producers(network: str = "testnet", limit: int = 25) -> str:
    """List active XPR Network block producers and vote weights."""
    return json.dumps(await XPRTokenClient(network).inspect_producers(limit), indent=2)


@mcp.tool()
async def xpr_get_token_stats(contract: str, symbol: str, network: str = "testnet") -> str:
    """Read supply, max supply and issuer from a token's `stat` table."""
    return json.dumps(await XPRTokenClient(network).get_token_stats(contract, symbol), indent=2)


@mcp.tool()
async def xpr_get_account_balance(contract: str, account: str, network: str = "testnet") -> str:
    """Read an account's token balances from the contract `accounts` table."""
    return json.dumps(await XPRTokenClient(network).get_account_balance(contract, account), indent=2)


@mcp.tool()
async def xpr_prepare_create_token(
    contract: str, issuer: str, maximum_supply: str, network: str = "testnet"
) -> str:
    """Prepare an UNSIGNED create transaction (e.g. '1000000.0000 MYTKN')."""
    client = XPRTokenClient(network)
    return json.dumps(await client.build_create_token_tx(contract, issuer, maximum_supply), indent=2)


@mcp.tool()
async def xpr_prepare_issue_token(
    contract: str, issuer: str, to: str, quantity: str, memo: str = "", network: str = "testnet"
) -> str:
    """Prepare an UNSIGNED issue transaction to mint supply."""
    client = XPRTokenClient(network)
    return json.dumps(await client.build_issue_token_tx(contract, issuer, to, quantity, memo), indent=2)


@mcp.tool()
async def xpr_prepare_transfer_token(
    contract: str,
    from_account: str,
    to_account: str,
    quantity: str,
    memo: str = "",
    network: str = "testnet",
) -> str:
    """Prepare an UNSIGNED transfer transaction."""
    client = XPRTokenClient(network)
    return json.dumps(
        await client.build_transfer_token_tx(contract, from_account, to_account, quantity, memo),
        indent=2,
    )


@mcp.tool()
async def xpr_prepare_retire_token(
    contract: str, holder: str, quantity: str, memo: str = "Burn", network: str = "testnet"
) -> str:
    """Prepare an UNSIGNED retire transaction to permanently burn tokens."""
    client = XPRTokenClient(network)
    return json.dumps(await client.build_retire_token_tx(contract, holder, quantity, memo), indent=2)


@mcp.tool()
async def xpr_prepare_wallet_registration(
    tcontract: str,
    tname: str,
    url: str,
    desc: str,
    iconurl: str,
    symbol_with_precision: str,
    network: str = "testnet",
) -> str:
    """Prepare an UNSIGNED token.proton::reg transaction to list the token in WebAuth."""
    client = XPRTokenClient(network)
    return json.dumps(
        await client.build_register_wallet_tx(
            tcontract, tname, url, desc, iconurl, symbol_with_precision
        ),
        indent=2,
    )


# ---------------- entrypoint ----------------

async def _demo() -> None:
    rpc = XPRTokenClient(network="testnet")
    print("--- NODE HEALTH ---")
    print(json.dumps(await rpc.check_node_health(), indent=2))
    print("\n--- UNSIGNED ISSUE TX (genesis-anchor memo) ---")
    tx = await rpc.build_issue_token_tx(
        contract="mytoken",
        issuer="mytoken",
        to="mytoken",
        quantity="100000.0000 MYTKN",
        memo="Genesis Anchor: 000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f",
    )
    print(json.dumps(tx, indent=2))


if __name__ == "__main__":
    if "--direct-test" in sys.argv:
        asyncio.run(_demo())
    else:
        mcp.run()
