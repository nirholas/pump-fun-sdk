# Pump SDK — Agent Development Guidelines

> Unofficial community PumpFun SDK for creating, buying, and selling tokens on the Solana blockchain. Bonding curve pricing, AMM migration, tiered fees, creator fee sharing, token incentives, and vanity address generation.

## Project Overview

The Pump SDK (`@nirholas/pump-sdk`) is a TypeScript SDK for the Pump protocol — a Solana-based token launchpad. It provides offline-first instruction builders for token creation, buying, selling, migration, and fee management across three on-chain programs.

The repository also includes:
- **Rust vanity address generator** — multi-threaded, 100K+ keys/sec with rayon + solana-sdk
- **TypeScript vanity generator** — educational reference implementation with @solana/web3.js
- **MCP server** — Model Context Protocol server for AI agent integration (67 tools)
- **Telegram bot** — PumpFun activity monitor with 10 commands (fee claims, CTO alerts, whale trades, graduation)
- **WebSocket relay server** — Real-time token launch broadcasting to browser clients
- **Live dashboards** — Standalone browser UIs for token launches and trade analytics
- **x402 payment protocol** — HTTP 402 micropayments with Solana USDC
- **Lair-TG** — unified Telegram bot platform for DeFi intelligence
- **Shell scripts** — production Bash wrappers for solana-keygen
- **Tutorials**: 45 hands-on guides covering the full SDK
- **Documentation site**: sdk.pumpk.it, a hash-routed static site built from `website/` by `scripts/build-site.mjs`

## Architecture

| Component | Directory | Language |
|-----------|-----------|----------|
| Core SDK | `src/` | TypeScript |
| Rust vanity generator | `rust/` | Rust |
| TypeScript vanity generator | `typescript/` | TypeScript |
| MCP server | `mcp-server/` | TypeScript |
| Telegram bot | `telegram-bot/` | TypeScript |
| WebSocket relay | `websocket-server/` | TypeScript |
| Live dashboards | `live/` | HTML/JS |
| x402 payment protocol | `x402/` | TypeScript |
| Lair-TG | `lair-tg/` | TypeScript |
| Website (PumpOS) | `website/` | HTML/CSS/JS |
| Tutorials | `tutorials/` | Markdown |
| Shell scripts | `scripts/` | Bash |
| Test suites | `tests/` | Mixed |
| Documentation | `docs/` | Markdown |
| Security audits | `security/` | Markdown |
| Agent skills | `skills/` | Markdown |
| Agent prompts | `prompts/` | Markdown |
| Audit & verification tools | `tools/` | Mixed |

## Commands

Run from the repository root (Node.js `^22.20.0` or `>=24.5.0`):

```bash
npm ci
npm run build        # tsup, emits dist/
npm test             # jest
npm run typecheck    # tsc --noEmit --isolatedModules
npm run lint         # eslint
npm run check:docs   # compile the README and getting-started snippets against src/
npm run build:site   # assemble dist-site/ for sdk.pumpk.it and run the SEO check
```

The MCP server has its own package: `cd mcp-server && npm install && npm test` (vitest).

## On-Chain Programs

| Program | ID | Purpose |
|---------|-----|---------|
| Pump | `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` | Bonding curve operations |
| PumpAMM | `pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA` | Graduated AMM pools |
| PumpFees | `pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ` | Fee sharing |
## Official Pump Protocol Docs

**Canonical protocol documentation** from pump-fun/pump-public-docs lives in `https://github.com/pump-fun/pump-public-docs`. Always read the relevant file before modifying on-chain interaction code.

| Topic | File |
|-------|------|
| Pump program (bonding curve state, instructions) | `https://github.com/pump-fun/pump-public-docs/blob/main/docs/PUMP_PROGRAM_README.md` |
| Creator fees (bonding curve) | `https://github.com/pump-fun/pump-public-docs/blob/main/docs/PUMP_CREATOR_FEE_README.md` |
| PumpSwap AMM (pool state, swap instructions) | `https://github.com/pump-fun/pump-public-docs/blob/main/docs/PUMP_SWAP_README.md` |
| PumpSwap SDK (method mapping, autocomplete) | `https://github.com/pump-fun/pump-public-docs/blob/main/docs/PUMP_SWAP_SDK_README.md` |
| Creator fees (AMM pools) | `https://github.com/pump-fun/pump-public-docs/blob/main/docs/PUMP_SWAP_CREATOR_FEE_README.md` |
| Dynamic fee tiers | `https://github.com/pump-fun/pump-public-docs/blob/main/docs/FEE_PROGRAM_README.md` |
| Cashback rewards | `https://github.com/pump-fun/pump-public-docs/blob/main/docs/PUMP_CASHBACK_README.md` |
| CU optimization FAQ | `https://github.com/pump-fun/pump-public-docs/blob/main/docs/FAQ.md` |
| create_v2, mayhem mode, Token2022, social fees | `https://github.com/pump-fun/pump-public-docs/blob/main/README.md` |
| Holder rewards and cashback deprecation | `https://github.com/pump-fun/pump-public-docs/blob/main/docs/HOLDER_REWARDS_README.md` |
| Official IDL files | `https://github.com/pump-fun/pump-public-docs/blob/main/idl/pump.json`, `pump_amm.json`, `pump_fees.json` |
## SDK Design

