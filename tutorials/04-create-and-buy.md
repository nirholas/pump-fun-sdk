# Tutorial 4: Create and Buy in One Transaction

> Launch a token and make the first purchase atomically — no frontrunning.

## Why Atomic Create + Buy?

When you create a token and buy separately, someone could frontrun your buy. By combining both operations into a single transaction, your first purchase is guaranteed to execute at the initial bonding curve price.

## Prerequisites

```bash
npm install @nirholas/pump-sdk @solana/web3.js bn.js
```

## Using `createV2AndBuyInstructions`

The SDK provides a dedicated method that combines token creation and buying:

```typescript
import { Connection, Keypair, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { PUMP_SDK, OnlinePumpSdk, getBuyTokenAmountFromSolAmount, newBondingCurve } from "@nirholas/pump-sdk";
import BN from "bn.js";

async function createAndBuy() {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  const onlineSdk = new OnlinePumpSdk(connection);
  const creator = Keypair.generate(); // Use your funded keypair
  const mint = Keypair.generate();

  // Fetch global state to calculate initial price
  const global = await onlineSdk.fetchGlobal();
  const feeConfig = await onlineSdk.fetchFeeConfig();

  // Calculate tokens at initial bonding curve price
  const solToSpend = new BN(500_000_000); // 0.5 SOL
  const initialBondingCurve = newBondingCurve(global);

  const tokensOut = getBuyTokenAmountFromSolAmount({
    global,
    feeConfig,
    mintSupply: null,        // null = use initial supply
    bondingCurve: null,      // null = use initial bonding curve
    amount: solToSpend,
  });

  console.log(`Creating token and buying ${tokensOut.toString()} tokens for 0.5 SOL`);

  // Build the combined instructions
  const instructions = await PUMP_SDK.createV2AndBuyInstructions({
    global,
    mint: mint.publicKey,
    name: "Launch Token",
    symbol: "LAUNCH",
    uri: "https://example.com/metadata.json",
    creator: creator.publicKey,
    user: creator.publicKey,
    amount: tokensOut,
    solAmount: solToSpend,    // the first buy may cost up to 1% more than this
    mayhemMode: false,
  });

  // Send as a single atomic transaction
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({
    payerKey: creator.publicKey,
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message();

  const tx = new VersionedTransaction(message);
  tx.sign([creator, mint]); // Both must sign

  const signature = await connection.sendTransaction(tx);
  console.log("Created + bought!", signature);
  console.log("Mint:", mint.publicKey.toBase58());
}

createAndBuy();
```

## Using `newBondingCurve` for Price Preview

Since the token doesn't exist yet, you can't fetch its bonding curve. Use `newBondingCurve(global)` to create a virtual bonding curve representing the initial state:

```typescript
import { newBondingCurve, bondingCurveMarketCap } from "@nirholas/pump-sdk";

const initial = newBondingCurve(global);
console.log("Initial virtual SOL reserves:", initial.virtualQuoteReserves.toString());
console.log("Initial virtual token reserves:", initial.virtualTokenReserves.toString());
console.log("Initial real token reserves:", initial.realTokenReserves.toString());

// Calculate initial market cap
const marketCap = bondingCurveMarketCap({
  mintSupply: initial.tokenTotalSupply,
  virtualQuoteReserves: initial.virtualQuoteReserves,
  virtualTokenReserves: initial.virtualTokenReserves,
});
console.log("Initial market cap:", marketCap.toString(), "lamports");
```

## Slippage Tips

`createV2AndBuyInstructions` takes no `slippage` argument. You are the first buyer on a curve nobody else can reach before your transaction lands, so the SDK caps the first buy at `solAmount` plus a fixed 1%.

For later buys with `buyInstructions`, slippage is a percent (`5` = 5%, not `0.05`):

| Scenario | Recommended Slippage |
|----------|---------------------|
| Buy on active curve | `5` (5%) |
| Buy on volatile token | `10` (10%) |

## With Fee Sharing

You can combine create-and-buy with immediate fee sharing setup — launch a token with shareholders from the start:

```typescript
import { PUMP_SDK } from "@nirholas/pump-sdk";

// First, build the create+buy instructions
const createBuyIxs = await PUMP_SDK.createV2AndBuyInstructions({
  global,
  mint: mint.publicKey,
  name: "Team Token",
  symbol: "TEAM",
  uri: "https://example.com/metadata.json",
  creator: creator.publicKey,
  user: creator.publicKey,
  amount: tokensOut,
  solAmount: solToSpend,
  mayhemMode: false,
});

// Then create the fee sharing config (the creator starts as its only shareholder)
const createConfigIx = await PUMP_SDK.createFeeSharingConfig({
  creator: creator.publicKey,
  mint: mint.publicKey,
  pool: null, // null until the token graduates
});

// And set the shareholders
const updateSharesIx = await PUMP_SDK.updateFeeShares({
  authority: creator.publicKey,
  mint: mint.publicKey,
  currentShareholders: [creator.publicKey],
  newShareholders: [
    { address: creator.publicKey, shareBps: 5000 }, // 50% to creator
    { address: partnerWallet, shareBps: 3000 },     // 30% to partner
    { address: treasuryWallet, shareBps: 2000 },    // 20% to treasury
  ],
});

// Combine into one transaction (or two if too large)
const allInstructions = [...createBuyIxs, createConfigIx, updateSharesIx];
```

> **Note:** Shares must total exactly 10,000 BPS (100%). Maximum 10 shareholders.

## Error Handling

Common errors when using create-and-buy:

```typescript
try {
  const signature = await connection.sendTransaction(tx);
  console.log("Success:", signature);
} catch (error) {
  if (error.message.includes("insufficient funds")) {
    console.error("Not enough SOL — need enough for buy amount + fees + rent");
  } else if (error.message.includes("already in use")) {
    console.error("Mint address collision — generate a new mint keypair");
  } else {
    console.error("Transaction failed:", error.message);
  }
}
```

### Cost Breakdown

For a create-and-buy transaction, you'll need SOL for:

| Cost | Amount | Description |
|------|--------|-------------|
| Token creation rent | ~0.002 SOL | Rent for mint and bonding curve accounts |
| Buy amount | Your choice | SOL to spend on the initial purchase |
| Trading fee | ~1% of buy | Protocol fee on the purchase |
| Transaction fee | ~0.000005 SOL | Standard Solana network fee |

## What's Next?

- [Tutorial 5: Bonding Curve Math Deep Dive](./05-bonding-curve-math.md)
- [Tutorial 7: Set Up Fee Sharing](./07-fee-sharing.md)

