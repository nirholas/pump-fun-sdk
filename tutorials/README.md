# Pump SDK Tutorials

> Hands-on tutorials for building on the Pump protocol with `@nirholas/pump-sdk`: 45 integration-scale tutorials here, plus focused walkthroughs for fifteen of the 51 runnable examples in [`examples/`](examples/).

Looking for the example walkthroughs? Fifteen of the runnable examples in the repo's top-level [`examples/`](../examples/) directory (01-08, 11-16 and 41) have a matching tutorial in [`examples/`](examples/) here (same number, same name), covering one SDK capability each. The numbered tutorials below are broader: full applications, bots, dashboards, and integrations.

## Getting Started

```bash
npm install @nirholas/pump-sdk @solana/web3.js @coral-xyz/anchor bn.js
```

## Learning Path

**New to the SDK?** Follow the Core → Math → Advanced progression:

```
 01 Create Token → 02 Buy → 03 Sell → 04 Atomic Create+Buy
                                ↓
              05 Bonding Curve Math → 09 Fee System
                                ↓
        06 Migration → 07 Fee Sharing → 08 Token Incentives
                                ↓
              10 PDAs → 12 Offline vs Online → 15 Decode Accounts
                                ↓
         11 Trading Bot → 16 Monitoring Claims → 17 Dashboard
                                ↓
              18 Telegram Bot → 19 CoinGecko Integration
                                ↓
      20 MCP Server → 21 WebSocket Feeds → 22 Channel Bot
                                ↓
    23 Mayhem Mode → 24 Cross-Program → 27 Cashback & Social
                                ↓
           25 DeFi Agents → 26 Live Dashboards
                                ↓
       28 Analytics → 29 Events → 30 Shell Scripts
                                ↓
    31 Rust Vanity → 32 Plugins → 33 Error Handling
                                ↓
          34 AMM Liquidity → 35 Admin & Protocol
                                ↓
       36 x402 Facilitator → 37 Security Audit
                                ↓
     38 Testing → 39 Channel Bot AI → 40 PumpOS Apps
                                ↓
   41 Plugin Gateway → 42 Custom Agents → 43 Standalone Plugins
```

**Just want to build something specific?** Jump directly:

| I want to... | Start here |
|--------------|-----------|
| Launch a token | [Tutorial 01](./01-create-token.md) |
| Build a trading bot | [Tutorial 11](./11-trading-bot.md) |
| Set up fee sharing | [Tutorial 07](./07-fee-sharing.md) |
| Monitor on-chain activity | [Tutorial 16](./16-monitoring-claims.md) |
| Build a live dashboard | [Tutorial 17](./17-monitoring-website.md) |
| Build a Telegram bot | [Tutorial 18](./18-telegram-bot.md) |
| Generate vanity addresses | [Tutorial 13](./13-vanity-addresses.md) |
| Add paywalled APIs | [Tutorial 14](./14-x402-paywalled-apis.md) |
| Understand the math | [Tutorial 05](./05-bonding-curve-math.md) |
| Build an AI agent | [Tutorial 20](./20-mcp-server-ai-agents.md) |
| Stream real-time data | [Tutorial 21](./21-websocket-realtime-feeds.md) |
| Broadcast to Telegram | [Tutorial 22](./22-channel-bot-setup.md) |
| Use Mayhem Mode | [Tutorial 23](./23-mayhem-mode-trading.md) |
| Trade across programs | [Tutorial 24](./24-cross-program-trading.md) |
| Deploy live dashboards | [Tutorial 26](./26-live-dashboard-deployment.md) |
| Get price quotes & analytics | [Tutorial 28](./28-analytics-price-quotes.md) |
| Parse on-chain events | [Tutorial 29](./29-event-parsing-analytics.md) |
| Batch vanity generation | [Tutorial 30](./30-batch-shell-scripts.md) |
| Rust vanity deep dive | [Tutorial 31](./31-rust-vanity-deep-dive.md) |
| Build plugins | [Tutorial 32](./32-plugin-delivery.md) |
| Handle errors properly | [Tutorial 33](./33-error-handling-patterns.md) |
| Provide AMM liquidity | [Tutorial 34](./34-amm-liquidity-operations.md) |
| Admin protocol management | [Tutorial 35](./35-admin-protocol-management.md) |
| Build a payment facilitator | [Tutorial 36](./36-x402-facilitator-service.md) |
| Run security audits | [Tutorial 37](./37-security-auditing-verification.md) |
| Test & benchmark generators | [Tutorial 38](./38-testing-benchmarking.md) |
| Add AI enrichment to bots | [Tutorial 39](./39-channel-bot-ai-enrichment.md) |
| Build PumpOS desktop apps | [Tutorial 40](./40-pumpos-app-development.md) |
| Create plugin API handlers | [Tutorial 41](./41-plugin-gateway-api-handlers.md) |
| Define custom AI agents | [Tutorial 42](./42-custom-defi-agents-i18n.md) |
| Build interactive chat UIs | [Tutorial 43](./43-standalone-plugin-artifacts.md) |
| Work from the terminal instead of code | [Tutorial 45](./45-cli-quickstart.md) |

