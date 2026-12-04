/**
 * Quotes for a graduated token, priced from its PumpAMM pool.
 *
 * Migration zeroes the bonding curve, so the curve analytics price every
 * trade on a graduated token at nothing. `pump buy` and `pump sell` fill
 * against the pool through the routed builders; these helpers quote the same
 * pool with the same math, so the number a user is shown is the number the
 * trade is built from.
 */

import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";

import type { PriceImpactResult } from "../analytics";
import type { CliContext } from "./context";
import { CliError } from "./context";

/** The scale `PriceImpactResult` prices use: quote units per raw token, times 1e9. */
const PRICE_SCALE = new BN(1_000_000_000);

export interface PoolQuote extends PriceImpactResult {
  /** LP, protocol and creator fees the pool takes on the trade, in lamports. */
  feesLamports: BN;
}

/**
 * Spot price of a constant-product pool before and after a trade.
 *
 * `quoteReserve` is the reserve the pool prices against, which on a pool a
 * synthetic migration created is the vault balance plus its signed virtual
 * offset. The deltas are signed from the pool's side: a buy takes base out
 * (negative `baseDelta`) and puts quote in. `impactBps` is the size of the
 * move, positive for both directions, as the curve analytics report it.
 */
export function poolPriceImpact({
  baseReserve,
  quoteReserve,
  baseDelta,
  quoteDelta,
}: {
  baseReserve: BN;
  quoteReserve: BN;
  baseDelta: BN;
  quoteDelta: BN;
}): Pick<PriceImpactResult, "priceBefore" | "priceAfter" | "impactBps"> {
  const price = (quote: BN, base: BN): BN =>
    base.lte(new BN(0)) || quote.lte(new BN(0))
      ? new BN(0)
      : quote.mul(PRICE_SCALE).div(base);

  const priceBefore = price(quoteReserve, baseReserve);
  const priceAfter = price(
    quoteReserve.add(quoteDelta),
    baseReserve.add(baseDelta),
  );
  const impactBps = priceBefore.isZero()
    ? 0
    : priceAfter.sub(priceBefore).abs().muln(10_000).div(priceBefore).toNumber();

  return { priceBefore, priceAfter, impactBps };
}

/**
 * Quote spending `solAmount` on a graduated token.
 *
 * `user` only selects which token accounts the swap state looks up; the quote
 * itself does not depend on it, so a wallet-free quote passes none.
 */
export async function quotePoolBuy(
  ctx: CliContext,
  mint: PublicKey,
  solAmount: BN,
  user: PublicKey = PublicKey.default,
): Promise<PoolQuote> {
  const [quote, pool] = await readPool(mint, () =>
    Promise.all([
      ctx.sdk.ammQuoteBuy({ mint, user, quoteAmountIn: solAmount }),
      ctx.sdk.fetchPool(mint),
    ]),
  );

  return {
    ...poolPriceImpact({
      baseReserve: quote.poolBaseAmount,
      quoteReserve: quote.poolQuoteAmount.add(pool.virtualQuoteReserves),
      baseDelta: quote.tokensOut.neg(),
      quoteDelta: solAmount.sub(quote.feesLamports),
    }),
    outputAmount: quote.tokensOut,
    feesLamports: quote.feesLamports,
  };
}

/** Quote selling `tokenAmount` raw units of a graduated token. */
export async function quotePoolSell(
  ctx: CliContext,
  mint: PublicKey,
  tokenAmount: BN,
  user: PublicKey = PublicKey.default,
): Promise<PoolQuote> {
  const [quote, pool] = await readPool(mint, () =>
    Promise.all([
      ctx.sdk.ammQuoteSell({ mint, user, baseAmountIn: tokenAmount }),
      ctx.sdk.fetchPool(mint),
    ]),
  );

  return {
    ...poolPriceImpact({
      baseReserve: quote.poolBaseAmount,
      quoteReserve: quote.poolQuoteAmount.add(pool.virtualQuoteReserves),
      baseDelta: tokenAmount,
      quoteDelta: quote.solOut.add(quote.feesLamports).neg(),
    }),
    outputAmount: quote.solOut,
    feesLamports: quote.feesLamports,
  };
}

/**
 * A curve flagged complete whose pool is not readable is a real, short-lived
 * state while the migration transaction lands. Say so instead of surfacing the
 * raw "account does not exist".
 */
async function readPool<T>(mint: PublicKey, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    throw new CliError(
      `${mint.toBase58()} has graduated, but its PumpAMM pool could not be read`,
      `The migration to PumpAMM may still be in flight: try again in a few seconds. (${(error as Error).message})`,
    );
  }
}
