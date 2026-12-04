# Troubleshooting

> Common issues and their solutions. Can't find your answer? [Open a discussion](https://github.com/nirholas/pump-fun-sdk/discussions).

---

## Installation Issues

### `Cannot find module '@nirholas/pump-sdk'`

Make sure you've installed the SDK, and add the Solana libraries to your own project if your code imports from them directly:

```bash
npm install @nirholas/pump-sdk @solana/web3.js @coral-xyz/anchor @solana/spl-token bn.js
```

### `Error: Cannot find module '@coral-xyz/anchor'`

Anchor ships as a dependency of the SDK, but a hoisting conflict or strict package manager can leave it unresolved. Install it explicitly:

```bash
npm install @coral-xyz/anchor@^0.31.1
```

### TypeScript compilation errors about missing types

Ensure you have `@types/bn.js` if you're using strict TypeScript:

```bash
npm install -D @types/bn.js
```

### ESM vs CommonJS conflicts

The SDK ships both ESM and CJS builds. If you're getting import errors:

```typescript
// ESM (import)
import { PumpSdk, PUMP_SDK } from "@nirholas/pump-sdk";

// CJS (require)
const { PumpSdk, PUMP_SDK } = require("@nirholas/pump-sdk");
```

If you're in a `.mjs` file or `"type": "module"` in package.json, use the ESM import.

---

## Connection Issues

### `Error: failed to get info about account`

The bonding curve account may not exist yet. This happens when:

- The token hasn't been created on this network (mainnet vs devnet)
- The mint address is wrong
- The token has been fully migrated and the account was closed

```typescript
// Always check if the account exists
const bondingCurveAccountInfo = await connection.getAccountInfo(bondingCurvePda(mint));
if (!bondingCurveAccountInfo) {
  console.log("Token not found on this network");
}
```

### `Error: 429 Too Many Requests`

You're hitting RPC rate limits. Solutions:

1. Use a dedicated RPC provider (Helius, QuickNode, Triton)
2. Add delays between requests
3. Batch requests with `getMultipleAccountsInfo`

```typescript
// Instead of multiple individual fetches:
const [accountA, accountB] = await connection.getMultipleAccountsInfo([pdaA, pdaB]);
```

### `Error: Transaction simulation failed`

Common causes:

- **Insufficient SOL**: Make sure the signer has enough SOL for the transaction + fees
- **Slippage exceeded**: The price moved more than your slippage tolerance. Increase slippage or retry
- **Bonding curve completed**: The token graduated. Use AMM methods instead
- **Stale data**: Re-fetch the bonding curve state before building the transaction

---

## Bonding Curve Issues

### Buy returns 0 tokens

The bonding curve's `virtualTokenReserves` is 0, meaning the token has been fully migrated to AMM. Check:

```typescript
const bc = await sdk.fetchBondingCurve(mint);
if (bc.complete) {
  console.log("Token graduated: use AMM for trading");
}
if (bc.virtualTokenReserves.eq(new BN(0))) {
  console.log("Bonding curve migrated: no tokens left");
}
```

### Slippage units

The unit of `slippage` depends on the method. Passing a decimal fraction where a percent is expected is the usual cause of trades that fail with a slippage error on almost every attempt: `slippage: 0.05` in a percent slot is a 0.05% tolerance, not 5%.

**Percent (`1` = 1%, `0.5` = 0.5%):**

| Where | Methods |
|-------|---------|
| `PUMP_SDK` curve builders | `buyInstructions`, `sellInstructions`, `buyV2Instructions`, `buyExactQuoteInV2Instructions`, `sellV2Instructions`, `buyV3Instructions`, `buyExactQuoteInV3Instructions`, `sellV3Instructions` |
| `OnlinePumpSdk` curve methods | `buyInstructions`, `sellInstructions`, `buyBySolAmount`, `sellByPercentage`, `sellAllInstructions`, `sellToTargetSol`, `sellChunked` |
| `OnlinePumpSdk` pool liquidity | `ammDepositInstructions`, `ammWithdrawInstructions`, `quoteAmmDepositBaseIn`, `quoteAmmDepositQuoteIn`, `quoteAmmWithdraw`, `ammDepositAutocompleteFromBase`, `ammDepositAutocompleteFromQuote`, `ammWithdrawAutocomplete` |
| `pump` CLI | `--slippage`, `PUMP_SLIPPAGE` |

**Decimal fraction (`0.01` = 1%, `0.05` = 5%):**

