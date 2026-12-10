/**
 * Block 0 tax: pump adds `Global::block0_tax_bps` to the protocol fee rate of
 * a bonding curve trade that lands in the coin's creation slot from any wallet
 * other than the curve's `tax_exempt_creator`
 * (https://github.com/pump-fun/pump-public-docs/blob/main/docs/BLOCK0_TAX.md).
 * Mainnet set the rate to 100 bps in slot 477516894 (SetBlock0TaxBps, tx
 * 53fhiZiomaQzWsUpeQM7oqaD4tPF9Q5of3Ki9yW4kbfNsi4KRV4Re7b7YrRuSBteTKCYrAiSKKz5uqFvZhsXn6rH).
 *
 * The numbers below are two finalized mainnet buys on one coin, both landed in
 * its creation slot 477933345, read from their `TradeEvent`s:
 *
 * - 3cn2W2gxbxwLZCSt8TpEQdcU5QVozAAuumuScyx8KKBNqWNxNFTPfjDUjuiXFU4X35hZzwVaGnapdLo9KZcHQfKY,
 *   from the tax_exempt_creator: sol_amount 2_500_000_000, fee_basis_points 95,
 *   fee 23_750_000, creator_fee 7_500_000, block0_fee 0.
 * - 336MZM7pQFYRrH3G8bhTuqN8Tr8efUirxLXkk3nByhKT2hZDinV21ZfRCqbeaPLXYdVthM7jTEi5PRdDkP9757Yc,
 *   from another wallet, right after: token_amount 91_299_527_288_354,
 *   sol_amount 3_300_000_000, fee_basis_points 195, fee 64_350_000,
 *   creator_fee 9_900_000, block0_fee 33_000_000.
 *
 * Wallet keys are synthetic; only the reserves, amounts and rates are real.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import type { AccountInfo } from "@solana/web3.js";
import BN from "bn.js";

import {
  getBuySolAmountFromTokenAmount,
  getBuyTokenAmountFromSolAmount,
  getSellSolAmountFromTokenAmount,
  getTokenAmountForTargetSol,
} from "../bondingCurve";
import { getBlock0TaxBps, getFee } from "../fees";
import { OnlinePumpSdk } from "../onlineSdk";
import { BONDING_CURVE_SIZE, GLOBAL_SIZE, PUMP_SDK, getPumpProgram } from "../sdk";
import { makeBondingCurve, makeGlobal } from "./fixtures";

const CREATION_SLOT = new BN(477_933_345);
const EXEMPT = new PublicKey(Buffer.alloc(32, 7));
const OTHER = new PublicKey(Buffer.alloc(32, 9));
const CURVE_CREATOR = new PublicKey(Buffer.alloc(32, 5));

// The rates both events report outside the tax: 95 bps protocol, 30 creator.
const global = makeGlobal({
  feeBasisPoints: new BN(95),
  creatorFeeBasisPoints: new BN(30),
  block0TaxBps: new BN(100),
});

// The curve right after the exempt creator's buy, i.e. the state the second
// buy traded against (its event's post-trade reserves minus its own deltas).
const curve = makeBondingCurve({
  virtualTokenReserves: new BN("990461538461539"),
  virtualQuoteReserves: new BN("32500000000"),
  realTokenReserves: new BN("710561538461539"),
  realQuoteReserves: new BN("2500000000"),
  creator: CURVE_CREATOR,
  createdAtSlot: CREATION_SLOT,
  taxExemptCreator: EXEMPT,
});

const TOKENS = new BN("91299527288354");
// 3_300_000_000 to the curve + 64_350_000 fee (195 bps) + 9_900_000 creator fee.
const CHARGED = new BN("3374250000");

const inCreationSlot = { slot: CREATION_SLOT, user: OTHER };

/**
 * The pump `Global` account 4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf as
 * mainnet served it at slot 479971674 (`getAccountInfo`, base64).
 */
