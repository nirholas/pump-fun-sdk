# Frequently Asked Questions

> Quick answers to common questions about pump-fun-sdk.

---

## General

### What is pump-fun-sdk?

An unofficial, community-built SDK for the [Pump](https://pump.fun) protocol on Solana. It lets you create tokens, trade on bonding curves and graduated AMM pools, collect creator fees, distribute fees to shareholders, and earn volume-based rewards, all programmatically.

### Is this the official PumpFun SDK?

No. It is an unofficial community SDK and is not made, endorsed or supported by pump.fun. It is published as `@nirholas/pump-sdk` on npm. It was reverse-engineered from the on-chain PumpFun programs and provides the same functionality as the protocol interface. The IDLs (Interface Definition Languages) were extracted directly from the deployed Solana programs.

### Is it free to use?

It costs nothing to install and needs no account or API key, but it is not open source. The code is proprietary, all rights reserved: read the [LICENSE](../LICENSE) and [NOTICE](../NOTICE) before using it in a product.

### What languages are supported?

- **TypeScript/JavaScript**: core SDK, vanity generator, MCP server
- **Rust**: high-performance vanity address generator
- **Shell**: batch scripts, verification tools, test runners

---

## Installation

### How do I install it?

```bash
npm install @nirholas/pump-sdk
```

The Solana libraries (`@solana/web3.js`, `@coral-xyz/anchor`, `@solana/spl-token`, `bn.js`) are dependencies of the SDK and install automatically. Add them to your own `package.json` too if your code imports from them directly:

```bash
npm install @solana/web3.js @coral-xyz/anchor @solana/spl-token bn.js
```

### Does it work with yarn/pnpm/bun?

Yes. Any Node.js package manager works:

```bash
yarn add @nirholas/pump-sdk
pnpm add @nirholas/pump-sdk
bun add @nirholas/pump-sdk
```

### What Node.js version do I need?

Node.js `^22.20.0` or `>=24.5.0`, as set in the `engines` field of `package.json`.

### Does it work in the browser?

The core SDK can work in browser environments, but some features (like file-based keypair storage) are Node.js only. The bonding curve math and instruction building are fully browser-compatible.

---

## SDK Usage

### What's the difference between PumpSdk and OnlinePumpSdk?

| | PumpSdk | OnlinePumpSdk |
|--|---------|---------------|
| Needs connection? | No | Yes |
| Builds instructions? | Yes | Yes |
| Fetches on-chain state? | No | Yes |
| Singleton available? | `PUMP_SDK` | Create with `new OnlinePumpSdk(connection)` |

Use `PumpSdk` (via `PUMP_SDK`) when you already have the on-chain data. Use `OnlinePumpSdk` when you need to fetch state from the network.

### How do I calculate buy/sell amounts?

```typescript
import { getBuyTokenAmountFromSolAmount, getSellSolAmountFromTokenAmount } from "@nirholas/pump-sdk";

// How many tokens for 0.1 SOL?
const tokensOut = getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply, bondingCurve, amount: solAmount });

// How much SOL for selling 1000 tokens?
const solOut = getSellSolAmountFromTokenAmount({ global, feeConfig, mintSupply, bondingCurve, amount: tokenAmount });
```

### What does slippage mean?

Slippage is the maximum percentage price movement you're willing to accept. In `buyInstructions` / `sellInstructions` a slippage of `1` means 1%. If the price moves more than 1% between when you build the transaction and when it executes, the transaction will fail to protect you. Note that the AMM online wrappers (`ammBuyInstructions`, `ammSellInstructions`) take `slippageBps` instead, where `500` = 5%.

### Why does everything use BN instead of number?

Token and SOL amounts routinely exceed JavaScript's safe integer range (2^53), and financial math must be exact. Every amount in the SDK is a `BN` from bn.js: lamports for SOL, raw units (6 decimals) for tokens. Write `new BN(1_000_000_000)` for 1 SOL, never `1e9` as a float.

### What happens when a token graduates?

When the bonding curve fills up (`bondingCurve.complete === true`), the token migrates to a PumpSwap AMM pool. Post-graduation:

- Trading uses the AMM pool instead of the bonding curve
- Creator fees are still collected but from the AMM
- You may need to use `transferCreatorFeesToPump` before claiming

The SDK handles this automatically in methods with `BothPrograms` in the name, and `routedBuyInstructions` / `routedSellInstructions` pick the right venue per trade.

### Can I create tokens on devnet?

The Pump program is deployed on devnet, so you can point the SDK at it for testing:

```typescript
const connection = new Connection("https://api.devnet.solana.com", "confirmed");
const sdk = new OnlinePumpSdk(connection);
```

Devnet protocol state (fee tiers, global config) can differ from mainnet, so verify final behavior on mainnet with small amounts.

---

## Fee Sharing

### How does fee sharing work?

Token creators can split their creator fees among up to 10 shareholders. Each shareholder gets a percentage defined in basis points (BPS). 10,000 BPS = 100%.

### Can I change shareholders after setting them?

Yes, if the admin hasn't revoked their authority. Use `updateFeeShares` to modify the shareholder list.

### What happens if I don't set up fee sharing?

All creator fees go to the creator's vault as normal. Fee sharing is opt-in.

---

## Vanity Addresses

### What is a vanity address?

A Solana address that starts or ends with specific characters you choose. For example, an address starting with `PUMP` or ending with `SDK`.

### How long does it take to generate?

It depends on pattern length:

| Pattern Length | Approximate Time |
|---------------|-----------------|
| 1 character | Instant |
| 2 characters | < 1 second |
| 3 characters | ~2 seconds |
| 4 characters | ~2 minutes |
| 5 characters | ~2 hours |

The Rust generator is significantly faster than TypeScript.

### Is it safe?

Yes. We use only official Solana keypair generation (`solana-sdk` in Rust, `@solana/web3.js` in TypeScript). Private keys are automatically zeroized from memory. No third-party cryptographic code.

---

## MCP Server

### What is MCP?

Model Context Protocol: an open standard for connecting AI assistants (like Claude) to external tools. Our MCP server exposes **67 tools** covering the entire Pump protocol: quoting, building transactions, fee management, analytics, AMM operations, social fees, and wallet operations.

### What can it do?

| Category | Examples |
|----------|---------|
| Quoting | `get_buy_quote`, `get_sell_quote`, `get_market_cap`, `get_bonding_curve_state` |
| Building TXs | `build_create_token`, `build_buy_instructions`, `build_sell_instructions`, `build_migrate_instructions` |
| Fees | `get_fee_breakdown`, `build_distribute_fees`, `get_creator_vault_balance` |
| Analytics | `get_price_impact`, `get_graduation_progress`, `get_token_price` |
| AMM | `build_amm_swap`, `build_amm_deposit`, `build_amm_withdraw`, `get_amm_quote` |
| Wallet | `generate_keypair`, `sign_message`, `verify_signature`, `validate_address` |

### How do I set it up with Claude Desktop?

Add this to your Claude Desktop config:

```json
{
  "mcpServers": {
    "pump-sdk": {
      "command": "node",
      "args": ["/path/to/pump-fun-sdk/mcp-server/dist/index.js"]
    }
  }
}
```

### Can I deploy it as a hosted service?

Yes. The MCP server can deploy to Railway, Cloudflare Workers, or Vercel:

```bash
cd mcp-server
railway up          # Railway
npx wrangler deploy # Cloudflare Workers
vercel              # Vercel
```

### Are my private keys safe with the MCP server?

Yes. Private keys are:

- Never logged or written to disk
- Zeroized from memory on shutdown
- Never exposed through MCP resources (only public keys are accessible)
- Generated using official Solana libraries only

---

## Security

### Should I use this in production?

The SDK is published on npm and used in production applications. However, you should:

- Always review code that handles private keys
- Use the security checklist in [SECURITY_CHECKLIST.md](../security/SECURITY_CHECKLIST.md)
- Test thoroughly on devnet before mainnet
- Never commit keypair files to version control

### How do I report a vulnerability?

See [SECURITY.md](../SECURITY.md). Do NOT open a public issue. Use GitHub's private security advisory feature or email the maintainer directly.

---

## Contributing

### How do I contribute?

See [CONTRIBUTING.md](../CONTRIBUTING.md). The short version:

1. Fork → Branch → Code → Test → PR
2. Follow existing code style
3. Update docs if you add features

### Can AI agents contribute?

Yes! We actively use AI agents (via SperaxOS and GitHub Copilot) to improve the codebase. If you have an agent that can write and test code, point it at the repo.

---

## Where can I see working code?

The repository ships 51 numbered runnable examples under `examples/` (Token Lifecycle 01-10, Curve Math & Fees 11-20, Accounts & Events 21-30, Live Data 31-40, AMM & Advanced 41-51). Run any of them with `npm run example NN`. The [Examples](./examples.md) page catalogs them all.

---

*Don't see your question? [Open a discussion](https://github.com/nirholas/pump-fun-sdk/discussions).*