## Tutorials

### Core Token Operations

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 01 | [Create Your First Token](./01-create-token.md) | `createV2Instruction`, metadata, mint keypair | Beginner |
| 02 | [Buy Tokens from a Bonding Curve](./02-buy-tokens.md) | `buyInstructions`, `fetchBuyState`, slippage | Beginner |
| 03 | [Sell Tokens](./03-sell-tokens.md) | `sellInstructions`, `fetchSellState`, partial sells | Beginner |
| 04 | [Create and Buy Atomically](./04-create-and-buy.md) | `createV2AndBuyInstructions`, atomic transactions, frontrun protection | Beginner |

### Math & Pricing

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 05 | [Bonding Curve Math](./05-bonding-curve-math.md) | `getBuyTokenAmountFromSolAmount`, constant-product AMM, price impact | Intermediate |

### Advanced Operations

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 06 | [Token Migration to PumpAMM](./06-migration.md) | `migrateInstruction`, graduation detection, progress tracking, AMM pools | Intermediate |
| 07 | [Fee Sharing Setup](./07-fee-sharing.md) | `createFeeSharingConfig`, shareholders, BPS allocation | Intermediate |
| 08 | [Token Incentives](./08-token-incentives.md) | `claimTokenIncentives`, volume accumulators, daily rewards | Intermediate |
| 09 | [Fee System Deep Dive](./09-fee-system.md) | `computeFeesBps`, tiered fees, `FeeConfig`, supply-based tiers | Intermediate |

### Architecture & Infrastructure

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 10 | [Working with PDAs](./10-working-with-pdas.md) | `bondingCurvePda`, `feeSharingConfigPda`, all PDA derivation | Intermediate |
| 11 | [Building a Trading Bot](./11-trading-bot.md) | State monitoring, trade strategy, automated execution, slippage | Advanced |
| 12 | [Offline SDK vs Online SDK](./12-offline-vs-online.md) | `PumpSdk` vs `OnlinePumpSdk`, hybrid patterns, when to use each | Intermediate |

### Tools & Integrations

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 13 | [Generating Vanity Addresses](./13-vanity-addresses.md) | Rust generator, TypeScript generator, shell scripts, security | Beginner |
| 14 | [x402 Paywalled APIs](./14-x402-paywalled-apis.md) | HTTP 402, USDC micropayments, Express middleware, auto-paying client | Advanced |
| 15 | [Decoding On-Chain Accounts](./15-decoding-accounts.md) | `decodeGlobal`, `decodeBondingCurve`, batch decoding, account types | Intermediate |

### Monitoring & Operations

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 16 | [Monitoring Claims](./16-monitoring-claims.md) | Unclaimed tokens, creator vaults, fee distributions, cashback, real-time polling | Intermediate |

### Full-Stack & Integrations

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 17 | [Build a Monitoring Website](./17-monitoring-website.md) | Live dashboard, real-time bonding curve UI, WebSocket integration | Advanced |
| 18 | [Telegram Bot](./18-telegram-bot.md) | Price alerts, claim checking, graduation notifications, grammY framework | Advanced |
| 19 | [CoinGecko Integration](./19-coingecko-integration.md) | SOL/USD prices, token discovery, price comparison, API usage | Intermediate |

### AI & Agents

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 20 | [MCP Server for AI Agents](./20-mcp-server-ai-agents.md) | Model Context Protocol, tool schemas, Claude/GPT integration, non-custodial | Advanced |
| 25 | [DeFi Agents Integration](./25-defi-agents-integration.md) | 43 agent definitions, multi-agent routing, OpenAI/Anthropic, agent API | Intermediate |

### Real-Time Streaming

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 21 | [WebSocket Real-Time Feeds](./21-websocket-realtime-feeds.md) | Relay server, browser/Node.js clients, launch filtering, custom relay | Intermediate |
| 22 | [Channel Bot — Telegram Broadcasting](./22-channel-bot-setup.md) | Read-only Telegram feed, event decoding, discriminators, Docker/Railway | Advanced |
| 26 | [Live Dashboard Deployment](./26-live-dashboard-deployment.md) | Terminal UI, trade analytics, whale alerts, Vercel/Docker deploy | Beginner |

### Advanced Trading

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 23 | [Mayhem Mode Trading](./23-mayhem-mode-trading.md) | Mayhem PDAs, Token-2022, fee tier differences, vault routing | Advanced |
| 24 | [Cross-Program Trading](./24-cross-program-trading.md) | Pump → PumpAMM lifecycle, graduation detection, unified trading, BothPrograms | Intermediate |
| 27 | [Cashback & Social Fee PDAs](./27-cashback-social-fees.md) | Cashback rewards, volume accumulators, social fee PDAs, identity linking | Intermediate |