| Where | Methods |
|-------|---------|
| `OnlinePumpSdk` routed trades | `routedBuyInstructions`, `routedSellInstructions` |
| `OnlinePumpSdk` pool trades | `ammBuyBySolAmount`, `ammSellByTokenAmount`, and the `slippage` field of `ammBuyInstructions` / `ammSellInstructions` (their `slippageBps` field takes basis points instead: `500` = 5%) |
| `OnlinePumpSdk` pool liquidity | `quoteDepositByBase`, `quoteWithdraw`, `depositByBaseAmount`, `depositByQuoteAmount`, `withdrawByLpAmount` |

`createV2AndBuyInstructions` takes no slippage: the first buy is capped at `solAmount` plus a fixed 1%.

Also remember:
- All amounts use `BN`, never JavaScript `number`, for financial math
- SOL amounts are in **lamports** (1 SOL = 1,000,000,000 lamports)

```typescript
const solAmount = new BN(100_000_000); // 0.1 SOL in lamports: correct
const solAmount = 0.1;                 // WRONG: don't use raw decimals
```

### Sell fails intermittently with AnchorError 6024 (Overflow)

If sells land most of the time and fail occasionally at similar sizes, the cause is slippage and reserve drift, not arithmetic. Between your quote and your landing slot, other trades move the curve; if it drains far enough, the sell can no longer produce your `minSolOutput` and the program aborts. A width limit would be a pure function of `(amount, reserves)` and would fail every time at that size, so intermittency rules it out.

Fix: quote as close to send time as possible, raise slippage headroom, and add priority fee so the transaction lands in a nearer slot.

### Sell rejected up front with `SellOverflowError`

The amount is wider than the on-chain u64 token field. This is rare and deterministic.

Fix: split the sell.

```typescript
// Option 1: let the SDK chunk and send for you
const signatures = await sdk.sellChunked({
  mint, user, totalAmount, slippage: 1,
  sendTx: async (ixs) => {
    // build, sign, and send the transaction; return the signature
    return await sendMyTransaction(ixs);
  },
});

// Option 2: check the limit yourself
import { maxSafeSellAmount } from "@nirholas/pump-sdk";
const max = maxSafeSellAmount(bondingCurve.virtualSolReserves);
```

`quoteSell` also reports `maxSafeAmount` and `willOverflow` so you can warn before the user submits.

### Market cap calculation returns unexpected values

Market cap is calculated from virtual reserves and mint supply:

$$
\text{marketCap} = \frac{\text{mintSupply} \times \text{virtualSolReserves}}{\text{virtualTokenReserves}}
$$

If the bonding curve is in **Mayhem mode** (`isMayhemMode: true`), the actual mint supply is used instead of the standard 1 billion supply. This can significantly affect fee tier calculations.

---

## Fee Issues

### Creator fees show 0 balance

Possible causes:

1. **No trades have occurred**: Fees accumulate from trading activity
2. **Fees already claimed**: Check if `collectCoinCreatorFee` was already called
3. **Wrong creator address**: The creator vault is derived from the creator who launched the token
4. **Graduated token**: For graduated tokens, fees accumulate in the AMM vault. Use `getCreatorVaultBalanceBothPrograms` to check both

```typescript
// Check both programs
const balance = await sdk.getCreatorVaultBalanceBothPrograms(creator);
console.log("Total fees:", balance.toString());
```

### Fee distribution fails

Common issues:

- **Shares don't total 10,000 BPS**: All shareholder percentages must sum to exactly 10,000 (100%)
- **No distributable fees**: Check with `getMinimumDistributableFee` first
- **Admin revoked**: If `adminRevoked` is true, the sharing config can't be changed
- **Duplicate shareholders**: Each address can only appear once

```typescript
const result = await sdk.getMinimumDistributableFee(mint);
if (!result.canDistribute) {
  console.log(`Need ${result.minimumRequired.toString()} lamports, have ${result.distributableFees.toString()}`);
}
```

---

## Vanity Generator Issues

### Rust: `cargo build` fails

Make sure you have Rust 1.70+ installed:

```bash
rustup update stable
rustc --version
```

### Generation takes forever

Long prefixes/suffixes take exponentially longer. Use `--dry-run` to estimate:

```bash
solana-vanity --prefix PUMP --dry-run
```

Consider:
- Using `--ignore-case` (roughly doubles the match rate per cased letter)
- Reducing pattern length
- Using more threads (omit `--threads` to use all CPUs)

### Keypair file won't load in Solana CLI

Ensure the file permissions are correct and the format matches:

```bash
# Check permissions
ls -la my-vanity-key.json

# Verify with solana-keygen
solana-keygen verify <EXPECTED_ADDRESS> my-vanity-key.json

# Set as default keypair
solana config set --keypair my-vanity-key.json
```