const MAINNET_GLOBAL_B64 =
  "p+joschscn8B07uMqzQc4FKEV/LDgX0yeEQZY9zVX+1YuiTJmd2sAqoXbLKEtbxQlcw0MBaT4s9o4iJLQYxjnEXIpoVYaFoI" +
  "bQAQ2EfjzwMAAKwj/AYAAAAAeMX7UdECAACAxqR+jQMAXwAAAAAAAAAf6nQ58860xO9Lucx77kChpiYXG2hBX+3tQLeolW+E" +
  "5wHB4eQAAAAAAAUAAAAAAAAAIw4aouGuFB2Av47Cwk0D30dAGkzxbqmEZAaYWaxLEaeGZMbtYvZf2F4BetBUI28u9ir0Ubbw" +
  "Fd99FuEtSuRvi5wa4dtrsLhoxk+f41ywP8aDEbkpcMyMosUfIHDcBgSgvwGHrSds7/DZL9txKbAI5xTr12i65ZDD7TenD6Qq" +
  "zTHDjgluyPYe9YhbOGld1hJ8Guy253GjqLxBjGkARDXNvMtuvDsOAP8lUxGShjOeVF/4+pBX5WcFa9Vt3CSC5GnJ3Qa2zAnA" +
  "V8LPW4qda5xQ5VytaIxn5wcWiSRT22AAj1Qf6nQ58860xO9Lucx77kChpiYXG2hBX+3tQLeolW+E5wchXZlAeTaU4RYGbORZ" +
  "uBj9+bugx7QbeD+joSDKQZUyAaKLX9JqtHmmqcxsv2sLI+thiFo3HgEgrKkTvu89E4p46JMUH7GOnxV02BDheOGeMGBOMXWq" +
  "Lkoy38hgByfRBwkBNYRTYlYJT5EoGRJ++k5Ea0MzcheT0Th2+arb89x9C19udQGCIPlCZ3ADI3tNa0U3WbSlxpC1nDXZuxh6" +
  "CQy9KjOYep67E2eZq1mSWxPl3Iswgd8AXbQnwUePpG/4w0egdOlUPz43otBGInrdy06cd0xEJYxD7fJKqKrh8AIUZlvaTDjN" +
  "bbdDj1m0CLuew7TKnorR8fJGU8SZtXlsINv5sy3dnuo/ObNyEVxxhHwYRc+lNsaFB04DDkTQId4++eNcTLeA8I7i/uhL7ERq" +
  "V3gl2mjUOfqKXaOwxc/1D2P0VGsBQ55lEMA9ZfrZMeidBL4Ltw1Rlx9RxBX7NEwH20GfISICI1UWqRcTTGdYjEk4IK4VXulm" +
  "ZVd6wbcY2kfdzyoFDuan4iBou4hkCqV/kJMIxh/vcRoBY/WnVcBwvIYNH2NnIHzs2lvMbLHq8PFtaEBFZrGNVtJIGssxcDJl" +
  "bpBVHHhElkH4SVjcc6dqhdh1b1XALNrKiboZMnkMNoqxV+ktc8VLlrXJMZQeRupL4uDjESd0T8a3TPtFXv6vi9VxeSztRPwf" +
  "ePlKM9CQnF5rX7AhVwrY262N6P2z0g7RzZnrjk6HcBV+6+tnimVduZs39rEybHZX25DPuKh6vvjHtvLIaYgTAAAAAAAAALnS" +
  "/wAAAADG+nrzvtutOj1l82qryXQxsbvkwtL24OR8pgIDRS9dYQFkAAAAAAAAAPbjY/aFP8BoR4dSDPaZvZ0/rDjsLVijekDf" +
  "fE1+UZWPAQUeAAAAAAAAAGQAAAAAAAAA";

