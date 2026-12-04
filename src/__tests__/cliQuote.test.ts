/**
 * `pump quote` on a graduated token.
 *
 * Once a coin migrates, the program zeroes its bonding curve, so curve math
 * prices every trade at nothing. The quote has to come from the PumpAMM pool,
 * which is where `pump buy` and `pump sell` actually fill.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { Command } from "commander";

import { registerQuoteCommand } from "../cli/commands/quote";
import { CliContext, CliError } from "../cli/context";
import { poolPriceImpact } from "../cli/poolQuote";
import type { Pool } from "../state";
import {
  makeBondingCurve,
  makeFeeConfig,
  makeGlobal,
  makeGraduatedBondingCurve,
} from "./fixtures";

const MINT = new PublicKey("So11111111111111111111111111111111111111112");

// A real mainnet pool, read on 2026-12-04: 151.4M tokens against 780.4 SOL,
// with the small negative virtual offset a synthetic migration leaves behind.
const POOL_BASE = new BN("151400527115225");
const POOL_QUOTE = new BN("780415356614");
const POOL_VIRTUAL_QUOTE = new BN(-165_340);

let dir: string;
let savedConfigDir: string | undefined;
let written: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pump-cli-quote-"));
  savedConfigDir = process.env.PUMP_CONFIG_DIR;
  process.env.PUMP_CONFIG_DIR = dir;
  written = [];
  jest.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  if (savedConfigDir === undefined) delete process.env.PUMP_CONFIG_DIR;
  else process.env.PUMP_CONFIG_DIR = savedConfigDir;
  rmSync(dir, { recursive: true, force: true });
});

function makeContext(json: boolean): CliContext {
  const ctx = new CliContext({ json, rpc: "http://127.0.0.1:8899" });
  jest.spyOn(ctx.sdk, "fetchGlobal").mockResolvedValue(makeGlobal());
  jest.spyOn(ctx.sdk, "fetchFeeConfig").mockResolvedValue(makeFeeConfig());
  jest
    .spyOn(ctx.sdk, "fetchPool")
    .mockResolvedValue({ virtualQuoteReserves: POOL_VIRTUAL_QUOTE } as Pool);
  return ctx;
}

async function runQuote(ctx: CliContext, args: string[]): Promise<string> {
  const program = new Command();
  program.exitOverride();
  registerQuoteCommand(program, () => ctx);
  await program.parseAsync(["node", "pump", "quote", ...args]);
  return written.join("");
}

describe("pump quote buy on a graduated token", () => {
  function stubGraduatedBuy(ctx: CliContext) {
    jest
      .spyOn(ctx.sdk, "fetchBondingCurve")
      .mockResolvedValue(makeGraduatedBondingCurve());
    return jest.spyOn(ctx.sdk, "ammQuoteBuy").mockResolvedValue({
      tokensOut: new BN("191835803289"),
      solSpent: new BN(1_000_000_000),
      feesLamports: new BN(9_900_992),
      poolBaseAmount: POOL_BASE,
      poolQuoteAmount: POOL_QUOTE,
    });
  }

  it("quotes the tokens the AMM pool pays out, not the retired curve's zero", async () => {
    const ctx = makeContext(true);
    const ammQuote = stubGraduatedBuy(ctx);

    const out = JSON.parse(await runQuote(ctx, ["buy", MINT.toBase58(), "--sol", "1"]));

    expect(ammQuote).toHaveBeenCalledTimes(1);
    expect(ammQuote.mock.calls[0]![0].quoteAmountIn.toString()).toBe("1000000000");
    expect(out.graduated).toBe(true);
    expect(out.venue).toBe("amm");
    expect(out.tokensOut).toBe("191835803289");
    expect(out.tokensOutUi).toBeCloseTo(191_835.803289, 6);
    expect(out.feesLamports).toBe("9900992");
    // 1 SOL for 191,835.803289 tokens is 5,212 lamports per whole token.
    expect(out.effectivePricePerTokenLamports).toBe("5212");
  });

  it("reports the pool's price move for the trade", async () => {
    const ctx = makeContext(true);
    stubGraduatedBuy(ctx);

    const out = JSON.parse(await runQuote(ctx, ["buy", MINT.toBase58(), "--sol", "1"]));

    const expected = poolPriceImpact({
      baseReserve: POOL_BASE,
      quoteReserve: POOL_QUOTE.add(POOL_VIRTUAL_QUOTE),
      baseDelta: new BN("191835803289").neg(),
      quoteDelta: new BN(1_000_000_000 - 9_900_992),
    });
    expect(out.priceBeforeLamports).toBe(expected.priceBefore.toString());
    expect(out.priceAfterLamports).toBe(expected.priceAfter.toString());
    expect(out.priceImpactBps).toBe(expected.impactBps);
    // 0.99 SOL into a 780 SOL pool moves the price about a quarter of a percent.
    expect(out.priceImpactBps).toBeGreaterThanOrEqual(24);
    expect(out.priceImpactBps).toBeLessThanOrEqual(26);
  });

  it("prints the pool quote in the human view", async () => {
    const ctx = makeContext(false);
    stubGraduatedBuy(ctx);

    const out = await runQuote(ctx, ["buy", MINT.toBase58(), "--sol", "1"]);

    expect(out).toContain("191.84K tokens");
    expect(out).toContain("PumpAMM pool");
    expect(out).not.toContain("0 tokens");
  });

  it("explains a graduated token whose pool cannot be read", async () => {
    const ctx = makeContext(true);
    jest
      .spyOn(ctx.sdk, "fetchBondingCurve")
      .mockResolvedValue(makeGraduatedBondingCurve());
    jest
      .spyOn(ctx.sdk, "ammQuoteBuy")
      .mockRejectedValue(new Error("Account does not exist"));

    const failure = await runQuote(ctx, ["buy", MINT.toBase58(), "--sol", "1"]).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(CliError);
    expect((failure as CliError).message).toMatch(/PumpAMM pool/);
    expect((failure as CliError).hint).toMatch(/migrat/i);
  });
});

describe("pump quote sell on a graduated token", () => {
  it("quotes the SOL the AMM pool pays out", async () => {
    const ctx = makeContext(true);
    jest
      .spyOn(ctx.sdk, "fetchBondingCurve")
      .mockResolvedValue(makeGraduatedBondingCurve());
    const ammQuote = jest.spyOn(ctx.sdk, "ammQuoteSell").mockResolvedValue({
      solOut: new BN("5069608706"),
      tokensSold: new BN("1000000000000"),
      feesLamports: new BN(51_208_170),
      poolBaseAmount: POOL_BASE,
      poolQuoteAmount: POOL_QUOTE,
    });

    const out = JSON.parse(
      await runQuote(ctx, ["sell", MINT.toBase58(), "--tokens", "1000000"]),
    );

    expect(ammQuote.mock.calls[0]![0].baseAmountIn.toString()).toBe("1000000000000");
    expect(out.graduated).toBe(true);
    expect(out.venue).toBe("amm");
    expect(out.solOut).toBe("5069608706");
    expect(out.feesLamports).toBe("51208170");
    // The pool has no u64 sell ceiling, so the curve's overflow warning is off.
    expect(out.willOverflow).toBe(false);
    expect(out.maxSafeAmount).toBeNull();
    // Selling 1M tokens into 151.4M moves the price down about 1.3%.
    expect(out.priceImpactBps).toBeGreaterThanOrEqual(125);
    expect(out.priceImpactBps).toBeLessThanOrEqual(135);
  });
});

describe("pump quote on a live bonding curve", () => {
  it("still prices from the curve and never touches the pool", async () => {
    const ctx = makeContext(true);
    jest.spyOn(ctx.sdk, "fetchBondingCurve").mockResolvedValue(makeBondingCurve());
    const ammQuote = jest.spyOn(ctx.sdk, "ammQuoteBuy");

    const out = JSON.parse(await runQuote(ctx, ["buy", MINT.toBase58(), "--sol", "1"]));

    expect(ammQuote).not.toHaveBeenCalled();
    expect(out.graduated).toBe(false);
    expect(out.venue).toBe("curve");
    expect(new BN(out.tokensOut).gtn(0)).toBe(true);
  });
});

describe("poolPriceImpact", () => {
  it("scales prices like the curve analytics: quote units per raw token, times 1e9", () => {
    const { priceBefore } = poolPriceImpact({
      baseReserve: new BN(1_000_000),
      quoteReserve: new BN(5_000),
      baseDelta: new BN(0),
      quoteDelta: new BN(0),
    });
    expect(priceBefore.toString()).toBe("5000000");
  });

  it("is a positive move for a buy and for a sell", () => {
    const pool = { baseReserve: new BN(1_000_000_000), quoteReserve: new BN(1_000_000_000) };
    const buy = poolPriceImpact({
      ...pool,
      baseDelta: new BN(-9_900_990),
      quoteDelta: new BN(10_000_000),
    });
    const sell = poolPriceImpact({
      ...pool,
      baseDelta: new BN(10_000_000),
      quoteDelta: new BN(-9_900_990),
    });
    expect(buy.priceAfter.gt(buy.priceBefore)).toBe(true);
    expect(buy.impactBps).toBeGreaterThan(0);
    expect(sell.priceAfter.lt(sell.priceBefore)).toBe(true);
    expect(sell.impactBps).toBeGreaterThan(0);
  });

  it("reports no move for an empty pool instead of dividing by zero", () => {
    expect(
      poolPriceImpact({
        baseReserve: new BN(0),
        quoteReserve: new BN(0),
        baseDelta: new BN(0),
        quoteDelta: new BN(0),
      }),
    ).toEqual({ priceBefore: new BN(0), priceAfter: new BN(0), impactBps: 0 });
  });
});