---

## MCP Server Issues

### Claude doesn't see the tools

1. Make sure the MCP server is built: `cd mcp-server && npm run build`
2. Check your Claude Desktop config path matches the actual `dist/index.js` location
3. Restart Claude Desktop after config changes
4. Check stderr for startup logs

### "Server disconnected" error

The MCP server communicates over stdio. Common causes:

- The server crashed: check stderr output
- Wrong path in config: use absolute paths
- Node.js not in PATH: use the full path to `node`

---

## GitHub Codespaces / AI Agent Issues

### Terminal seems unresponsive

Agent-spawned terminals in Codespaces may be hidden but still functional. If a terminal is stuck:

1. Kill the terminal
2. Create a new one
3. Always use `isBackground: true` for commands

### Agent stops working after running a command

This is the zombie terminal problem. See [auto-kill-terminal](https://github.com/nirholas/auto-kill-terminal) for the fix. The terminal management rules in this repo's AGENTS.md and CLAUDE.md already include the solution.

---

## Transaction / Signing Issues

### `Error: Signature verification failed`

This usually means you're missing a required signer:

- **Token creation** requires signing with both the wallet keypair AND the mint keypair: `tx.sign([wallet, mint])`
- **Fee sharing operations** require the admin (creator) to sign
- **Migration** requires the withdraw authority

```typescript
// Common mistake: forgot to sign with mint
tx.sign([wallet]);        // WRONG for create transactions
tx.sign([wallet, mint]);  // CORRECT: mint must sign
```

### `Error: Blockhash not found` or `TransactionExpiredBlockheightExceededError`

Your transaction took too long to confirm. Solutions:

1. Fetch a fresh blockhash immediately before signing
2. Use `"confirmed"` commitment (faster than `"finalized"`)
3. Use `skipPreflight: true` if simulation is adding latency (at your own risk)

```typescript
// Fetch blockhash as close to sending as possible
const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
// ... build and sign tx ...
const sig = await connection.sendTransaction(tx, { skipPreflight: false });
await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
```

### `Error: Transaction too large`

Solana transactions have a 1232-byte limit. If you're combining many instructions (e.g., create + buy + fee sharing + incentives), split them across multiple transactions:

```typescript
// Transaction 1: Create + Buy
const tx1 = new VersionedTransaction(message1);
await connection.sendTransaction(tx1);

// Transaction 2: Fee sharing setup
const tx2 = new VersionedTransaction(message2);
await connection.sendTransaction(tx2);
```

---

## Telegram Bot Issues

### Bot doesn't respond to commands

1. Check `TELEGRAM_BOT_TOKEN` is set correctly in `.env`
2. Verify bot is active via [@BotFather](https://t.me/BotFather)
3. If using `ALLOWED_USER_IDS`, verify your Telegram user ID is included
4. Check logs for connection errors: `LOG_LEVEL=debug npm run dev`

### WebSocket disconnects frequently

Public Solana RPC nodes aggressively rate-limit WebSocket subscriptions:

1. Use a paid RPC endpoint (Helius, QuickNode, Triton)
2. Set `SOLANA_WS_URL` to your dedicated WebSocket endpoint
3. The bot will fall back to HTTP polling when WebSocket fails

### Channel bot doesn't post messages

1. Verify the bot is added as an **admin** in the Telegram channel
2. Check `CHANNEL_ID` format: use `@channel_name` or numeric `-100xxx` ID
3. Test with `FEED_CLAIMS=true` first (most frequent events)

---

## WebSocket Relay Issues

### Dashboard shows "Disconnected"

1. Verify the relay server is running: `curl http://localhost:3099/health`
2. Check if the port is correct (default is 3099)
3. If using HTTPS, the WebSocket URL must use `wss://` not `ws://`
4. Check browser console for WebSocket errors

### No token launches appearing

The relay server uses a dual-source strategy:

1. **PumpFun API**: polls every 5s (primary)
2. **Solana RPC**: `logsSubscribe` (supplementary, often rate-limited)

If the PumpFun API is unreachable, check `SOLANA_RPC_WS` and network connectivity.

---

## Still Stuck?

1. Compare against the runnable examples in `examples/` (`npm run example NN`); they exercise every major flow with working code
2. Check the [Error Reference](./errors.md) and [FAQ](./faq.md)
3. Search [existing issues](https://github.com/nirholas/pump-fun-sdk/issues)
4. Check [Discussions](https://github.com/nirholas/pump-fun-sdk/discussions)
5. Open a [new issue](https://github.com/nirholas/pump-fun-sdk/issues/new?template=bug_report.md) with your error message, environment, and reproduction steps