### Analytics & Pricing

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 28 | [Analytics & Price Quotes](./28-analytics-price-quotes.md) | All quote functions, price impact, market cap, graduation progress, real-time feeds | Intermediate |
| 29 | [Event Parsing & Analytics](./29-event-parsing-analytics.md) | 20+ event types, Anchor EventParser, log subscription, trade aggregation | Intermediate |

### Tooling & Scripts

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 30 | [Batch Shell Scripts](./30-batch-shell-scripts.md) | generate-vanity.sh, batch-generate.sh, verify-keypair.sh, security practices | Beginner |
| 31 | [Rust Vanity Deep Dive](./31-rust-vanity-deep-dive.md) | Rayon parallelism, MatchTarget, difficulty estimation, 100K+ keys/sec benchmarks | Advanced |
| 32 | [Plugin Delivery Marketplace](./32-plugin-delivery.md) | Plugin manifest, 4 UI modes, standalone apps, speraxOS client SDK | Intermediate |

### Error Handling & Robustness

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 33 | [Error Handling Patterns](./33-error-handling-patterns.md) | Typed SDK errors, fee validation, transaction retries, RPC error recovery | Intermediate |

### AMM & Protocol Administration

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 34 | [AMM Liquidity Operations](./34-amm-liquidity-operations.md) | Deposit, withdraw, LP tokens, coin-creator fees, pool state, AMM events | Advanced |
| 35 | [Admin & Protocol Management](./35-admin-protocol-management.md) | Protocol toggles, authority management, fee configs, social PDAs, token incentives | Advanced |

### Payments & Security

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 36 | [x402 Facilitator Service](./36-x402-facilitator-service.md) | Payment verification, settlement, 3-role architecture, event listeners, USDC | Intermediate |
| 37 | [Security Auditing & Verification](./37-security-auditing-verification.md) | 9-check keypair verifier, dependency audit, permission scanner, CI/CD pipeline | Beginner |
| 38 | [Testing & Benchmarking](./38-testing-benchmarking.md) | CLI tests, fuzz testing, security properties, Rust vs TS benchmarks, stress tests | Intermediate |

### Bot Intelligence

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 39 | [Channel Bot AI & GitHub Enrichment](./39-channel-bot-ai-enrichment.md) | Groq AI summaries, GitHub metadata, first-claim detection, rich HTML cards, rate limiting | Advanced |

### Platform & Ecosystem

| # | Tutorial | Topics | Difficulty |
|---|---------|--------|------------|
| 40 | [Building PumpOS Apps](./40-pumpos-app-development.md) | PumpOS desktop, NTX API, file system, event bus, Pump Store, window manager | Intermediate |
| 41 | [Plugin Gateway API Handlers](./41-plugin-gateway-api-handlers.md) | 17 serverless handlers, edge functions, Plugin SDK, schema validation, deployment | Advanced |
| 42 | [Custom DeFi Agents & i18n](./42-custom-defi-agents-i18n.md) | Agent JSON schema, 18 languages, manifest registry, OpenAI/Claude integration | Beginner |
| 43 | [Standalone Plugin Artifacts](./43-standalone-plugin-artifacts.md) | Interactive iframe UIs, host-plugin messaging, embedded dashboards, trading forms | Advanced |
| 44 | [Complete Swap Build](./44-complete-swap-build.md) | End-to-end swap construction across the bonding curve and PumpAMM | Advanced |
| 45 | [The `pump` CLI in Ten Minutes](./45-cli-quickstart.md) | Reading state, quoting, trading, launching with a vanity mint, and scripting with `--json` | Beginner |

## Prerequisites

- **Node.js 18+** (20+ recommended)
- A Solana wallet with devnet SOL (`solana airdrop 2`)
- Basic TypeScript knowledge
- For tutorials 13+: familiarity with the core SDK from tutorials 01-04

## Key Concepts

Before you start, here's the terminology used throughout the tutorials:

| Term | Meaning |
|------|---------|
| **Bonding curve** | The initial price discovery mechanism — a constant-product AMM that determines token price based on virtual reserves |
| **Graduation** | When a bonding curve fills up and migrates to PumpAMM |
| **PumpAMM** | The constant-product AMM pool that graduated tokens trade on |
| **Lamports** | Smallest unit of SOL. `1 SOL = 1,000,000,000 lamports` |
| **BN** | `bn.js` — the library used for all financial math (avoids JavaScript number precision loss) |
| **PDA** | Program Derived Address — deterministic addresses derived from seeds and a program ID |
| **BPS** | Basis points. `1 BPS = 0.01%`. `10,000 BPS = 100%` |
| **Mayhem mode** | Alternate PDA routing through the Mayhem program (set per-token at creation) |

## Resources

- [Getting Started Guide](../docs/getting-started.md) — SDK installation and first transaction
- [Ecosystem Overview](../docs/ecosystem.md) — everything in this repository
- [API Reference](../docs/api-reference.md) — every exported function and type
- [Examples](../docs/examples.md) — 20+ standalone code examples
- [Troubleshooting](../docs/TROUBLESHOOTING.md) — common issues and fixes