describe("block 0 tax", () => {
  describe("reproduces the mainnet buy from a non-exempt wallet in the creation slot", () => {
    it("quotes the SOL the program charged for the tokens", () => {
      expect(
        getBuySolAmountFromTokenAmount({
          global,
          feeConfig: null,
          mintSupply: curve.tokenTotalSupply,
          bondingCurve: curve,
          amount: TOKENS,
          trade: inCreationSlot,
        }).toString(),
      ).toBe(CHARGED.toString());
    });

    it("does not quote more tokens for that SOL than the program delivered", () => {
      const tokens = getBuyTokenAmountFromSolAmount({
        global,
        feeConfig: null,
        mintSupply: curve.tokenTotalSupply,
        bondingCurve: curve,
        amount: CHARGED,
        trade: inCreationSlot,
      });
      expect(tokens.lte(TOKENS)).toBe(true);
      // Within one part in a million: the exact-SOL inverse rounds down.
      expect(TOKENS.sub(tokens).muln(1_000_000).lt(TOKENS)).toBe(true);
    });

    it("charges the 100 bps tax as part of the protocol fee", () => {
      const solToCurve = new BN("3300000000");
      const fee = getFee({
        global,
        feeConfig: null,
        mintSupply: curve.tokenTotalSupply,
        bondingCurve: curve,
        amount: solToCurve,
        isNewBondingCurve: false,
        trade: inCreationSlot,
      });
      expect(fee.toString()).toBe(new BN(64_350_000 + 9_900_000).toString());
    });
  });

  describe("charges nothing extra when the program would not", () => {
    const quote = (trade?: { slot: BN | number; user: PublicKey }) =>
      getBuySolAmountFromTokenAmount({
        global,
        feeConfig: null,
        mintSupply: curve.tokenTotalSupply,
        bondingCurve: curve,
        amount: TOKENS,
        trade,
      });
    // 3_300_000_000 + 31_350_000 (95 bps) + 9_900_000.
    const untaxed = new BN("3341250000").toString();

    it("for the tax_exempt_creator in the creation slot", () => {
      expect(quote({ slot: CREATION_SLOT, user: EXEMPT }).toString()).toBe(untaxed);
    });

    it("from the next slot on", () => {
      expect(quote({ slot: CREATION_SLOT.addn(1), user: OTHER }).toString()).toBe(untaxed);
    });

    it("on a curve created before the upgrade (created_at_slot 0)", () => {
      expect(
        getBlock0TaxBps({
          global,
          bondingCurve: { ...curve, createdAtSlot: new BN(0), taxExemptCreator: PublicKey.default },
          trade: { slot: 1, user: OTHER },
        }).toNumber(),
      ).toBe(0);
    });

    it("while the rate is 0", () => {
      expect(
        getBlock0TaxBps({
          global: { ...global, block0TaxBps: new BN(0) },
          bondingCurve: curve,
          trade: inCreationSlot,
        }).toNumber(),
      ).toBe(0);
    });

    it("when the caller gives no trade context", () => {
      expect(quote().toString()).toBe(untaxed);
    });
  });

  it("accepts the slot as a number, a bigint or a BN", () => {
    for (const slot of [477_933_345, BigInt(477_933_345), CREATION_SLOT]) {
      expect(
        getBlock0TaxBps({ global, bondingCurve: curve, trade: { slot, user: OTHER } }).toNumber(),
      ).toBe(100);
    }
  });

  it("taxes a sale in the creation slot the same way", () => {
    const sell = (trade?: { slot: BN; user: PublicKey }) =>
      getSellSolAmountFromTokenAmount({
        global,
        feeConfig: null,
        mintSupply: curve.tokenTotalSupply,
        bondingCurve: curve,
        amount: new BN("10000000000000"),
        trade,
      });
    const gross = new BN("10000000000000")
      .mul(curve.virtualQuoteReserves)
      .div(curve.virtualTokenReserves.add(new BN("10000000000000")));
    const ceil = (bps: number) => gross.muln(bps).addn(9_999).divn(10_000);
    expect(sell(inCreationSlot).toString()).toBe(gross.sub(ceil(195)).sub(ceil(30)).toString());
    expect(sell({ slot: CREATION_SLOT, user: EXEMPT }).toString()).toBe(
      gross.sub(ceil(95)).sub(ceil(30)).toString(),
    );
  });

  it("sizes a target-SOL sale against the taxed proceeds", () => {
    const targetSol = new BN("300000000");
    const amount = getTokenAmountForTargetSol({
      global,
      feeConfig: null,
      mintSupply: curve.tokenTotalSupply,
      bondingCurve: curve,
      targetSol,
      trade: inCreationSlot,
    });
    const proceeds = getSellSolAmountFromTokenAmount({
      global,
      feeConfig: null,
      mintSupply: curve.tokenTotalSupply,
      bondingCurve: curve,
      amount,
      trade: inCreationSlot,
    });
    expect(proceeds.gte(targetSol)).toBe(true);
  });

  describe("a buy in the same transaction as the create", () => {
    const newCurveQuote = (user: PublicKey, creator?: PublicKey) =>
      getBuyTokenAmountFromSolAmount({
        global,
        feeConfig: null,
        mintSupply: null,
        bondingCurve: null,
        amount: new BN("1000000000"),
        trade: { slot: CREATION_SLOT, user },
        creator,
      });

    it("is exempt when the buyer is the creator argument", () => {
      expect(newCurveQuote(EXEMPT, EXEMPT).toString()).toBe(newCurveQuote(EXEMPT).toString());
    });

    it("is taxed when the buyer is not the creator argument", () => {
      expect(newCurveQuote(OTHER, EXEMPT).lt(newCurveQuote(EXEMPT, EXEMPT))).toBe(true);
    });
  });

  describe("OnlinePumpSdk", () => {
    const sdkWithSlot = (slot: number) => {
      const getSlot = jest.fn().mockResolvedValue(slot);
      const sdk = new OnlinePumpSdk({ getSlot } as unknown as Connection);
      return { sdk, getSlot };
    };

    it("reads the slot only when the tax could apply", async () => {
      const { sdk, getSlot } = sdkWithSlot(CREATION_SLOT.toNumber());
      expect(await sdk.block0TradeContext(global, curve, EXEMPT)).toBeUndefined();
      expect(
        await sdk.block0TradeContext(makeGlobal({ block0TaxBps: new BN(0) }), curve, OTHER),
      ).toBeUndefined();
      expect(
        await sdk.block0TradeContext(global, { ...curve, createdAtSlot: new BN(0) }, OTHER),
      ).toBeUndefined();
      expect(getSlot).not.toHaveBeenCalled();

      expect(await sdk.block0TradeContext(global, curve, OTHER)).toEqual({
        slot: CREATION_SLOT.toNumber(),
        user: OTHER,
      });
      expect(getSlot).toHaveBeenCalledWith("processed");
    });

    it("buyBySolAmount asks for the tokens the taxed buy delivers in the creation slot", async () => {
      const quoteFor = async (slot: number) => {
        const { sdk } = sdkWithSlot(slot);
        jest.spyOn(sdk, "fetchGlobal").mockResolvedValue(global);
        jest.spyOn(sdk, "fetchFeeConfig").mockResolvedValue(null as never);
        jest.spyOn(sdk, "fetchBuyState").mockResolvedValue({ bondingCurve: curve } as never);
        const build = jest.spyOn(PUMP_SDK, "buyInstructions").mockResolvedValue([]);
        await sdk.buyBySolAmount({ mint: OTHER, user: OTHER, solAmount: CHARGED, slippage: 1 });
        const amount: BN = build.mock.calls[0]![0].amount;
        build.mockRestore();
        return amount;
      };
      const inSlot = await quoteFor(CREATION_SLOT.toNumber());
      expect(inSlot.lte(TOKENS)).toBe(true);
      expect(inSlot.gte(TOKENS.muln(999_999).divn(1_000_000))).toBe(true);
      expect((await quoteFor(CREATION_SLOT.toNumber() + 1)).gt(TOKENS)).toBe(true);
    });
  });

  describe("decoding the upgraded accounts", () => {
    // The program's own account coder; the connection is never used.
    const coder = getPumpProgram(new Connection("http://127.0.0.1:8899")).coder.accounts;
    const account = (data: Buffer): AccountInfo<Buffer> => ({
      data,
      executable: false,
      lamports: 1,
      owner: PublicKey.default,
    });

    it("reads Global::block0_tax_bps (bytes 1096..1104) from the live 1104-byte mainnet account", () => {
      expect(GLOBAL_SIZE).toBe(1104);
      const data = Buffer.from(MAINNET_GLOBAL_B64, "base64");
      expect(data.length).toBe(1104);
      expect(data.readBigUInt64LE(1096)).toBe(100n);
      const decoded = PUMP_SDK.decodeGlobal(account(data));
      expect(decoded.block0TaxBps.toNumber()).toBe(100);
      expect(decoded.feeBasisPoints.toNumber()).toBeGreaterThan(0);
      // An account written before the field existed reads the rate as 0.
      expect(PUMP_SDK.decodeGlobal(account(data.subarray(0, 1096))).block0TaxBps.toNumber()).toBe(
        0,
      );
    });

    it("reads created_at_slot (166..174) and tax_exempt_creator (174..206) from a 206-byte curve", async () => {
      expect(BONDING_CURVE_SIZE).toBe(206);
      const data = await coder.encode("bondingCurve", curve);
      expect(data.length).toBe(206);
      expect(data.readBigUInt64LE(166)).toBe(477_933_345n);
      expect(new PublicKey(data.subarray(174, 206)).equals(EXEMPT)).toBe(true);
      const decoded = PUMP_SDK.decodeBondingCurve(account(data));
      expect(decoded.createdAtSlot.toString()).toBe(CREATION_SLOT.toString());
      expect(decoded.taxExemptCreator.equals(EXEMPT)).toBe(true);
      // A 166-byte curve from before the upgrade reads slot 0 and the zero key.
      const old = PUMP_SDK.decodeBondingCurve(account(data.subarray(0, 166)));
      expect(old.createdAtSlot.isZero()).toBe(true);
      expect(old.taxExemptCreator.equals(PublicKey.default)).toBe(true);
    });
  });
});
