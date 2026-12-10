/**
 * Smoke test: verifies that all expected public exports exist.
 * Prevents accidental removal of public API surface.
 */
import * as sdk from "../index";

describe("public API exports", () => {
  // ── IDL ────────────────────────────────────────────────────────────

  it("exports Pump IDL type and JSON", () => {
    // Pump is a type-only export (interface), only pumpIdl is a runtime value
    expect(sdk.pumpIdl).toBeDefined();
  });

  // ── Bonding curve functions ────────────────────────────────────────

  it("exports bonding curve functions", () => {
    expect(typeof sdk.getBuyTokenAmountFromSolAmount).toBe("function");
    expect(typeof sdk.getBuySolAmountFromTokenAmount).toBe("function");
    expect(typeof sdk.getSellSolAmountFromTokenAmount).toBe("function");
    expect(typeof sdk.getTokenAmountForTargetSol).toBe("function");
    expect(typeof sdk.newBondingCurve).toBe("function");
    expect(typeof sdk.bondingCurveMarketCap).toBe("function");
    expect(typeof sdk.getStaticRandomFeeRecipient).toBe("function");
    expect(typeof sdk.maxSafeSellAmount).toBe("function");
    expect(typeof sdk.validateSellAmount).toBe("function");
  });

  // ── Fee functions ──────────────────────────────────────────────────

  it("exports fee functions", () => {
    expect(typeof sdk.getFee).toBe("function");
    expect(typeof sdk.getBlock0TaxBps).toBe("function");
    expect(typeof sdk.getFeeRecipient).toBe("function");
    expect(typeof sdk.computeFeesBps).toBe("function");
    expect(typeof sdk.calculateFeeTier).toBe("function");
    expect(sdk.ONE_BILLION_SUPPLY).toBeDefined();
    expect(Array.isArray(sdk.BREAKING_FEE_RECIPIENTS)).toBe(true);
    expect(sdk.BREAKING_FEE_RECIPIENTS).toHaveLength(8);
    expect(sdk.BREAKING_FEE_RECIPIENT_WSOL_ATAS).toBeDefined();
    expect(typeof sdk.isBreakingFeeRecipient).toBe("function");
    expect(typeof sdk.pickBreakingFeeRecipient).toBe("function");
    expect(typeof sdk.buildAmmBreakingFeeRecipientAccounts).toBe("function");
    expect(typeof sdk.validateBcInstruction).toBe("function");
    expect(typeof sdk.validateAmmInstruction).toBe("function");
    expect(typeof sdk.patchBcInstruction).toBe("function");
    expect(typeof sdk.patchAmmInstruction).toBe("function");
  });

  // ── October 2026 upgrade surface ───────────────────────────────────

  it("exports the v3, PumpSwap v2, multi-hop and pump-quote helpers", () => {
    expect(typeof sdk.getBuyV3QuoteAmountFromTokenAmount).toBe("function");
    expect(typeof sdk.getBuyV3TokenAmountFromQuoteAmount).toBe("function");
    expect(typeof sdk.isBondingCurveMigrated).toBe("function");
    expect(typeof sdk.pumpQuoteAdmission).toBe("function");
    expect(typeof sdk.pumpQuoteReserves).toBe("function");
    expect(typeof sdk.createV2QuoteRemainingAccounts).toBe("function");
    expect(typeof sdk.tradeV3Accounts).toBe("function");
    expect(typeof sdk.ammTradeV2Accounts).toBe("function");
    expect(typeof sdk.multiHopRouteEnds).toBe("function");
    expect(typeof sdk.multiHopHopAccounts).toBe("function");
    expect(typeof sdk.selectCurveFeeSchedule).toBe("function");
    expect(typeof sdk.isSolLikeQuoteMint).toBe("function");
    expect(typeof sdk.isStableQuoteMint).toBe("function");
    expect(typeof sdk.isExoticQuoteMint).toBe("function");
    expect(typeof sdk.getBuybackFeeRecipientForTokenQuote).toBe("function");
    expect(typeof sdk.poolQuoteTerms).toBe("function");
    expect(typeof sdk.getPumpProgramError).toBe("function");
    expect(sdk.QUOTE_CONTROL_PDA).toBeDefined();
    expect(sdk.BONDING_CURVE_SIZE).toBe(206);
    expect(sdk.POOL_SIZE).toBe(287);
    expect(sdk.SweepFeeBucket.Creator).toBe(1);
  });

  it("exports the new PumpSdk builders and decoders", () => {
    for (const method of [
      "buyV3Instructions",
      "buyExactQuoteInV3Instructions",
      "sellV3Instructions",
      "sweepProtocolFeeInstruction",
      "sweepCreatorFeeInstruction",
      "ammSweepProtocolFeeInstruction",
      "ammSweepCreatorFeeInstruction",
      "multiHopSwapInstruction",
      "multiHopSwapInstructions",
      "ammBuyV2Instruction",
      "ammBuyExactQuoteInV2Instruction",
      "ammSellV2Instruction",
      "setMaxCurveDepthInstruction",
      "decodeQuoteControl",
      "decodePostCompleteBuyEvent",
      "decodeSweepBondingCurveFeeEvent",
      "decodeSweepPoolFeeEvent",
    ] as const) {
      expect(typeof sdk.PUMP_SDK[method]).toBe("function");
    }
    for (const method of [
      "fetchPumpQuote",
      "fetchQuoteControl",
      "fetchQuoteTokenProgram",
      "creatorFeeSweepInstructions",
    ] as const) {
      expect(typeof sdk.OnlinePumpSdk.prototype[method]).toBe("function");
    }
  });

  // ── SDK classes & singletons ───────────────────────────────────────

  it("exports PumpSdk and PUMP_SDK", () => {
    expect(sdk.PumpSdk).toBeDefined();
    expect(sdk.PUMP_SDK).toBeDefined();
    expect(sdk.PUMP_SDK).toBeInstanceOf(sdk.PumpSdk);
  });

  it("exports OnlinePumpSdk", () => {
    expect(sdk.OnlinePumpSdk).toBeDefined();
  });

  // ── Program IDs ────────────────────────────────────────────────────

  it("exports program IDs", () => {
    expect(sdk.PUMP_PROGRAM_ID).toBeDefined();
    expect(sdk.PUMP_AMM_PROGRAM_ID).toBeDefined();
    expect(sdk.PUMP_FEE_PROGRAM_ID).toBeDefined();
    expect(sdk.MAYHEM_PROGRAM_ID).toBeDefined();
  });

  // ── Program factories ──────────────────────────────────────────────

  it("exports program factory functions", () => {
    expect(typeof sdk.getPumpProgram).toBe("function");
    expect(typeof sdk.getPumpAmmProgram).toBe("function");
    expect(typeof sdk.getPumpFeeProgram).toBe("function");
  });

  // ── SDK constants ──────────────────────────────────────────────────

  it("exports SDK constants", () => {
    expect(sdk.BONDING_CURVE_NEW_SIZE).toBeDefined();
    expect(sdk.PUMP_TOKEN_MINT).toBeDefined();
    expect(sdk.MAX_SHAREHOLDERS).toBeDefined();
  });

  // ── Utility functions ──────────────────────────────────────────────

  it("exports isCreatorUsingSharingConfig and related helpers", () => {
    expect(typeof sdk.isCreatorUsingSharingConfig).toBe("function");
    expect(typeof sdk.isSharingConfigEditable).toBe("function");
    expect(typeof sdk.normalizeSocialShareholders).toBe("function");
  });

  // ── PDA helpers ────────────────────────────────────────────────────

  it("exports all PDA helpers", () => {
    expect(typeof sdk.bondingCurvePda).toBe("function");
    expect(typeof sdk.bondingCurveV2Pda).toBe("function");
    expect(typeof sdk.creatorVaultPda).toBe("function");
    expect(typeof sdk.pumpPoolAuthorityPda).toBe("function");
    expect(typeof sdk.canonicalPumpPoolPda).toBe("function");
    expect(typeof sdk.userVolumeAccumulatorPda).toBe("function");
    expect(typeof sdk.feeSharingConfigPda).toBe("function");
    expect(typeof sdk.ammCreatorVaultPda).toBe("function");
    expect(typeof sdk.feeProgramGlobalPda).toBe("function");
    expect(typeof sdk.socialFeePda).toBe("function");
    expect(typeof sdk.ammUserVolumeAccumulatorPda).toBe("function");
    expect(typeof sdk.poolV2Pda).toBe("function");
    expect(typeof sdk.getEventAuthorityPda).toBe("function");
    expect(typeof sdk.getGlobalParamsPda).toBe("function");
    expect(typeof sdk.getMayhemStatePda).toBe("function");
    expect(typeof sdk.getSolVaultPda).toBe("function");
    expect(typeof sdk.getTokenVaultPda).toBe("function");
  });

  it("exports static PDA constants", () => {
    expect(sdk.GLOBAL_PDA).toBeDefined();
    expect(sdk.AMM_GLOBAL_PDA).toBeDefined();
    expect(sdk.PUMP_FEE_CONFIG_PDA).toBeDefined();
    expect(sdk.GLOBAL_VOLUME_ACCUMULATOR_PDA).toBeDefined();
    expect(sdk.AMM_GLOBAL_VOLUME_ACCUMULATOR_PDA).toBeDefined();
    expect(sdk.PUMP_EVENT_AUTHORITY_PDA).toBeDefined();
    expect(sdk.PUMP_AMM_EVENT_AUTHORITY_PDA).toBeDefined();
    expect(sdk.PUMP_FEE_EVENT_AUTHORITY_PDA).toBeDefined();
    expect(sdk.AMM_FEE_CONFIG_PDA).toBeDefined();
    expect(sdk.AMM_GLOBAL_CONFIG_PDA).toBeDefined();
  });

  // ── Platform ───────────────────────────────────────────────────────

  it("exports Platform enum and helpers", () => {
    expect(sdk.Platform).toBeDefined();
    expect(sdk.Platform.GitHub).toBe(2);
    expect(sdk.SUPPORTED_SOCIAL_PLATFORMS).toBeDefined();
    expect(typeof sdk.platformToString).toBe("function");
    expect(typeof sdk.stringToPlatform).toBe("function");
  });

  // ── State types (runtime check for enum/const exports) ─────────────

  it("exports token incentive functions", () => {
    expect(typeof sdk.totalUnclaimedTokens).toBe("function");
    expect(typeof sdk.currentDayTokens).toBe("function");
  });

  // ── Analytics ──────────────────────────────────────────────────────

  it("exports analytics functions", () => {
    expect(typeof sdk.calculateBuyPriceImpact).toBe("function");
    expect(typeof sdk.calculateSellPriceImpact).toBe("function");
    expect(typeof sdk.getGraduationProgress).toBe("function");
    expect(typeof sdk.getTokenPrice).toBe("function");
    expect(typeof sdk.getBondingCurveSummary).toBe("function");
  });

  // ── Online SDK result types ────────────────────────────────────────

  it("exports online SDK class", () => {
    // MinimumDistributableFeeResult and DistributeCreatorFeeResult are type-only exports (interfaces)
    expect(sdk.OnlinePumpSdk).toBeDefined();
  });

  // ── Vanity mint ────────────────────────────────────────────────────

  it("exports vanity mint helpers", () => {
    expect(typeof sdk.generateVanityMint).toBe("function");
    expect(typeof sdk.estimateVanityMintAttempts).toBe("function");
    expect(sdk.BASE58_ALPHABET).toBeDefined();
    expect(sdk.MAX_VANITY_PATTERN_LENGTH).toBeGreaterThan(0);
  });

  // ── Fallback / RPC failover ────────────────────────────────────────

  it("exports fallback connection helpers", () => {
    expect(typeof sdk.createFallbackConnection).toBe("function");
    expect(typeof sdk.fetchWithFallback).toBe("function");
    expect(typeof sdk.parseEndpoints).toBe("function");
  });
});