- **`PumpSdk`** (offline) — Builds `TransactionInstruction[]` without a connection. Singleton: `PUMP_SDK`
- **`OnlinePumpSdk`** (online) — Extends offline SDK with RPC fetchers for account state
- All instruction methods return `TransactionInstruction[]`, never `Transaction` objects

## Agent Skill Files

See `.github/skills/` for the detailed skill documents (41 at the time of writing). Each skill has an `applyTo` frontmatter pattern, so a skill is only loaded when you edit files matching its glob.

Key skills: pump-sdk-core, bonding-curve, bonding-curve-math, token-lifecycle, fee-system, fee-sharing, token-incentives, solana-program-architecture, solana-wallet, rust-vanity-gen, rust-vanity-generator, typescript-vanity-generator, mcp-server, shell-scripting-cli, security-practices.

## MCP Server Status

The MCP server is **implemented** in `mcp-server/`. It provides 67 tools, 3 resource URIs (1 static, 2 templates), and 5 prompts via MCP v2024-11-05. See `mcp-server/README.md`.

## Well-Known Files

- `.well-known/ai-plugin.json` — AI plugin manifest
- `.well-known/agent.json` — Agent capabilities and configuration
- `.well-known/skills.json` — Skills registry
- `.well-known/security.txt` — Security contact information
- `llms.txt` — LLM context (quick reference)
- `llms-full.txt` — LLM context (comprehensive)

## Security Rules

1. **ONLY** official Solana Labs crypto libraries: `solana-sdk`, `@solana/web3.js`, `solana-keygen`
2. Zeroize all key material after use
3. Set keypair file permissions to `0600`
4. No network calls for key generation
5. See `security/SECURITY_CHECKLIST.md` for 60+ item checklist

### Terminal Management (MANDATORY)

> **CRITICAL: Every terminal you open MUST be killed after use. No exceptions.**

- **Always use background terminals** (`isBackground: true`) for every command so a terminal ID is returned
- **Always kill the terminal** (`kill_terminal`) after the command completes, whether it succeeds or fails — **never leave terminals open**
- Do not reuse foreground shell sessions — stale sessions block future terminal operations in Codespaces
- In GitHub Codespaces, agent-spawned terminals may be hidden — they still work. Do not assume a terminal is broken if you cannot see it
- If a terminal appears unresponsive, kill it and create a new one rather than retrying in the same terminal
- **Failure to kill terminals is a blocking violation** — treat it as seriously as a security issue

### File Management (MANDATORY)

- **Always close files when done** — do not leave files open in the editor after finishing edits or reads

### Forbidden Commands

- **NEVER run `npx tsc --noEmit`** — use `npm run typecheck` instead if type-checking is needed

## Telegram feeds (read before touching `channel-bot/`)

`channel-bot/` is one codebase deployed as two feeds, selected by `FEED_PROFILE`:

- `github-first-claims` → [@pumpfunclaims](https://t.me/pumpfunclaims) (`-1003533969743`, @pumpclaimsbot, service `pumpfun-claims-bot`, env `.env.claims`)
- `graduations` → [@migratedpumpfun](https://t.me/migratedpumpfun) (`-1003818751043`, @pumpgraduatedbot, service `pumpfun-channel-bot`, env `.env`)

@pumpfunclaims exists to report the **first attributable reward claim for each
GitHub developer–coin pair**. A developer's previous claim on coin A must not
suppress their first claim on coin B; repeat claims for the same pair stay out.
The developer need not launch the coin or put its CA in GitHub. Prior claimed
coins are context. Read [the product contract](docs/github-claims-product.md)
and `channel-bot/CLAUDE.md` before changing the feed.

The runtime attributes a coin only when a same-transaction distribution event
names the mint and pays the claimed social fee PDA. Pair eligibility never uses
the shared PDA lifetime or market-cap ranking. The dedicated project is
[nirholas/pumpfun-github-claims](https://github.com/nirholas/pumpfun-github-claims).
Publishing source there does not authorize a production cutover. Plain creator
fee collections, repeated pair claims, graduations, launches, whales and test
posts do not belong in the claims channel.

## Contributing

- Follow the existing code style
- Test changes before submitting PRs
- Update documentation when adding features
- See [CONTRIBUTING.md](CONTRIBUTING.md) for full guidelines
