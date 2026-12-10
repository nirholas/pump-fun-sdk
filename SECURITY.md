# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 1.x.x (latest) | :white_check_mark: Active security updates |
| < 1.0.0 | :x: No longer supported |

---

## Reporting a Vulnerability

**Do NOT report security vulnerabilities through public GitHub issues.**

To report a vulnerability, please email:

**security@pump.fun** (or open a [private security advisory](https://github.com/nirholas/pump-fun-sdk/security/advisories/new) on GitHub)

### What to Include

- Description of the vulnerability
- Steps to reproduce
- Affected version(s)
- Potential impact assessment
- Suggested fix (if you have one)

### Response Timeline

| Stage | Expected Time |
|-------|---------------|
| Acknowledgment | Within 48 hours |
| Initial assessment | Within 1 week |
| Patch development | Varies by severity |
| Public disclosure | After fix is released |

We follow [responsible disclosure](https://en.wikipedia.org/wiki/Responsible_disclosure). We will credit reporters in the changelog (unless you prefer anonymity).

---

## Scope

### In Scope

- Vulnerabilities in the `src/` SDK code
- Instruction building logic that could produce malicious transactions
- Private key exposure risks
- Dependency vulnerabilities in production packages
- PDA derivation correctness (wrong accounts could lead to fund loss)
- Fee calculation errors that could cause financial loss

### Out of Scope

- Vulnerabilities in the Pump.fun on-chain programs themselves (report to Pump.fun directly)
- Issues in the Rust or TypeScript vanity generators (these are offline tools)
- Social engineering attacks
- Denial of service against RPC endpoints

---

## Security Considerations

### Private Key Handling

The SDK **never handles private keys** directly. All instruction builders return `TransactionInstruction[]` — signing is always external to the SDK. However, applications using the SDK should:

- **Never log or transmit private keys**
- **Use hardware wallets** for production signing
- **Zeroize key material** after use (fill key arrays with zeros)
- **Set file permissions to `0600`** for any keypair files

### RPC Trust

`OnlinePumpSdk` trusts the RPC endpoint to return correct account data. A malicious RPC could return fabricated state, causing the SDK to build instructions with incorrect parameters. Mitigations:

- **Use trusted RPC providers** (official Solana endpoints, reputable third-party providers)
- **Validate critical state** before executing high-value transactions
- **Compare state** from multiple RPC endpoints for high-value operations
- **Sign transactions offline** after verifying instruction contents

### Financial Math

All financial calculations use `BN` (bn.js) for arbitrary-precision arithmetic. **Never** convert to JavaScript `number` for intermediate calculations:

```typescript
// DANGEROUS — precision loss above 2^53
const amount = Number(bnValue); // DON'T

// SAFE — arbitrary precision
const amount = bnValue.mul(otherBn); // DO
```

### Slippage Protection

Always set appropriate slippage when building buy/sell instructions. `buyInstructions` and `sellInstructions` take slippage in percent (`5` = 5%), and the SDK computes the slippage-adjusted bounds from it. A very wide tolerance exposes you to front-running:

```typescript
// DANGEROUS: a sandwich can take half the trade's value
slippage: 100  // accepts a price up to 100% worse

// RECOMMENDED: 1-5% for most trades
slippage: 5  // 5% maximum price movement
```

A decimal fraction in a percent slot does the opposite: `slippage: 0.05` is a 0.05% tolerance, and the trade fails on almost any price movement. The routed and AMM convenience methods take a decimal instead. See [Slippage units](docs/TROUBLESHOOTING.md#slippage-units) for the unit of every method.

### Fee Sharing Validation

The SDK validates fee sharing configurations client-side before building instructions:

- Shareholders: 1–10
- Share BPS: each > 0
- Total: exactly 10,000 BPS (100%)
- No duplicate addresses

These checks prevent common configuration errors. However, the on-chain program performs its own validation — the SDK checks are a convenience, not a security boundary.

### Dependency Supply Chain

The SDK depends only on well-established, audited packages:

| Dependency | Source | Trust |
|-----------|--------|-------|
| `@solana/web3.js` | Solana Labs | Official |
| `@solana/spl-token` | Solana Labs | Official |
| `@coral-xyz/anchor` | Coral/Anchor | Official |
| `bn.js` | indutny | Widely used, audited |
| `@pump-fun/pump-swap-sdk` | Pump.fun | Official |

**No third-party crypto libraries are used.** All cryptographic operations go through official Solana Labs packages.

### What the SDK Does NOT Do

- **Does not generate keypairs** — Use `@solana/web3.js` `Keypair.generate()` or `solana-keygen`
- **Does not sign transactions** — Signing is your application's responsibility
- **Does not send transactions** — RPC submission is external
- **Does not store state** — All state is fetched fresh from RPC
- **Does not make network calls** (in `PumpSdk` mode) — Fully offline

---

## Security Checklist for SDK Users

- [ ] Use `BN` for all financial amounts — never JavaScript `number`
- [ ] Set slippage to a reasonable value (1–10%) — never 100%
- [ ] Check `bondingCurve.complete` before choosing bonding curve vs AMM instructions
- [ ] Verify fee sharing shares total exactly 10,000 BPS
- [ ] Use trusted RPC endpoints
- [ ] Never log private keys or mnemonics
- [ ] Zeroize key material after use
- [ ] Keep dependencies updated (`npm audit`)
- [ ] Review transaction instructions before signing

<!-- pq-crypto:start -->
## Cryptography and post-quantum readiness

Reviewed 2026-12-10 against NIST FIPS 203 (ML-KEM), FIPS 204 (ML-DSA) and FIPS 205 (SLH-DSA), NIST IR 8547 and NSA CNSA 2.0.

| Area | What this repository uses | Quantum status |
|---|---|---|
| Transport (Node.js) | TLS comes from the OpenSSL bundled with Node. `engines.node` is `^22.20.0 \|\| >=24.5.0`. | Node 22.20+ and 24.5+ bundle OpenSSL 3.5, which offers the hybrid X25519MLKEM768 key exchange (X25519 plus ML-KEM-768, FIPS 203) by default. Node 18 and 20 are end of life and bundle OpenSSL 3.0, which cannot negotiate it. |
| Solana keys | The SDK builds Solana instructions and signs nothing itself. The tools around it generate Ed25519 keypairs with `Keypair.generate()` (CSPRNG) in the TypeScript generator and the MCP wallet tools, `Keypair::new()` in the Rust vanity grinder, and `crypto.getRandomValues` plus `crypto.subtle` Ed25519 in the browser grinder. Transactions are signed with Ed25519 as the Solana protocol requires. | Quantum-vulnerable. NIST IR 8547 deprecates EdDSA after 2030 and disallows it after 2035. Account keys can only move to a post-quantum scheme through a Solana protocol change; this repository will follow one when it ships. |
| Key files and memory | Generated keypair files are written mode 0600 (`typescript/src/lib/output.ts`, `src/cli/commands/vanity.ts`, which also refuses to overwrite and creates its directory 0700),. The MCP server keeps generated keys only in memory, never returns them from a resource read, and zeroes them on shutdown. | Symmetric and local. Nothing to migrate. |
| Rust crate | `rust/` is a local vanity-address grinder. It makes no network connections, so it has no TLS to configure. | Nothing to migrate. |
| Demo and site data | `pumpfun-site/app.js` and `pumpkit/packages/web` use `Math.random` to shuffle and generate sample cards and a demo claim feed on the marketing pages. None of it gates access or becomes a key. | Not a security use. |

Dates that apply: NIST IR 8547 (final, October 2026) deprecates quantum-vulnerable signatures and key establishment (RSA, ECDSA, EdDSA, ECDH) after 2030 and disallows them after 2035, and disallows 112-bit symmetric ciphers in 2030. CNSA 2.0 requires quantum-resistant algorithms in new US National Security System acquisitions from 2027-01-01. AES-256 and SHA-256 or stronger keep their security margin against quantum search.

Report a weakness in this section the same way as any other vulnerability. To re-run the scan: `node scripts/pq-scan.mjs <path-to-this-repo>` from [nirholas/three.ws](https://github.com/nirholas/three.ws).
<!-- pq-crypto:end -->
