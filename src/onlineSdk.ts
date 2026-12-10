// Portions derived from @pump-fun/pump-sdk (MIT License, Copyright (c) Pump Fun). See NOTICE.
import type { Program } from "@coral-xyz/anchor";
import {
  buyQuoteInput,
  coinCreatorVaultAtaPda,
  coinCreatorVaultAuthorityPda,
  OnlinePumpAmmSdk,
  PUMP_AMM_SDK,
  PumpAmmAdminSdk,
  sellBaseInput,
  type DepositBaseResult,
  type DepositQuoteResult,
  type WithdrawResult,
  type WithdrawAutocompleteResult,
  type DepositQuoteAndLpTokenFromBaseResult,
  type DepositBaseAndLpTokenFromQuoteResult,
} from "@pump-fun/pump-swap-sdk";
import {
  createCloseAccountInstruction,
  getAssociatedTokenAddressSync,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  unpackAccount,
} from "@solana/spl-token";
import type {
  AccountInfo,
  Connection,
  ConnectionConfig,
  PublicKeyInitData,
  TransactionInstruction} from "@solana/web3.js";
import {
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import BN from "bn.js";

import {
  calculateBuyPriceImpact,
  calculateSellPriceImpact,
  getBondingCurveSummary,
  getGraduationProgress,
  getTokenPrice,
} from "./analytics";
import {
  getBuyTokenAmountFromSolAmount,
  getTokenAmountForTargetSol,
  getSellSolAmountFromTokenAmount,
  getBuyV3TokenAmountFromQuoteAmount,
  isBondingCurveMigrated,
  maxSafeSellAmount,
  pumpQuoteAdmission,
  validateSellAmount,
  newBondingCurve,
} from "./bondingCurve";
import type { PumpQuoteCurve } from "./bondingCurve";
import { QuotePoolNotFoundError, UnsupportedQuoteMintError } from "./errors";
import type {
  BondingCurveSummary,
  GraduationProgress,
  PriceImpactResult,
  TokenPriceInfo,
} from "./analytics";
import type { Pump } from "./idl/pump";
import type { PumpAmm } from "./idl/pump_amm";
import type { PumpFees } from "./idl/pump_fees";
import {
  AMM_GLOBAL_CONFIG_PDA,
  bondingCurvePda,
  canonicalPumpPoolPda,
  canonicalPumpPoolPdaWithQuote,
  creatorVaultPda,
  feeProgramGlobalPda,
  feeSharingConfigPda,
  GLOBAL_PDA,
  GLOBAL_VOLUME_ACCUMULATOR_PDA,
  isLegacyQuoteMint,
  normalizeQuoteMint,
  PUMP_FEE_CONFIG_PDA,
  QUOTE_CONTROL_PDA,
  socialFeePda,
  userVolumeAccumulatorPda,
} from "./pda";
import {
  type Block0TradeContext,
  computeFeesBps,
  getBlock0TaxBps,
} from "./fees";
import {
  getPumpAmmProgram,
  getPumpFeeProgram,
  getPumpProgram,
  PUMP_SDK,
  PUMP_TOKEN_MINT,
  PUMP_PROGRAM_ID,
  PUMP_AMM_PROGRAM_ID,
  PUMP_FEE_PROGRAM_ID,
} from "./sdk";
import type { PumpQuoteAccounts } from "./sdk";
import pumpIdlJson from "./idl/pump.json";
import pumpAmmIdlJson from "./idl/pump_amm.json";
import pumpFeesIdlJson from "./idl/pump_fees.json";
import type {
  AdminCtoEvent,
  DistributeFeeToHoldersEvent,
  AmmBuyEvent,
  AmmGlobalConfig,
  AmmSellEvent,
  BondingCurve,
  ClaimCashbackEvent,
  ClaimTokenIncentivesEvent,
  CloseUserVolumeAccumulatorEvent,
  CollectCreatorFeeEvent,
  CompleteEvent,
  CompletePumpAmmMigrationEvent,
  CreateEvent,
  CreateFeeSharingConfigEvent,
  CreatePoolEvent,
  DepositEvent,
  DistributeCreatorFeesEvent,
  ExtendAccountEvent,
  FeeConfig,
  FeeProgramGlobal,
  Global,
  GlobalVolumeAccumulator,
  InitUserVolumeAccumulatorEvent,
  MigrateBondingCurveCreatorEvent,
  MinimumDistributableFeeEvent,
  Pool,
  PostCompleteBuyEvent,
  QuoteControl,
  ResetFeeSharingConfigEvent,
  SetCreatorEvent,
  SharingConfig,
  SocialFeePda,
  SocialFeePdaClaimedEvent,
  SocialFeePdaCreatedEvent,
  SweepBondingCurveFeeEvent,
  SweepPoolFeeEvent,
  SyncUserVolumeAccumulatorEvent,
  TradeEvent,
  UpdateFeeSharesEvent,
  UserVolumeAccumulator,
  UserVolumeAccumulatorTotalStats,
  WithdrawEvent,
  AmmAdminUpdateTokenIncentivesEvent,
  AmmClaimCashbackEvent,
  AmmClaimTokenIncentivesEvent,
  AmmCloseUserVolumeAccumulatorEvent,
  AmmCollectCoinCreatorFeeEvent,
  AmmCreateConfigEvent,
  AmmDisableEvent,
  AmmExtendAccountEvent,
  AmmInitUserVolumeAccumulatorEvent,
  AmmMigratePoolCoinCreatorEvent,
  AmmReservedFeeRecipientsEvent,
  AmmSetBondingCurveCoinCreatorEvent,
  AmmSetMetaplexCoinCreatorEvent,
  AmmSyncUserVolumeAccumulatorEvent,
  AmmUpdateAdminEvent,
  AmmUpdateFeeConfigEvent,
  FeesInitializeFeeConfigEvent,
  FeesInitializeFeeProgramGlobalEvent,
  FeesSetAuthorityEvent,
  FeesSetClaimRateLimitEvent,
  FeesSetDisableFlagsEvent,
  FeesSetSocialClaimAuthorityEvent,
  FeesUpdateAdminEvent,
  FeesUpdateFeeConfigEvent,
  FeesUpsertFeeTiersEvent,
} from "./state";
import { currentDayTokens, totalUnclaimedTokens } from "./tokenIncentives";
import {
  createFallbackConnection,
  type FallbackConfig,
} from "./fallback";

export const OFFLINE_PUMP_PROGRAM = getPumpProgram(
  null as unknown as Connection,
);

/**
 * The pool fields the PumpSwap quote math needs beyond the reserves: the
 * signed `virtualQuoteReserves` (nonzero only on a pool a synthetic migration
 * created, and negative once its real quote outgrows the virtual offset), the
 * quote mint that selects the fee schedule, the mayhem flag, and the per-pool
 * creator fee rate. Leaving them out prices every pool as a plain SOL pool.
 */
export function poolQuoteTerms(pool: {
  virtualQuoteReserves: BN;
  quoteMint: PublicKey;
  isMayhemMode: boolean;
  creatorFeeBps: BN;
}): {
  virtualQuoteReserves: BN;
  quoteMint: PublicKey;
  isMayhemMode: boolean;
  creatorFeeBps: BN;
} {
  return {
    virtualQuoteReserves: pool.virtualQuoteReserves,
    quoteMint: pool.quoteMint,
    isMayhemMode: pool.isMayhemMode,
    creatorFeeBps: pool.creatorFeeBps,
  };
}

export class OnlinePumpSdk {
  private readonly connection: Connection;
  private readonly pumpProgram: Program<Pump>;
  private readonly offlinePumpProgram: Program<Pump>;
  private readonly pumpAmmProgram: Program<PumpAmm>;
  private readonly pumpFeeProgram: Program<PumpFees>;
  private readonly pumpAmmSdk: OnlinePumpAmmSdk;
  private readonly pumpAmmAdminSdk: PumpAmmAdminSdk;

  constructor(connection: Connection) {
    this.connection = connection;

    this.pumpProgram = getPumpProgram(connection);
    this.offlinePumpProgram = OFFLINE_PUMP_PROGRAM;
    this.pumpAmmProgram = getPumpAmmProgram(connection);
    this.pumpFeeProgram = getPumpFeeProgram(connection);

    this.pumpAmmSdk = new OnlinePumpAmmSdk(connection);
    this.pumpAmmAdminSdk = new PumpAmmAdminSdk(connection);
  }

  /**
   * Create an OnlinePumpSdk with automatic RPC failover.
   *
   * @example
   * ```ts
   * const sdk = OnlinePumpSdk.withFallback([
   *   'https://my-primary-rpc.com',
   *   'https://api.mainnet-beta.solana.com',
   * ]);
   * ```
   */
  static withFallback(
    endpoints: string[],
    connectionConfig?: ConnectionConfig,
    fallbackConfig?: FallbackConfig,
  ): OnlinePumpSdk {
    const connection = createFallbackConnection(
      endpoints,
      connectionConfig,
      fallbackConfig,
    );
    return new OnlinePumpSdk(connection);
  }

  /**
   * The pump `Global` account, decoded through `PumpSdk.decodeGlobal` so it
   * still decodes while the live account is shorter than the bundled IDL's
   * layout (the newest trailing fields read as zero).
   */
  async fetchGlobal(): Promise<Global> {
    const accountInfo = await this.connection.getAccountInfo(GLOBAL_PDA);
    if (!accountInfo) {
      throw new Error(`Global account not found: ${GLOBAL_PDA.toBase58()}`);
    }
    return PUMP_SDK.decodeGlobal(accountInfo);
  }

  /**
   * The slot and signer Pump's block 0 tax is decided by, for a curve trade
   * by `user`, or `undefined` when the tax cannot apply (the rate is 0, the
   * curve predates the tax, or `user` is its `taxExemptCreator`), so the slot
   * is only fetched when it matters. The slot is read at `processed`: a
   * transaction lands at or after it, so a curve still in its creation slot
   * is quoted with the tax (a later landing only pays less), and a curve past
   * it is never taxed.
   */
  async block0TradeContext(
    global: Global,
    bondingCurve: BondingCurve,
    user: PublicKey,
  ): Promise<Block0TradeContext | undefined> {
    if (
      getBlock0TaxBps({
        global,
        bondingCurve,
        trade: { slot: bondingCurve.createdAtSlot ?? 0, user },
      }).isZero()
    ) {
      return undefined;
    }
    return { slot: await this.connection.getSlot("processed"), user };
  }

  /**
   * The pump `FeeConfig`, decoded through `PumpSdk.decodeFeeConfig`, which
   * reads the account under each layout it has had (before and after the
   * stable and exotic fee schedules were added).
   */
  async fetchFeeConfig(): Promise<FeeConfig> {
    const accountInfo =
      await this.connection.getAccountInfo(PUMP_FEE_CONFIG_PDA);
    if (!accountInfo) {
      throw new Error(
        `Fee config account not found: ${PUMP_FEE_CONFIG_PDA.toBase58()}`,
      );
    }
    return PUMP_SDK.decodeFeeConfig(accountInfo);
  }

  /**
   * A bonding curve, decoded through `PumpSdk.decodeBondingCurve` so a curve
   * written before the quote-mint, fee-bucket and synthetic-migration fields
   * (shorter than 166 bytes) decodes with those fields at zero.
   */
  async fetchBondingCurve(mint: PublicKeyInitData): Promise<BondingCurve> {
    const address = bondingCurvePda(mint);
    const accountInfo = await this.connection.getAccountInfo(address);
    if (!accountInfo) {
      throw new Error(`Bonding curve account not found: ${address.toBase58()}`);
    }
    return PUMP_SDK.decodeBondingCurve(accountInfo);
  }

  /**
   * The pump `QuoteControl` PDA (the quote mints admitted beyond
   * `Global.whitelistedQuoteMints`), or `null` while it is uninitialized: the
   * program treats a missing account as an empty list.
   */
  async fetchQuoteControl(): Promise<QuoteControl | null> {
    return PUMP_SDK.decodeQuoteControlNullable(
      await this.connection.getAccountInfo(QUOTE_CONTROL_PDA),
    );
  }

  /**
   * The token program that owns `quoteMint`, which every quote-side ATA and
   * `quoteTokenProgram` parameter must use. SOL (WSOL or the zero key a
   * legacy curve stores) resolves to `TOKEN_PROGRAM_ID` without an RPC call.
   *
   * @throws when the mint account is missing or owned by neither SPL Token
   *   nor Token-2022.
   */
  async fetchQuoteTokenProgram(quoteMint: PublicKey): Promise<PublicKey> {
    if (isLegacyQuoteMint(quoteMint)) {
      return TOKEN_PROGRAM_ID;
    }
    const accountInfo = await this.connection.getAccountInfo(quoteMint);
    if (!accountInfo) {
      throw new Error(`Quote mint account not found: ${quoteMint.toBase58()}`);
    }
    if (
      !accountInfo.owner.equals(TOKEN_PROGRAM_ID) &&
      !accountInfo.owner.equals(TOKEN_2022_PROGRAM_ID)
    ) {
      throw new Error(
        `Quote mint ${quoteMint.toBase58()} is owned by ${accountInfo.owner.toBase58()}, not a token program`,
      );
    }
    return accountInfo.owner;
  }

  /**
   * The creator-fee sweeps that must run first, in the same transaction, in
   * front of a distribution, CTO or fee-sharing change on `mint`: pump
   * `sweep_creator_fee` when v3 trades left creator fees on the curve
   * (6095 `CreatorFeesNotSwept` otherwise), and pump-amm `sweep_creator_fee`
   * when PumpSwap v2 trades left some in the canonical pool (pump-amm 6081).
   * Empty buckets need no sweep, so a coin without such trades gets `[]`.
   */
  async creatorFeeSweepInstructions(
    mint: PublicKey,
    payer: PublicKey,
  ): Promise<TransactionInstruction[]> {
    const [curveInfo, poolInfo] = await this.connection.getMultipleAccountsInfo(
      [bondingCurvePda(mint), canonicalPumpPoolPda(mint)],
    );
    const bondingCurve = curveInfo
      ? PUMP_SDK.decodeBondingCurve(curveInfo)
      : null;
    const pool = poolInfo ? PUMP_SDK.decodePool(poolInfo) : null;
    const instructions: TransactionInstruction[] = [];

    if (bondingCurve && !bondingCurve.creatorFee.isZero()) {
      const quoteMint = normalizeQuoteMint(bondingCurve.quoteMint);
      instructions.push(
        await PUMP_SDK.sweepCreatorFeeInstruction({
          payer,
          mint,
          creator: bondingCurve.creator,
          quoteMint,
          quoteTokenProgram: await this.fetchQuoteTokenProgram(quoteMint),
        }),
      );
    }
    if (pool && !pool.creatorFees.isZero()) {
      instructions.push(
        await PUMP_SDK.ammSweepCreatorFeeInstruction({
          payer,
          mint,
          coinCreator: pool.coinCreator,
          quoteMint: pool.quoteMint,
          quoteTokenProgram: await this.fetchQuoteTokenProgram(pool.quoteMint),
        }),
      );
    }
    return instructions;
  }

  async fetchBuyState(
    mint: PublicKey,
    user: PublicKey,
    tokenProgram?: PublicKey,
  ) {
    // Auto-detect token program from mint account owner if not provided
    if (!tokenProgram) {
      const mintInfo = await this.connection.getAccountInfo(mint);
      tokenProgram = mintInfo?.owner.equals(TOKEN_2022_PROGRAM_ID)
        ? TOKEN_2022_PROGRAM_ID
        : TOKEN_PROGRAM_ID;
    }

    const curveBaseAta = getAssociatedTokenAddressSync(
      mint,
      bondingCurvePda(mint),
      true,
      tokenProgram,
    );
    const [
      bondingCurveAccountInfo,
      associatedUserAccountInfo,
      curveBaseAtaAccountInfo,
    ] = await this.connection.getMultipleAccountsInfo([
      bondingCurvePda(mint),
      getAssociatedTokenAddressSync(mint, user, true, tokenProgram),
      curveBaseAta,
    ]);

    if (!bondingCurveAccountInfo) {
      throw new Error(
        `Bonding curve account not found for mint: ${mint.toBase58()}`,
      );
    }

    const bondingCurve = PUMP_SDK.decodeBondingCurve(bondingCurveAccountInfo);
    const quoteMint = normalizeQuoteMint(bondingCurve.quoteMint);
    return {
      bondingCurveAccountInfo,
      bondingCurve,
      associatedUserAccountInfo: associatedUserAccountInfo ?? null,
      tokenProgram,
      // The curve's base ATA balance prices a v3 buy's post-completion leg
      // (`getBuyV3QuoteAmountFromTokenAmount`'s `curveBaseTokenBalance`).
      curveBaseTokenBalance: curveBaseAtaAccountInfo
        ? new BN(
            unpackAccount(
              curveBaseAta,
              curveBaseAtaAccountInfo,
              tokenProgram,
            ).amount.toString(),
          )
        : new BN(0),
      quoteMint,
      quoteTokenProgram: await this.fetchQuoteTokenProgram(quoteMint),
    };
  }

  async fetchSellState(
    mint: PublicKey,
    user: PublicKey,
    tokenProgram?: PublicKey,
  ) {
    // Auto-detect token program from mint account owner if not provided
    if (!tokenProgram) {
      const mintInfo = await this.connection.getAccountInfo(mint);
      tokenProgram = mintInfo?.owner.equals(TOKEN_2022_PROGRAM_ID)
        ? TOKEN_2022_PROGRAM_ID
        : TOKEN_PROGRAM_ID;
    }

    const [bondingCurveAccountInfo, associatedUserAccountInfo] =
      await this.connection.getMultipleAccountsInfo([
        bondingCurvePda(mint),
        getAssociatedTokenAddressSync(mint, user, true, tokenProgram),
      ]);

    if (!bondingCurveAccountInfo) {
      throw new Error(
        `Bonding curve account not found for mint: ${mint.toBase58()}`,
      );
    }

    if (!associatedUserAccountInfo) {
      throw new Error(
        `Associated token account not found for mint: ${mint.toBase58()} and user: ${user.toBase58()}`,
      );
    }

    const bondingCurve = PUMP_SDK.decodeBondingCurve(bondingCurveAccountInfo);
    const quoteMint = normalizeQuoteMint(bondingCurve.quoteMint);
    return {
      bondingCurveAccountInfo,
      bondingCurve,
      tokenProgram,
      quoteMint,
      quoteTokenProgram: await this.fetchQuoteTokenProgram(quoteMint),
    };
  }

  /**
   * Pump coin `quoteMint` as a `create_v2` quote: its curve, the
   * `QuoteControl` PDA and, once migrated, its canonical pool's reserves (the
   * inputs of `pumpQuoteReserves` / `newBondingCurve`), plus the accounts
   * `createV2Instruction`'s `pumpQuote` takes. `null` when `quoteMint` has no
   * pump bonding curve.
   *
   * @param options.global - When given, the program's depth and eligibility
   *   checks (`pumpQuoteAdmission`) run before the pool is read, so their
   *   typed errors win, as on chain.
   * @throws {QuotePoolNotFoundError} when the coin migrated but has no
   *   PumpSwap pool (6102), or an error when a pool vault is missing,
   *   uninitialized or frozen (6103 `InvalidQuotePool`).
   */
  async fetchPumpQuote(
    quoteMint: PublicKey,
    { global }: { global?: Global } = {},
  ): Promise<{ curve: PumpQuoteCurve; accounts: PumpQuoteAccounts } | null> {
    const [curveAccountInfo, quoteControlAccountInfo] =
      await this.connection.getMultipleAccountsInfo([
        bondingCurvePda(quoteMint),
        QUOTE_CONTROL_PDA,
      ]);
    if (!curveAccountInfo || !curveAccountInfo.owner.equals(PUMP_PROGRAM_ID)) {
      return null;
    }
    const bondingCurve = PUMP_SDK.decodeBondingCurve(curveAccountInfo);
    const quoteControl = PUMP_SDK.decodeQuoteControlNullable(
      quoteControlAccountInfo ?? null,
    );
    if (global) {
      pumpQuoteAdmission(global, { mint: quoteMint, bondingCurve, quoteControl });
    }
    if (!isBondingCurveMigrated(bondingCurve)) {
      return {
        curve: { mint: quoteMint, bondingCurve, quoteControl },
        accounts: {},
      };
    }

    // A SOL curve stores the zero key but migrates into a WSOL pool.
    const pool = canonicalPumpPoolPdaWithQuote(
      quoteMint,
      normalizeQuoteMint(bondingCurve.quoteMint),
    );
    const poolAccountInfo = await this.connection.getAccountInfo(pool);
    if (!poolAccountInfo || !poolAccountInfo.owner.equals(PUMP_AMM_PROGRAM_ID)) {
      throw new QuotePoolNotFoundError(quoteMint, pool);
    }
    const decodedPool = PUMP_SDK.decodePool(poolAccountInfo);
    const baseVault = decodedPool.poolBaseTokenAccount;
    const quoteVault = decodedPool.poolQuoteTokenAccount;
    const vaultInfos = await this.connection.getMultipleAccountsInfo([
      baseVault,
      quoteVault,
    ]);
    const [baseReserves, quoteReserves] = [baseVault, quoteVault].map(
      (vault, index) => {
        const info = vaultInfos[index];
        const isTokenAccount =
          info !== null &&
          info !== undefined &&
          (info.owner.equals(TOKEN_PROGRAM_ID) ||
            info.owner.equals(TOKEN_2022_PROGRAM_ID));
        const account = isTokenAccount
          ? unpackAccount(vault, info, info.owner)
          : null;
        if (!account || !account.isInitialized || account.isFrozen) {
          throw new Error(
            `Pool vault ${vault.toBase58()} is missing, uninitialized or frozen (InvalidQuotePool)`,
          );
        }
        return new BN(account.amount.toString());
      },
    ) as [BN, BN];
    return {
      curve: {
        mint: quoteMint,
        bondingCurve,
        quoteControl,
        pool: {
          baseReserves,
          quoteReserves,
          virtualQuoteReserves: decodedPool.virtualQuoteReserves,
        },
      },
      accounts: { pool: { pool, baseVault, quoteVault } },
    };
  }

  /**
   * Fetch required state and build instructions to buy tokens on the bonding curve.
   *
   * Convenience wrapper that calls `fetchGlobal()` and delegates to `PUMP_SDK.buyInstructions()`.
   * Use this when you already have the result of `fetchBuyState()`.
   *
   * @param params - Buy parameters (spread fetchBuyState result + mint, user, amount, solAmount, slippage)
   * @returns TransactionInstruction[] — compose into a transaction and send
   */
  async buyInstructions({
    bondingCurveAccountInfo,
    bondingCurve,
    associatedUserAccountInfo,
    mint,
    user,
    amount,
    solAmount,
    slippage,
    tokenProgram = TOKEN_PROGRAM_ID,
  }: {
    bondingCurveAccountInfo: AccountInfo<Buffer>;
    bondingCurve: BondingCurve;
    associatedUserAccountInfo: AccountInfo<Buffer> | null;
    mint: PublicKey;
    user: PublicKey;
    amount: BN;
    solAmount: BN;
    slippage: number;
    tokenProgram?: PublicKey;
  }): Promise<TransactionInstruction[]> {
    const global = await this.fetchGlobal();
    return PUMP_SDK.buyInstructions({
      global,
      bondingCurveAccountInfo,
      bondingCurve,
      associatedUserAccountInfo,
      mint,
      user,
      amount,
      solAmount,
      slippage,
      tokenProgram,
    });
  }

  /**
   * Fetch required state and build instructions to sell tokens on the bonding curve.
   *
   * Convenience wrapper that calls `fetchGlobal()` and delegates to `PUMP_SDK.sellInstructions()`.
   * Use this when you already have the result of `fetchSellState()`.
   *
   * @param params - Sell parameters (spread fetchSellState result + mint, user, amount, solAmount, slippage)
   * @returns TransactionInstruction[] — compose into a transaction and send
   */
  async sellInstructions({
    bondingCurveAccountInfo,
    bondingCurve,
    mint,
    user,
    amount,
    solAmount,
    slippage,
    tokenProgram = TOKEN_PROGRAM_ID,
    cashback = false,
  }: {
    bondingCurveAccountInfo: AccountInfo<Buffer>;
    bondingCurve: BondingCurve;
    mint: PublicKey;
    user: PublicKey;
    amount: BN;
    solAmount: BN;
    slippage: number;
    tokenProgram?: PublicKey;
    cashback?: boolean;
  }): Promise<TransactionInstruction[]> {
    const global = await this.fetchGlobal();
    return PUMP_SDK.sellInstructions({
      global,
      bondingCurveAccountInfo,
      bondingCurve,
      mint,
      user,
      amount,
      solAmount,
      slippage,
      tokenProgram,
      cashback,
    });
  }

  /**
   * Sell `totalAmount` tokens, splitting into multiple transactions when the
   * amount would overflow the on-chain u64 multiply (AnchorError 6024).
   *
   * Each chunk is sent via the caller-provided `sendTx`. State is refetched
   * between chunks so reserves — and therefore the max safe chunk size —
   * stay current as earlier chunks land.
   *
   * Returns the signature of every chunk in order.
   */
  async sellChunked({
    mint,
    user,
    totalAmount,
    slippage,
    tokenProgram = TOKEN_PROGRAM_ID,
    cashback = false,
    sendTx,
  }: {
    mint: PublicKey;
    user: PublicKey;
    totalAmount: BN;
    slippage: number;
    tokenProgram?: PublicKey;
    cashback?: boolean;
    sendTx: (ixs: TransactionInstruction[]) => Promise<string>;
  }): Promise<string[]> {
    const signatures: string[] = [];
    let remaining = totalAmount;

    while (remaining.gtn(0)) {
      const [sellState, global, feeConfig] = await Promise.all([
        this.fetchSellState(mint, user, tokenProgram),
        this.fetchGlobal(),
        this.fetchFeeConfig(),
      ]);

      const maxChunk = maxSafeSellAmount(sellState.bondingCurve.virtualQuoteReserves);
      const chunk = remaining.lte(maxChunk) ? remaining : maxChunk;

      const solAmount = getSellSolAmountFromTokenAmount({
        global,
        feeConfig,
        mintSupply: sellState.bondingCurve.tokenTotalSupply,
        bondingCurve: sellState.bondingCurve,
        amount: chunk,
        trade: await this.block0TradeContext(
          global,
          sellState.bondingCurve,
          user,
        ),
      });

      const ixs = await PUMP_SDK.sellInstructions({
        global,
        bondingCurveAccountInfo: sellState.bondingCurveAccountInfo,
        bondingCurve: sellState.bondingCurve,
        mint,
        user,
        amount: chunk,
        solAmount,
        slippage,
        tokenProgram,
        cashback,
      });

      signatures.push(await sendTx(ixs));
      remaining = remaining.sub(chunk);
    }

    return signatures;
  }

  async fetchGlobalVolumeAccumulator(): Promise<GlobalVolumeAccumulator> {
    return await this.pumpProgram.account.globalVolumeAccumulator.fetch(
      GLOBAL_VOLUME_ACCUMULATOR_PDA,
    );
  }

  async fetchUserVolumeAccumulator(
    user: PublicKey,
  ): Promise<UserVolumeAccumulator | null> {
    return await this.pumpProgram.account.userVolumeAccumulator.fetchNullable(
      userVolumeAccumulatorPda(user),
    );
  }

  async fetchUserVolumeAccumulatorTotalStats(
    user: PublicKey,
  ): Promise<UserVolumeAccumulatorTotalStats> {
    const userVolumeAccumulator = (await this.fetchUserVolumeAccumulator(
      user,
    )) ?? {
      totalUnclaimedTokens: new BN(0),
      totalClaimedTokens: new BN(0),
      currentSolVolume: new BN(0),
    };

    const userVolumeAccumulatorAmm =
      (await this.pumpAmmSdk.fetchUserVolumeAccumulator(user)) ?? {
        totalUnclaimedTokens: new BN(0),
        totalClaimedTokens: new BN(0),
        currentSolVolume: new BN(0),
      };

    return {
      totalUnclaimedTokens: userVolumeAccumulator.totalUnclaimedTokens.add(
        userVolumeAccumulatorAmm.totalUnclaimedTokens,
      ),
      totalClaimedTokens: userVolumeAccumulator.totalClaimedTokens.add(
        userVolumeAccumulatorAmm.totalClaimedTokens,
      ),
      currentSolVolume: userVolumeAccumulator.currentSolVolume.add(
        userVolumeAccumulatorAmm.currentSolVolume,
      ),
    };
  }

  async collectCoinCreatorFeeInstructions(
    coinCreator: PublicKey,
    feePayer?: PublicKey,
  ): Promise<TransactionInstruction[]> {
    const quoteMint = NATIVE_MINT;
    const quoteTokenProgram = TOKEN_PROGRAM_ID;

    const coinCreatorVaultAuthority = coinCreatorVaultAuthorityPda(coinCreator);
    const coinCreatorVaultAta = coinCreatorVaultAtaPda(
      coinCreatorVaultAuthority,
      quoteMint,
      quoteTokenProgram,
    );

    const coinCreatorTokenAccount = getAssociatedTokenAddressSync(
      quoteMint,
      coinCreator,
      true,
      quoteTokenProgram,
    );
    const accountInfos =
      await this.connection.getMultipleAccountsInfo([
        coinCreatorVaultAta,
        coinCreatorTokenAccount,
      ]);
    const coinCreatorVaultAtaAccountInfo = accountInfos[0] ?? null;
    const coinCreatorTokenAccountInfo = accountInfos[1] ?? null;

    return [
      await this.offlinePumpProgram.methods
        .collectCreatorFee()
        .accountsPartial({
          creator: coinCreator,
        })
        .instruction(),
      ...(await PUMP_AMM_SDK.collectCoinCreatorFee(
        {
          coinCreator,
          quoteMint,
          quoteTokenProgram,
          coinCreatorVaultAuthority,
          coinCreatorVaultAta,
          coinCreatorTokenAccount,
          coinCreatorVaultAtaAccountInfo,
          coinCreatorTokenAccountInfo,
        },
        feePayer,
      )),
    ];
  }

  async getCreatorVaultBalance(creator: PublicKey): Promise<BN> {
    const creatorVault = creatorVaultPda(creator);
    const accountInfo = await this.connection.getAccountInfo(creatorVault);

    if (accountInfo === null) {
      return new BN(0);
    }

    const rentExemptionLamports =
      await this.connection.getMinimumBalanceForRentExemption(
        accountInfo.data.length,
      );

    if (accountInfo.lamports < rentExemptionLamports) {
      return new BN(0);
    }

    return new BN(accountInfo.lamports - rentExemptionLamports);
  }

  async getCreatorVaultBalanceBothPrograms(creator: PublicKey): Promise<BN> {
    const balance = await this.getCreatorVaultBalance(creator);
    const ammBalance =
      await this.pumpAmmSdk.getCoinCreatorVaultBalance(creator);
    return balance.add(ammBalance);
  }

  async adminUpdateTokenIncentives(
    startTime: BN,
    endTime: BN,
    dayNumber: BN,
    tokenSupplyPerDay: BN,
    secondsInADay: BN = new BN(86_400),
    mint: PublicKey = PUMP_TOKEN_MINT,
    tokenProgram: PublicKey = TOKEN_2022_PROGRAM_ID,
  ): Promise<TransactionInstruction> {
    const { authority } = await this.fetchGlobal();

    return await this.offlinePumpProgram.methods
      .adminUpdateTokenIncentives(
        startTime,
        endTime,
        secondsInADay,
        dayNumber,
        tokenSupplyPerDay,
      )
      .accountsPartial({
        authority,
        mint,
        tokenProgram,
      })
      .instruction();
  }

  async adminUpdateTokenIncentivesBothPrograms(
    startTime: BN,
    endTime: BN,
    dayNumber: BN,
    tokenSupplyPerDay: BN,
    secondsInADay: BN = new BN(86_400),
    mint: PublicKey = PUMP_TOKEN_MINT,
    tokenProgram: PublicKey = TOKEN_2022_PROGRAM_ID,
  ): Promise<TransactionInstruction[]> {
    return [
      await this.adminUpdateTokenIncentives(
        startTime,
        endTime,
        dayNumber,
        tokenSupplyPerDay,
        secondsInADay,
        mint,
        tokenProgram,
      ),
      await this.pumpAmmAdminSdk.adminUpdateTokenIncentives(
        startTime,
        endTime,
        dayNumber,
        tokenSupplyPerDay,
        secondsInADay,
        mint,
        tokenProgram,
      ),
    ];
  }

  async claimTokenIncentives(
    user: PublicKey,
    payer: PublicKey,
  ): Promise<TransactionInstruction[]> {
    const { mint } = await this.fetchGlobalVolumeAccumulator();

    if (mint.equals(PublicKey.default)) {
      return [];
    }

    const [mintAccountInfo, userAccumulatorAccountInfo] =
      await this.connection.getMultipleAccountsInfo([
        mint,
        userVolumeAccumulatorPda(user),
      ]);

    if (!mintAccountInfo) {
      return [];
    }

    if (!userAccumulatorAccountInfo) {
      return [];
    }

    return [
      await this.offlinePumpProgram.methods
        .claimTokenIncentives()
        .accountsPartial({
          user,
          payer,
          mint,
          tokenProgram: mintAccountInfo.owner,
        })
        .instruction(),
    ];
  }

  async claimTokenIncentivesBothPrograms(
    user: PublicKey,
    payer: PublicKey,
  ): Promise<TransactionInstruction[]> {
    return [
      ...(await this.claimTokenIncentives(user, payer)),
      ...(await this.pumpAmmSdk.claimTokenIncentives(user, payer)),
    ];
  }

  async getTotalUnclaimedTokens(user: PublicKey): Promise<BN> {
    const [
      globalVolumeAccumulatorAccountInfo,
      userVolumeAccumulatorAccountInfo,
    ] = await this.connection.getMultipleAccountsInfo([
      GLOBAL_VOLUME_ACCUMULATOR_PDA,
      userVolumeAccumulatorPda(user),
    ]);

    if (
      !globalVolumeAccumulatorAccountInfo ||
      !userVolumeAccumulatorAccountInfo
    ) {
      return new BN(0);
    }

    const globalVolumeAccumulator = PUMP_SDK.decodeGlobalVolumeAccumulator(
      globalVolumeAccumulatorAccountInfo,
    );
    const userVolumeAccumulator = PUMP_SDK.decodeUserVolumeAccumulator(
      userVolumeAccumulatorAccountInfo,
    );

    return totalUnclaimedTokens(globalVolumeAccumulator, userVolumeAccumulator);
  }

  async getTotalUnclaimedTokensBothPrograms(user: PublicKey): Promise<BN> {
    return (await this.getTotalUnclaimedTokens(user)).add(
      await this.pumpAmmSdk.getTotalUnclaimedTokens(user),
    );
  }

  async getCurrentDayTokens(user: PublicKey): Promise<BN> {
    const [
      globalVolumeAccumulatorAccountInfo,
      userVolumeAccumulatorAccountInfo,
    ] = await this.connection.getMultipleAccountsInfo([
      GLOBAL_VOLUME_ACCUMULATOR_PDA,
      userVolumeAccumulatorPda(user),
    ]);

    if (
      !globalVolumeAccumulatorAccountInfo ||
      !userVolumeAccumulatorAccountInfo
    ) {
      return new BN(0);
    }

    const globalVolumeAccumulator = PUMP_SDK.decodeGlobalVolumeAccumulator(
      globalVolumeAccumulatorAccountInfo,
    );
    const userVolumeAccumulator = PUMP_SDK.decodeUserVolumeAccumulator(
      userVolumeAccumulatorAccountInfo,
    );

    return currentDayTokens(globalVolumeAccumulator, userVolumeAccumulator);
  }

  async getCurrentDayTokensBothPrograms(user: PublicKey): Promise<BN> {
    return (await this.getCurrentDayTokens(user)).add(
      await this.pumpAmmSdk.getCurrentDayTokens(user),
    );
  }

  async syncUserVolumeAccumulatorBothPrograms(
    user: PublicKey,
  ): Promise<TransactionInstruction[]> {
    return [
      await PUMP_SDK.syncUserVolumeAccumulator(user),
      await PUMP_AMM_SDK.syncUserVolumeAccumulator(user),
    ];
  }

  /**
   * Gets the minimum distributable fee for a token's fee sharing configuration.
   *
   * This method handles both graduated (AMM) and non-graduated (bonding curve) tokens.
   * For graduated tokens, it automatically consolidates fees from the AMM vault before
   * calculating the minimum distributable fee.
   *
   * @param mint - The mint address of the token
   * @param simulationSigner - Optional signer address for transaction simulation.
   *                           Must have a non-zero SOL balance. Defaults to a known funded address.
   * @returns The minimum distributable fee information including whether distribution is possible
   */
  async getMinimumDistributableFee(
    mint: PublicKey,
    simulationSigner: PublicKey = new PublicKey(
      "UqN2p5bAzBqYdHXcgB6WLtuVrdvmy9JSAtgqZb3CMKw",
    ),
  ): Promise<MinimumDistributableFeeResult> {
    const sharingConfigPubkey = feeSharingConfigPda(mint);
    const poolAddress = canonicalPumpPoolPda(mint);
    const coinCreatorVaultAuthority =
      coinCreatorVaultAuthorityPda(sharingConfigPubkey);
    const ammVaultAta = coinCreatorVaultAtaPda(
      coinCreatorVaultAuthority,
      NATIVE_MINT,
      TOKEN_PROGRAM_ID,
    );

    const [sharingConfigAccountInfo, poolAccountInfo, ammVaultAtaInfo] =
      await this.connection.getMultipleAccountsInfo([
        sharingConfigPubkey,
        poolAddress,
        ammVaultAta,
      ]);

    if (!sharingConfigAccountInfo) {
      throw new Error(`Sharing config not found for mint: ${mint.toBase58()}`);
    }

    const sharingConfig = PUMP_SDK.decodeSharingConfig(
      sharingConfigAccountInfo,
    );

    // Fees v3 trades and PumpSwap v2 trades left in their buckets reach the
    // vaults only through the sweeps, so the simulation runs them first.
    const instructions: TransactionInstruction[] =
      await this.creatorFeeSweepInstructions(mint, simulationSigner);

    const isGraduated = poolAccountInfo !== null;
    if (isGraduated && (ammVaultAtaInfo || instructions.length > 0)) {
      // Consolidate fees from AMM to bonding curve program for distribution
      const transferCreatorFeesToPumpIx = await this.pumpAmmProgram.methods
        .transferCreatorFeesToPump()
        .accountsPartial({
          wsolMint: NATIVE_MINT,
          tokenProgram: TOKEN_PROGRAM_ID,
          coinCreator: sharingConfigPubkey,
        })
        .instruction();
      instructions.push(transferCreatorFeesToPumpIx);
    }

    const getMinFeeIx = await PUMP_SDK.getMinimumDistributableFee({
      mint,
      sharingConfig,
      sharingConfigAddress: sharingConfigPubkey,
    });
    instructions.push(getMinFeeIx);

    const { blockhash } = await this.connection.getLatestBlockhash();

    const tx = new VersionedTransaction(
      new TransactionMessage({
        payerKey: simulationSigner,
        recentBlockhash: blockhash,
        instructions,
      }).compileToV0Message(),
    );

    const result = await this.connection.simulateTransaction(tx);

    let minimumDistributableFee: MinimumDistributableFeeEvent = {
      minimumRequired: new BN(0),
      distributableFees: new BN(0),
      canDistribute: false,
    };

    if (!result.value.err) {
      const [data, encoding] = result.value.returnData?.data ?? [];
      if (data) {
        const buffer = Buffer.from(data, encoding as BufferEncoding);
        minimumDistributableFee =
          PUMP_SDK.decodeMinimumDistributableFee(buffer);
      }
    }

    return {
      ...minimumDistributableFee,
      isGraduated,
    };
  }

  /**
   * Gets the instructions to distribute creator fees for a token's fee sharing configuration.
   *
   * This method handles both graduated (AMM) and non-graduated (bonding curve) tokens.
   * For graduated tokens, it automatically includes an instruction to consolidate fees
   * from the AMM vault before distributing.
   *
   * Creator fees that v3 curve trades or PumpSwap v2 trades left in their
   * buckets are swept first (`creatorFeeSweepInstructions`); the program
   * refuses to distribute while the curve bucket is nonzero. The sweeps need
   * a signer, so pass `payer` whenever the coin may have such trades.
   *
   * @param mint - The mint address of the token
   * @param payer - Signer that pays for the sweeps (and a missing vault ATA)
   * @returns The instructions to distribute creator fees and whether the token is graduated
   * @throws when a sweep is needed and no `payer` was given
   */
  async buildDistributeCreatorFeesInstructions(
    mint: PublicKey,
    payer?: PublicKey,
  ): Promise<DistributeCreatorFeeResult> {
    const sharingConfigPubkey = feeSharingConfigPda(mint);
    const poolAddress = canonicalPumpPoolPda(mint);
    const coinCreatorVaultAuthority =
      coinCreatorVaultAuthorityPda(sharingConfigPubkey);
    const ammVaultAta = coinCreatorVaultAtaPda(
      coinCreatorVaultAuthority,
      NATIVE_MINT,
      TOKEN_PROGRAM_ID,
    );

    const [sharingConfigAccountInfo, poolAccountInfo, ammVaultAtaInfo] =
      await this.connection.getMultipleAccountsInfo([
        sharingConfigPubkey,
        poolAddress,
        ammVaultAta,
      ]);

    if (!sharingConfigAccountInfo) {
      throw new Error(`Sharing config not found for mint: ${mint.toBase58()}`);
    }

    const sharingConfig = PUMP_SDK.decodeSharingConfig(
      sharingConfigAccountInfo,
    );

    const instructions: TransactionInstruction[] = [];
    if (payer) {
      instructions.push(...(await this.creatorFeeSweepInstructions(mint, payer)));
    } else {
      const bondingCurve = await this.fetchBondingCurve(mint).catch(() => null);
      if (bondingCurve && !bondingCurve.creatorFee.isZero()) {
        throw new Error(
          `payer is required: ${mint.toBase58()} has un-swept creator fees on its bonding curve, and the sweep that must come first needs a signer`,
        );
      }
    }

    const isGraduated = poolAccountInfo !== null;
    if (isGraduated && (ammVaultAtaInfo || instructions.length > 0)) {
      // Consolidate fees from AMM to bonding curve program for distribution
      const transferCreatorFeesToPumpIx = await this.pumpAmmProgram.methods
        .transferCreatorFeesToPump()
        .accountsPartial({
          wsolMint: NATIVE_MINT,
          tokenProgram: TOKEN_PROGRAM_ID,
          coinCreator: sharingConfigPubkey,
        })
        .instruction();
      instructions.push(transferCreatorFeesToPumpIx);
    }

    const distributeCreatorFeesIx = await PUMP_SDK.distributeCreatorFees({
      mint,
      sharingConfig,
      sharingConfigAddress: sharingConfigPubkey,
    });
    instructions.push(distributeCreatorFeesIx);

    return {
      instructions,
      isGraduated,
    };
  }

  // ── Analytics & Convenience ───────────────────────────────────────────

  /**
   * Fetch bonding curve state, global, and fee config, then return a full
   * summary including market cap, graduation progress, and token price.
   *
   * @param mint - The token mint address
   * @returns Comprehensive bonding curve summary
   */
  async fetchBondingCurveSummary(
    mint: PublicKeyInitData,
  ): Promise<BondingCurveSummary> {
    const mintPk = new PublicKey(mint);
    const [global, feeConfig, bondingCurve] = await Promise.all([
      this.fetchGlobal(),
      this.fetchFeeConfig(),
      this.fetchBondingCurve(mintPk),
    ]);

    return getBondingCurveSummary({
      global,
      feeConfig,
      mintSupply: bondingCurve.tokenTotalSupply,
      bondingCurve,
    });
  }

  /**
   * Fetch graduation progress for a token — how close it is to moving to AMM.
   *
   * @param mint - The token mint address
   * @returns Graduation progress details (0-10000 bps)
   */
  async fetchGraduationProgress(
    mint: PublicKeyInitData,
  ): Promise<GraduationProgress> {
    const [global, bondingCurve] = await Promise.all([
      this.fetchGlobal(),
      this.fetchBondingCurve(mint),
    ]);
    return getGraduationProgress(global, bondingCurve);
  }

  /**
   * Fetch current token price (cost to buy/sell 1 whole token).
   *
   * @param mint - The token mint address
   * @returns Buy and sell price per token in lamports, plus market cap
   */
  async fetchTokenPrice(
    mint: PublicKeyInitData,
  ): Promise<TokenPriceInfo> {
    const mintPk = new PublicKey(mint);
    const [global, feeConfig, bondingCurve] = await Promise.all([
      this.fetchGlobal(),
      this.fetchFeeConfig(),
      this.fetchBondingCurve(mintPk),
    ]);

    return getTokenPrice({
      global,
      feeConfig,
      mintSupply: bondingCurve.tokenTotalSupply,
      bondingCurve,
    });
  }

  /**
   * Calculate price impact for a buy trade on a specific token.
   *
   * @param mint - Token mint address
   * @param solAmount - SOL to spend in lamports
   * @returns Price impact details including before/after prices and impact in bps
   */
  async fetchBuyPriceImpact(
    mint: PublicKeyInitData,
    solAmount: BN,
  ): Promise<PriceImpactResult> {
    const mintPk = new PublicKey(mint);
    const [global, feeConfig, bondingCurve] = await Promise.all([
      this.fetchGlobal(),
      this.fetchFeeConfig(),
      this.fetchBondingCurve(mintPk),
    ]);

    return calculateBuyPriceImpact({
      global,
      feeConfig,
      mintSupply: bondingCurve.tokenTotalSupply,
      bondingCurve,
      solAmount,
    });
  }

  /**
   * Calculate price impact for a sell trade on a specific token.
   *
   * @param mint - Token mint address
   * @param tokenAmount - Token amount to sell (raw units)
   * @returns Price impact details including before/after prices and impact in bps
   */
  async fetchSellPriceImpact(
    mint: PublicKeyInitData,
    tokenAmount: BN,
  ): Promise<PriceImpactResult> {
    const mintPk = new PublicKey(mint);
    const [global, feeConfig, bondingCurve] = await Promise.all([
      this.fetchGlobal(),
      this.fetchFeeConfig(),
      this.fetchBondingCurve(mintPk),
    ]);

    return calculateSellPriceImpact({
      global,
      feeConfig,
      mintSupply: bondingCurve.tokenTotalSupply,
      bondingCurve,
      tokenAmount,
    });
  }

  /**
   * Build instructions to sell a user's entire token balance and close the ATA
   * to reclaim rent.
   *
   * @param mint - Token mint address
   * @param user - User wallet public key
   * @param slippage - Slippage tolerance in percent (default: 1%)
   * @param tokenProgram - Token program (default: TOKEN_PROGRAM_ID)
   * @returns Sell + close ATA instructions, or empty array if user has no balance
   */
  async sellAllInstructions({
    mint,
    user,
    slippage = 1,
    tokenProgram,
  }: {
    mint: PublicKey;
    user: PublicKey;
    slippage?: number;
    tokenProgram?: PublicKey;
  }): Promise<TransactionInstruction[]> {
    // Auto-detect token program from mint account owner when not provided
    if (!tokenProgram) {
      const mintInfo = await this.connection.getAccountInfo(mint);
      tokenProgram = mintInfo?.owner.equals(TOKEN_2022_PROGRAM_ID)
        ? TOKEN_2022_PROGRAM_ID
        : TOKEN_PROGRAM_ID;
    }

    const associatedUser = getAssociatedTokenAddressSync(
      mint,
      user,
      true,
      tokenProgram,
    );

    const [bondingCurveAccountInfo, accountInfo, globalState] =
      await Promise.all([
        this.connection.getAccountInfo(bondingCurvePda(mint)),
        this.connection.getAccountInfo(associatedUser),
        this.fetchGlobal(),
      ]);

    if (!bondingCurveAccountInfo) {
      throw new Error(
        `Bonding curve account not found for mint: ${mint.toBase58()}`,
      );
    }

    if (!accountInfo) {
      return []; // No token account — nothing to sell
    }

    // Parse the token balance from the account data
    // SPL Token account data layout: mint (32) + owner (32) + amount (8)
    const amount = new BN(accountInfo.data.subarray(64, 72), "le");
    if (amount.isZero()) {
      // Zero balance — just close the account to reclaim rent
      return [
        createCloseAccountInstruction(
          associatedUser,
          user,
          user,
          [],
          tokenProgram,
        ),
      ];
    }

    const bondingCurve = PUMP_SDK.decodeBondingCurve(bondingCurveAccountInfo);
    const feeConfig = await this.fetchFeeConfig();

    const solAmount = getSellSolAmountFromTokenAmount({
      global: globalState,
      feeConfig,
      mintSupply: bondingCurve.tokenTotalSupply,
      bondingCurve,
      amount,
      trade: await this.block0TradeContext(globalState, bondingCurve, user),
    });

    const sellIxs = await PUMP_SDK.sellInstructions({
      global: globalState,
      bondingCurveAccountInfo,
      bondingCurve,
      mint,
      user,
      amount,
      solAmount,
      slippage,
      tokenProgram,
    });

    // Close the ATA after selling to reclaim rent
    sellIxs.push(
      createCloseAccountInstruction(
        associatedUser,
        user,
        user,
        [],
        tokenProgram,
      ),
    );

    return sellIxs;
  }

  /**
   * Fetch all state and produce a full pre-trade sell quote.
   *
   * Returns the net SOL out, fees deducted, price impact, the max single-tx
   * safe sell amount, and whether the requested amount would overflow.
   *
   * @param mint - Token mint address
   * @param user - Seller wallet
   * @param amount - Token amount to quote (raw units)
   * @param tokenProgram - Token program (default: TOKEN_PROGRAM_ID)
   */
  async quoteBuy({
    mint,
    user,
    solAmount,
  }: {
    mint: PublicKey;
    user: PublicKey;
    solAmount: BN;
  }): Promise<BuyQuote> {
    const [buyState, global, feeConfig] = await Promise.all([
      this.fetchBuyState(mint, user),
      this.fetchGlobal(),
      this.fetchFeeConfig(),
    ]);

    const { bondingCurve } = buyState;
    const trade = await this.block0TradeContext(global, bondingCurve, user);
    const impact = calculateBuyPriceImpact({
      global,
      feeConfig,
      mintSupply: bondingCurve.tokenTotalSupply,
      bondingCurve,
      solAmount,
      trade,
    });

    // Fee = sol * totalFeeBps / (totalFeeBps + 10_000)
    // This follows from: fee = netInput * totalFeeBps/10_000, netInput + fee = solAmount
    const { protocolFeeBps, creatorFeeBps } = computeFeesBps({
      global,
      feeConfig,
      mintSupply: bondingCurve.tokenTotalSupply,
      virtualQuoteReserves: bondingCurve.virtualQuoteReserves,
      virtualTokenReserves: bondingCurve.virtualTokenReserves,
    });
    const isCreatorSet = !bondingCurve.creator.equals(PublicKey.default);
    const totalFeeBps = protocolFeeBps
      .add(getBlock0TaxBps({ global, bondingCurve, trade }))
      .add(isCreatorSet ? creatorFeeBps : new BN(0));
    const feesLamports = totalFeeBps.isZero()
      ? new BN(0)
      : solAmount.mul(totalFeeBps).div(totalFeeBps.addn(10_000));

    return {
      tokensOut: impact.outputAmount,
      feesLamports,
      priceImpactBps: impact.impactBps,
      priceAfter: impact.priceAfter,
      priceBefore: impact.priceBefore,
    };
  }

  /**
   * Buy tokens by specifying a SOL amount to spend.
   *
   * Combines `fetchBuyState`, bonding curve math, and `buyInstructions` into
   * a single call. Useful when you know the SOL budget and want the SDK to
   * compute the expected token output automatically.
   *
   * @param mint - Token mint address
   * @param user - Buyer wallet
   * @param solAmount - SOL to spend in lamports
   * @param slippage - Slippage tolerance in percent (1 = 1%), as
   *   `PumpSdk.buyInstructions` takes it
   */
  async buyBySolAmount({
    mint,
    user,
    solAmount,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    solAmount: BN;
    slippage: number;
  }): Promise<TransactionInstruction[]> {
    const [buyState, global, feeConfig] = await Promise.all([
      this.fetchBuyState(mint, user),
      this.fetchGlobal(),
      this.fetchFeeConfig(),
    ]);

    const tokensOut = getBuyTokenAmountFromSolAmount({
      global,
      feeConfig,
      mintSupply: buyState.bondingCurve.tokenTotalSupply,
      bondingCurve: buyState.bondingCurve,
      amount: solAmount,
      trade: await this.block0TradeContext(global, buyState.bondingCurve, user),
    });

    return PUMP_SDK.buyInstructions({
      global,
      bondingCurveAccountInfo: buyState.bondingCurveAccountInfo,
      bondingCurve: buyState.bondingCurve,
      associatedUserAccountInfo: buyState.associatedUserAccountInfo,
      mint,
      user,
      amount: tokensOut,
      solAmount,
      slippage,
      tokenProgram: buyState.tokenProgram,
    });
  }

  /**
   * Buy tokens, automatically routing to the bonding curve or PumpAMM pool
   * depending on whether the token has graduated.
   *
   * - Bonding curve: uses the standard buy flow with slippage-protected quote
   * - AMM: computes `minBaseAmountOut` via `buyQuoteInput` and delegates to
   *   `PUMP_AMM_SDK.buyInstructions`
   *
   * @param mint - Token mint address
   * @param user - Buyer wallet
   * @param quoteAmountIn - SOL to spend in lamports
   * @param slippage - Slippage tolerance as a decimal (0.01 = 1%)
   */
  async routedBuyInstructions({
    mint,
    user,
    quoteAmountIn,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    quoteAmountIn: BN;
    slippage: number;
  }): Promise<TransactionInstruction[]> {
    const [buyState, global, feeConfig] = await Promise.all([
      this.fetchBuyState(mint, user),
      this.fetchGlobal(),
      this.fetchFeeConfig(),
    ]);

    if (buyState.bondingCurve.complete) {
      const swapState = await this.pumpAmmSdk.swapSolanaState(
        canonicalPumpPoolPda(mint),
        user,
      );
      // slippage * 100: PUMP_AMM_SDK expects percentage (1 = 1%), not decimal
      return PUMP_AMM_SDK.buyQuoteInput(swapState, quoteAmountIn, slippage * 100);
    }

    // Still on bonding curve
    const tokensOut = getBuyTokenAmountFromSolAmount({
      global,
      feeConfig,
      mintSupply: buyState.bondingCurve.tokenTotalSupply,
      bondingCurve: buyState.bondingCurve,
      amount: quoteAmountIn,
      trade: await this.block0TradeContext(global, buyState.bondingCurve, user),
    });

    return PUMP_SDK.buyInstructions({
      global,
      bondingCurveAccountInfo: buyState.bondingCurveAccountInfo,
      bondingCurve: buyState.bondingCurve,
      associatedUserAccountInfo: buyState.associatedUserAccountInfo,
      mint,
      user,
      amount: tokensOut,
      solAmount: quoteAmountIn,
      // `buyInstructions` takes percent (1 = 1%); this method takes a decimal.
      slippage: slippage * 100,
      tokenProgram: buyState.tokenProgram,
    });
  }

  /**
   * Sell tokens, automatically routing to the bonding curve or PumpAMM pool
   * depending on whether the token has graduated.
   *
   * - Bonding curve: uses the standard sell flow with slippage-protected quote
   * - AMM: computes `minQuoteAmountOut` from constant-product math and delegates
   *   to `PUMP_AMM_SDK.sellInstructions`
   *
   * @param mint - Token mint address
   * @param user - Seller wallet
   * @param baseAmountIn - Token amount to sell (raw units)
   * @param slippage - Slippage tolerance as a decimal (0.01 = 1%)
   * @param cashback - Opt in to cashback (default: false)
   * @param tokenProgram - Token program (default: auto-detected)
   */
  async routedSellInstructions({
    mint,
    user,
    baseAmountIn,
    slippage,
    cashback = false,
    tokenProgram,
  }: {
    mint: PublicKey;
    user: PublicKey;
    baseAmountIn: BN;
    slippage: number;
    cashback?: boolean;
    tokenProgram?: PublicKey;
  }): Promise<TransactionInstruction[]> {
    const [sellState, global, feeConfig] = await Promise.all([
      this.fetchSellState(mint, user, tokenProgram),
      this.fetchGlobal(),
      this.fetchFeeConfig(),
    ]);

    if (sellState.bondingCurve.complete) {
      const swapState = await this.pumpAmmSdk.swapSolanaState(
        canonicalPumpPoolPda(mint),
        user,
      );
      return PUMP_AMM_SDK.sellBaseInput(swapState, baseAmountIn, slippage * 100);
    }

    // Still on bonding curve
    const solAmount = getSellSolAmountFromTokenAmount({
      global,
      feeConfig,
      mintSupply: sellState.bondingCurve.tokenTotalSupply,
      bondingCurve: sellState.bondingCurve,
      amount: baseAmountIn,
      trade: await this.block0TradeContext(
        global,
        sellState.bondingCurve,
        user,
      ),
    });

    return PUMP_SDK.sellInstructions({
      global,
      bondingCurveAccountInfo: sellState.bondingCurveAccountInfo,
      bondingCurve: sellState.bondingCurve,
      mint,
      user,
      amount: baseAmountIn,
      solAmount,
      // `sellInstructions` takes percent (1 = 1%); this method takes a decimal.
      slippage: slippage * 100,
      tokenProgram: sellState.tokenProgram,
      cashback,
    });
  }

  /**
   * Fetch bonding curves for multiple mints in a single RPC call.
   *
   * Returns a `Map<mintBase58, BondingCurve | null>` — `null` means the
   * account does not exist on-chain. Ordering is preserved relative to
   * the input array.
   *
   * @param mints - Array of token mint public keys
   */
  async fetchMultipleBondingCurves(
    mints: PublicKey[],
  ): Promise<Map<string, BondingCurve | null>> {
    const pdas = mints.map((m) => bondingCurvePda(m));
    const accounts = await this.connection.getMultipleAccountsInfo(pdas);
    const result = new Map<string, BondingCurve | null>();
    for (let i = 0; i < mints.length; i++) {
      const mint = mints[i];
      const info = accounts[i];
      if (!mint) continue;
      result.set(
        mint.toBase58(),
        info ? PUMP_SDK.decodeBondingCurve(info) : null,
      );
    }
    return result;
  }

  /**
   * Fetch a confirmed transaction and decode every Pump program event from its
   * logs. Events from all three programs (Pump, PumpAMM, PumpFees) are
   * included. Unrecognised log entries are silently skipped.
   *
   * @param signature - Transaction signature to parse
   * @param commitment - Commitment level (default: "confirmed")
   * @returns Array of strongly-typed events in log order
   */
  async parseTransactionEvents(
    signature: string,
    commitment: "confirmed" | "finalized" = "confirmed",
  ): Promise<PumpEvent[]> {
    const tx = await this.connection.getTransaction(signature, {
      commitment,
      maxSupportedTransactionVersion: 0,
    });
    if (!tx?.meta?.logMessages) return [];
    return parsePumpEventsFromLogs(tx.meta.logMessages);
  }

  async quoteSell({
    mint,
    user,
    amount,
    tokenProgram,
  }: {
    mint: PublicKey;
    user: PublicKey;
    amount: BN;
    tokenProgram?: PublicKey;
  }): Promise<SellQuote> {
    const [sellState, global, feeConfig] = await Promise.all([
      this.fetchSellState(mint, user, tokenProgram),
      this.fetchGlobal(),
      this.fetchFeeConfig(),
    ]);

    const { bondingCurve } = sellState;
    const impact = calculateSellPriceImpact({
      global,
      feeConfig,
      mintSupply: bondingCurve.tokenTotalSupply,
      bondingCurve,
      tokenAmount: amount,
      trade: await this.block0TradeContext(global, bondingCurve, user),
    });

    // Gross SOL before fees: amount * vSol / (vToken + amount)
    const grossSol = bondingCurve.virtualTokenReserves.add(amount).isZero()
      ? new BN(0)
      : amount
          .mul(bondingCurve.virtualQuoteReserves)
          .div(bondingCurve.virtualTokenReserves.add(amount));

    const feesLamports = BN.max(new BN(0), grossSol.sub(impact.outputAmount));
    const maxSafeAmount = maxSafeSellAmount(bondingCurve.virtualQuoteReserves);

    return {
      solOut: impact.outputAmount,
      feesLamports,
      priceImpactBps: impact.impactBps,
      priceBefore: impact.priceBefore,
      priceAfter: impact.priceAfter,
      maxSafeAmount,
      willOverflow: amount.gt(maxSafeAmount),
    };
  }

  /**
   * Build sell instructions for a percentage of the user's current balance.
   *
   * @param mint - Token mint address
   * @param user - Seller wallet
   * @param percent - Percentage to sell, 0–100 (decimals accepted, e.g. 33.5)
   * @param slippage - Slippage tolerance in percent (1 = 1%)
   * @param tokenProgram - Token program (default: TOKEN_PROGRAM_ID)
   * @param cashback - Enable cashback volume tracking (default: false)
   * @returns TransactionInstruction[] — empty if balance is zero
   */
  async sellByPercentage({
    mint,
    user,
    percent,
    slippage,
    tokenProgram = TOKEN_PROGRAM_ID,
    cashback = false,
  }: {
    mint: PublicKey;
    user: PublicKey;
    percent: number;
    slippage: number;
    tokenProgram?: PublicKey;
    cashback?: boolean;
  }): Promise<TransactionInstruction[]> {
    if (percent <= 0 || percent > 100) {
      throw new Error(`percent must be between 0 (exclusive) and 100, got ${percent}`);
    }

    const balance = await this.getTokenBalance(mint, user, tokenProgram);
    if (balance.isZero()) return [];

    // Scale to avoid floating-point truncation: work in basis points
    const bps = Math.round(percent * 100);
    const amount = balance.muln(bps).divn(10_000);
    if (amount.isZero()) return [];

    const [sellState, global, feeConfig] = await Promise.all([
      this.fetchSellState(mint, user, tokenProgram),
      this.fetchGlobal(),
      this.fetchFeeConfig(),
    ]);

    const solAmount = getSellSolAmountFromTokenAmount({
      global,
      feeConfig,
      mintSupply: sellState.bondingCurve.tokenTotalSupply,
      bondingCurve: sellState.bondingCurve,
      amount,
      trade: await this.block0TradeContext(
        global,
        sellState.bondingCurve,
        user,
      ),
    });

    return PUMP_SDK.sellInstructions({
      global,
      bondingCurveAccountInfo: sellState.bondingCurveAccountInfo,
      bondingCurve: sellState.bondingCurve,
      mint,
      user,
      amount,
      solAmount,
      slippage,
      tokenProgram,
      cashback,
    });
  }

  /**
   * Build sell instructions that yield approximately `targetSol` lamports.
   *
   * Uses binary search over the bonding curve quote to find the minimum token
   * amount that produces at least `targetSol` after fees. The result is
   * bounded by `maxSafeSellAmount`, so it is always safe for a single tx.
   * If the full safe limit is still less than `targetSol`, the limit is used
   * and you'll receive less than requested — check `quoteSell` first.
   *
   * @param mint - Token mint address
   * @param user - Seller wallet
   * @param targetSol - Desired SOL out in lamports
   * @param slippage - Slippage tolerance in percent
   * @param tokenProgram - Token program (default: TOKEN_PROGRAM_ID)
   * @param cashback - Enable cashback volume tracking (default: false)
   */
  async sellToTargetSol({
    mint,
    user,
    targetSol,
    slippage,
    tokenProgram = TOKEN_PROGRAM_ID,
    cashback = false,
  }: {
    mint: PublicKey;
    user: PublicKey;
    targetSol: BN;
    slippage: number;
    tokenProgram?: PublicKey;
    cashback?: boolean;
  }): Promise<TransactionInstruction[]> {
    const [sellState, global, feeConfig] = await Promise.all([
      this.fetchSellState(mint, user, tokenProgram),
      this.fetchGlobal(),
      this.fetchFeeConfig(),
    ]);

    const trade = await this.block0TradeContext(
      global,
      sellState.bondingCurve,
      user,
    );
    const amount = getTokenAmountForTargetSol({
      global,
      feeConfig,
      mintSupply: sellState.bondingCurve.tokenTotalSupply,
      bondingCurve: sellState.bondingCurve,
      targetSol,
      trade,
    });

    if (amount.isZero()) return [];

    validateSellAmount(amount, sellState.bondingCurve);

    const solAmount = getSellSolAmountFromTokenAmount({
      global,
      feeConfig,
      mintSupply: sellState.bondingCurve.tokenTotalSupply,
      bondingCurve: sellState.bondingCurve,
      amount,
      trade,
    });

    return PUMP_SDK.sellInstructions({
      global,
      bondingCurveAccountInfo: sellState.bondingCurveAccountInfo,
      bondingCurve: sellState.bondingCurve,
      mint,
      user,
      amount,
      solAmount,
      slippage,
      tokenProgram,
      cashback,
    });
  }

  // ─── AMM Trading Wrappers ────────────────────────────────────────────

  /**
   * Buy tokens on a graduated AMM pool.
   *
   * Accepts either the high-level `{ solAmount, slippageBps }` form used in
   * tutorials, or the low-level `{ quoteAmountIn, minBaseAmountOut }` form for
   * callers that have already computed slippage externally.
   *
   * @param mint        - Token mint (must be graduated)
   * @param user        - Buyer wallet
   * @param solAmount   - SOL to spend in lamports (alias: quoteAmountIn)
   * @param slippageBps - Slippage tolerance in basis points (e.g. 500 = 5%)
   */
  async ammBuyInstructions({
    mint,
    user,
    solAmount,
    quoteAmountIn,
    slippageBps,
    slippage,
    minBaseAmountOut,
  }: {
    mint: PublicKey;
    user: PublicKey;
    solAmount?: BN;
    quoteAmountIn?: BN;
    slippageBps?: number;
    slippage?: number;
    minBaseAmountOut?: BN;
  }): Promise<TransactionInstruction[]> {
    const quoteIn = solAmount ?? quoteAmountIn;
    if (!quoteIn) throw new Error("ammBuyInstructions: solAmount is required");
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.swapSolanaState(poolKey, user);
    if (minBaseAmountOut !== undefined) {
      return PUMP_AMM_SDK.buyInstructions(state, minBaseAmountOut, quoteIn);
    }
    const slippagePct =
      slippageBps !== undefined ? slippageBps / 100 : (slippage ?? 0.01) * 100;
    return PUMP_AMM_SDK.buyQuoteInput(state, quoteIn, slippagePct);
  }

  /**
   * Sell tokens on a graduated AMM pool.
   *
   * Accepts either the high-level `{ tokenAmount, slippageBps }` form or the
   * low-level `{ baseAmountIn, minQuoteAmountOut }` form.
   *
   * @param mint        - Token mint (must be graduated)
   * @param user        - Seller wallet
   * @param tokenAmount - Tokens to sell in raw units (alias: baseAmountIn)
   * @param slippageBps - Slippage tolerance in basis points (e.g. 500 = 5%)
   */
  async ammSellInstructions({
    mint,
    user,
    tokenAmount,
    baseAmountIn,
    slippageBps,
    slippage,
    minQuoteAmountOut,
  }: {
    mint: PublicKey;
    user: PublicKey;
    tokenAmount?: BN;
    baseAmountIn?: BN;
    slippageBps?: number;
    slippage?: number;
    minQuoteAmountOut?: BN;
  }): Promise<TransactionInstruction[]> {
    const baseIn = tokenAmount ?? baseAmountIn;
    if (!baseIn) throw new Error("ammSellInstructions: tokenAmount is required");
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.swapSolanaState(poolKey, user);
    if (minQuoteAmountOut !== undefined) {
      return PUMP_AMM_SDK.sellInstructions(state, baseIn, minQuoteAmountOut);
    }
    const slippagePct =
      slippageBps !== undefined ? slippageBps / 100 : (slippage ?? 0.01) * 100;
    return PUMP_AMM_SDK.sellBaseInput(state, baseIn, slippagePct);
  }

  // ─── AMM Liquidity Operations ─────────────────────────────────────────

  /**
   * Deposit liquidity into a graduated AMM pool.
   * Specify the exact LP token amount you want out; slippage guards max base/quote in.
   */
  async ammDepositInstructions({
    mint,
    user,
    lpTokenOut,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    lpTokenOut: BN;
    slippage: number;
  }): Promise<TransactionInstruction[]> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    return PUMP_AMM_SDK.depositInstructions(state, lpTokenOut, slippage);
  }

  /**
   * Withdraw liquidity from a graduated AMM pool.
   * Specify the LP token amount to burn; slippage guards min base/quote out.
   */
  async ammWithdrawInstructions({
    mint,
    user,
    lpTokenIn,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    lpTokenIn: BN;
    slippage: number;
  }): Promise<TransactionInstruction[]> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    return PUMP_AMM_SDK.withdrawInstructions(state, lpTokenIn, slippage);
  }

  /**
   * Quote a deposit using base token amount as input.
   * Returns the quote amount and LP tokens you'll receive, plus slippage-adjusted maxes.
   */
  async quoteAmmDepositBaseIn({
    mint,
    user,
    base,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    base: BN;
    slippage: number;
  }): Promise<DepositBaseResult> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    return PUMP_AMM_SDK.depositBaseInput(state, base, slippage);
  }

  /**
   * Quote a deposit using quote (SOL) amount as input.
   * Returns the base tokens and LP tokens you'll receive, plus slippage-adjusted maxes.
   */
  async quoteAmmDepositQuoteIn({
    mint,
    user,
    quote,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    quote: BN;
    slippage: number;
  }): Promise<DepositQuoteResult> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    return PUMP_AMM_SDK.depositQuoteInput(state, quote, slippage);
  }

  /**
   * Quote how much base and quote (SOL) you'll receive for a given LP token burn.
   * Returns min amounts after slippage is applied.
   */
  async quoteAmmWithdraw({
    mint,
    user,
    lpToken,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    lpToken: BN;
    slippage: number;
  }): Promise<WithdrawResult> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    return PUMP_AMM_SDK.withdrawInputs(state, lpToken, slippage);
  }

  /**
   * UI autocomplete: given a base token input, calculate quote and LP out.
   * Does NOT include slippage maxes — use quoteAmmDepositBaseIn for those.
   */
  async ammDepositAutocompleteFromBase({
    mint,
    user,
    base,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    base: BN;
    slippage: number;
  }): Promise<DepositQuoteAndLpTokenFromBaseResult> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    return PUMP_AMM_SDK.depositAutocompleteQuoteAndLpTokenFromBase(
      state,
      base,
      slippage,
    );
  }

  /**
   * UI autocomplete: given a quote (SOL) input, calculate base and LP out.
   * Does NOT include slippage maxes — use quoteAmmDepositQuoteIn for those.
   */
  async ammDepositAutocompleteFromQuote({
    mint,
    user,
    quote,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    quote: BN;
    slippage: number;
  }): Promise<DepositBaseAndLpTokenFromQuoteResult> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    return PUMP_AMM_SDK.depositAutocompleteBaseAndLpTokenFromQuote(
      state,
      quote,
      slippage,
    );
  }

  /**
   * UI autocomplete: given an LP token amount to burn, calculate base and quote out.
   * Returns display amounts without slippage applied.
   */
  async ammWithdrawAutocomplete({
    mint,
    user,
    lpToken,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    lpToken: BN;
    slippage: number;
  }): Promise<WithdrawAutocompleteResult> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    return PUMP_AMM_SDK.withdrawAutoCompleteBaseAndQuoteFromLpToken(
      state,
      lpToken,
      slippage,
    );
  }

  /**
   * Get the user's LP token balance for a graduated pool.
   */
  async getLpTokenBalance(mint: PublicKey, user: PublicKey): Promise<BN> {
    const pool = await this.fetchPool(mint);
    return this.getTokenBalance(pool.lpMint, user, TOKEN_PROGRAM_ID);
  }

  /**
   * Buy tokens on a graduated AMM pool by specifying the SOL amount to spend.
   * Slippage, fee deduction, and wSOL wrapping are handled by PUMP_AMM_SDK internally.
   *
   * @param mint - Token mint (must be graduated)
   * @param user - Buyer wallet
   * @param quoteAmountIn - SOL to spend in lamports
   * @param slippage - Slippage tolerance as a decimal (0.01 = 1%)
   */
  async ammBuyBySolAmount({
    mint,
    user,
    quoteAmountIn,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    quoteAmountIn: BN;
    slippage: number;
  }): Promise<TransactionInstruction[]> {
    const swapState = await this.pumpAmmSdk.swapSolanaState(
      canonicalPumpPoolPda(mint),
      user,
    );
    return PUMP_AMM_SDK.buyQuoteInput(swapState, quoteAmountIn, slippage * 100);
  }

  /**
   * Sell an exact token amount on a graduated AMM pool.
   * Min SOL output and wSOL unwrapping are handled by PUMP_AMM_SDK internally.
   *
   * @param mint - Token mint (must be graduated)
   * @param user - Seller wallet
   * @param baseAmountIn - Tokens to sell (raw units)
   * @param slippage - Slippage tolerance as a decimal (0.01 = 1%)
   */
  async ammSellByTokenAmount({
    mint,
    user,
    baseAmountIn,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    baseAmountIn: BN;
    slippage: number;
  }): Promise<TransactionInstruction[]> {
    const swapState = await this.pumpAmmSdk.swapSolanaState(
      canonicalPumpPoolPda(mint),
      user,
    );
    return PUMP_AMM_SDK.sellBaseInput(swapState, baseAmountIn, slippage * 100);
  }

  /**
   * Pre-trade buy quote for a graduated AMM pool.
   * Computes expected tokens out and protocol fees using exact on-chain math,
   * without building any instructions.
   *
   * @param mint - Token mint (must be graduated)
   * @param user - Buyer wallet (needed to resolve swap state)
   * @param quoteAmountIn - SOL to spend in lamports
   */
  async ammQuoteBuy({
    mint,
    user,
    quoteAmountIn,
  }: {
    mint: PublicKey;
    user: PublicKey;
    quoteAmountIn: BN;
  }): Promise<AmmBuyQuote> {
    const swapState = await this.pumpAmmSdk.swapSolanaState(
      canonicalPumpPoolPda(mint),
      user,
    );
    const result = buyQuoteInput({
      quote: quoteAmountIn,
      slippage: 0,
      baseReserve: swapState.poolBaseAmount,
      quoteReserve: swapState.poolQuoteAmount,
      globalConfig: swapState.globalConfig,
      baseMintAccount: swapState.baseMintAccount,
      baseMint: mint,
      coinCreator: swapState.pool.coinCreator,
      creator: swapState.pool.creator,
      feeConfig: swapState.feeConfig,
      ...poolQuoteTerms(swapState.pool),
    });
    return {
      tokensOut: result.base,
      solSpent: quoteAmountIn,
      feesLamports: BN.max(new BN(0), quoteAmountIn.sub(result.internalQuoteWithoutFees)),
      poolBaseAmount: swapState.poolBaseAmount,
      poolQuoteAmount: swapState.poolQuoteAmount,
    };
  }

  /**
   * Pre-trade sell quote for a graduated AMM pool.
   * Computes expected SOL out and protocol fees using exact on-chain math,
   * without building any instructions.
   *
   * @param mint - Token mint (must be graduated)
   * @param user - Seller wallet (needed to resolve swap state)
   * @param baseAmountIn - Tokens to sell (raw units)
   */
  async ammQuoteSell({
    mint,
    user,
    baseAmountIn,
  }: {
    mint: PublicKey;
    user: PublicKey;
    baseAmountIn: BN;
  }): Promise<AmmSellQuote> {
    const swapState = await this.pumpAmmSdk.swapSolanaState(
      canonicalPumpPoolPda(mint),
      user,
    );
    const result = sellBaseInput({
      base: baseAmountIn,
      slippage: 0,
      baseReserve: swapState.poolBaseAmount,
      quoteReserve: swapState.poolQuoteAmount,
      globalConfig: swapState.globalConfig,
      baseMintAccount: swapState.baseMintAccount,
      baseMint: mint,
      coinCreator: swapState.pool.coinCreator,
      creator: swapState.pool.creator,
      feeConfig: swapState.feeConfig,
      ...poolQuoteTerms(swapState.pool),
    });
    return {
      solOut: result.uiQuote,
      tokensSold: baseAmountIn,
      feesLamports: BN.max(new BN(0), result.internalQuoteAmountOut.sub(result.uiQuote)),
      poolBaseAmount: swapState.poolBaseAmount,
      poolQuoteAmount: swapState.poolQuoteAmount,
    };
  }

  /**
   * Fetch AMM pools for multiple mints in a single RPC call.
   *
   * Returns a `Map<mintBase58, Pool | null>` — `null` means the token has not
   * graduated or the pool account does not exist. Ordering matches input array.
   *
   * @param mints - Array of token mint public keys
   */
  async fetchMultiplePools(mints: PublicKey[]): Promise<Map<string, Pool | null>> {
    const pdas = mints.map((m) => canonicalPumpPoolPda(m));
    const accounts = await this.connection.getMultipleAccountsInfo(pdas);
    const result = new Map<string, Pool | null>();
    for (let i = 0; i < mints.length; i++) {
      const mint = mints[i];
      const info = accounts[i];
      if (!mint) continue;
      result.set(mint.toBase58(), info ? PUMP_AMM_SDK.decodePool(info) : null);
    }
    return result;
  }

  /**
   * Check if a token has graduated to the AMM by checking if its
   * canonical pool account exists on-chain.
   *
   * @param mint - Token mint address
   * @returns true if the token has a live AMM pool
   */
  async isGraduated(mint: PublicKeyInitData): Promise<boolean> {
    const poolAddress = canonicalPumpPoolPda(new PublicKey(mint));
    const accountInfo = await this.connection.getAccountInfo(poolAddress);
    return accountInfo !== null;
  }

  // ─── AMM / Fee Program Fetchers ──────────────────────────────────────

  /**
   * Fetch a graduated AMM pool account by mint address.
   */
  async fetchPool(mint: PublicKeyInitData): Promise<Pool> {
    const poolAddress = canonicalPumpPoolPda(new PublicKey(mint));
    return await this.pumpAmmProgram.account.pool.fetch(poolAddress);
  }

  /**
   * Fetch a graduated AMM pool account by pool address.
   */
  async fetchPoolByAddress(poolAddress: PublicKeyInitData): Promise<Pool> {
    return await this.pumpAmmProgram.account.pool.fetch(
      new PublicKey(poolAddress),
    );
  }

  /**
   * Fetch the AMM global config account.
   */
  async fetchAmmGlobalConfig(): Promise<AmmGlobalConfig> {
    return await this.pumpAmmProgram.account.globalConfig.fetch(
      AMM_GLOBAL_CONFIG_PDA,
    );
  }

  /**
   * Fetch the PumpFees program global account.
   */
  async fetchFeeProgramGlobal(): Promise<FeeProgramGlobal> {
    return await this.pumpFeeProgram.account.feeProgramGlobal.fetch(
      feeProgramGlobalPda(),
    );
  }

  /**
   * Fetch the fee sharing config for a token mint. Throws if not found.
   *
   * A sharing config exists when the creator has set up multi-recipient fee
   * splitting via `createFeeSharingConfig`. Check `BondingCurve.creator` or
   * `Pool.coinCreator` — if it equals `feeSharingConfigPda(mint)`, the config
   * is active and this method will return it.
   */
  async fetchSharingConfig(mint: PublicKey): Promise<SharingConfig> {
    const pda = feeSharingConfigPda(mint);
    const accountInfo = await this.connection.getAccountInfo(pda);
    if (!accountInfo) {
      throw new Error(
        `Sharing config not found for mint: ${mint.toBase58()}. ` +
          `Use fetchSharingConfigNullable() if the config may not exist.`,
      );
    }
    return PUMP_SDK.decodeSharingConfig(accountInfo);
  }

  /**
   * Fetch the fee sharing config for a token mint, returning null if it doesn't exist.
   *
   * Safe to call regardless of whether the creator has set up fee sharing.
   */
  async fetchSharingConfigNullable(
    mint: PublicKey,
  ): Promise<SharingConfig | null> {
    const accountInfo = await this.connection.getAccountInfo(
      feeSharingConfigPda(mint),
    );
    if (!accountInfo) return null;
    return PUMP_SDK.decodeSharingConfig(accountInfo);
  }

  /**
   * Fetch fee sharing configs for multiple mints in a single RPC call.
   * Returns a map from mint base58 → config (or null if the mint has no config).
   *
   * @example
   * const configs = await sdk.fetchMultipleSharingConfigs([mintA, mintB]);
   * for (const [mint, config] of configs) {
   *   if (config) console.log(mint, "has", config.shareholders.length, "shareholders");
   * }
   */
  async fetchMultipleSharingConfigs(
    mints: PublicKey[],
  ): Promise<Map<string, SharingConfig | null>> {
    const pdas = mints.map(feeSharingConfigPda);
    const accountInfos = await this.connection.getMultipleAccountsInfo(pdas);
    const result = new Map<string, ReturnType<typeof PUMP_SDK.decodeSharingConfig> | null>();
    for (const [i, mint] of mints.entries()) {
      const info = accountInfos[i];
      result.set(
        mint.toBase58(),
        info ? PUMP_SDK.decodeSharingConfig(info) : null,
      );
    }
    return result;
  }

  /**
   * Fetch a social fee PDA account by user ID and platform.
   */
  async fetchSocialFeePda(
    userId: string,
    platform: number,
  ): Promise<SocialFeePda> {
    return await this.pumpFeeProgram.account.socialFeePda.fetch(
      socialFeePda(userId, platform),
    );
  }

  /**
   * Get a user's token balance for a specific mint.
   *
   * @param mint - Token mint address
   * @param user - User wallet public key
   * @param tokenProgram - Token program (default: TOKEN_PROGRAM_ID)
   * @returns Token balance in raw units, or BN(0) if no account exists
   */
  async getTokenBalance(
    mint: PublicKey,
    user: PublicKey,
    tokenProgram: PublicKey = TOKEN_PROGRAM_ID,
  ): Promise<BN> {
    const ata = getAssociatedTokenAddressSync(mint, user, true, tokenProgram);
    const accountInfo = await this.connection.getAccountInfo(ata);
    if (!accountInfo) return new BN(0);
    // SPL Token account data layout: mint (32) + owner (32) + amount (8)
    return new BN(accountInfo.data.subarray(64, 72), "le");
  }

  // ─── AMM Liquidity (Deposit / Withdraw) ─────────────────────────────

  /**
   * Fetch the user's LP token balance for a graduated AMM pool.
   *
   * LP tokens are standard SPL tokens in the user's ATA for the pool's LP
   * mint. They represent a proportional share of the pool's base + quote
   * reserves.
   *
   * @param mint - The graduated token's mint address
   * @param user - User wallet
   */
  async fetchLpBalance(mint: PublicKey, user: PublicKey): Promise<BN> {
    const pool = await this.fetchPool(mint);
    return this.getTokenBalance(pool.lpMint, user, TOKEN_PROGRAM_ID);
  }

  /**
   * Quote a deposit into a graduated AMM pool, specifying how many base
   * tokens (the traded token) you want to contribute.
   *
   * Returns the proportional SOL (quote) required and the LP tokens you'd
   * receive. No transaction is built — use `depositByBaseAmount` to execute.
   *
   * @param mint - Token mint address
   * @param baseAmount - Base tokens to deposit (raw units)
   * @param slippage - Slippage tolerance as a decimal (0.01 = 1%)
   */
  async quoteDepositByBase(
    mint: PublicKey,
    baseAmount: BN,
    slippage: number,
  ): Promise<DepositQuoteAndLpTokenFromBaseResult> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(
      poolKey,
      PublicKey.default,
    );
    return PUMP_AMM_SDK.depositAutocompleteQuoteAndLpTokenFromBase(
      state,
      baseAmount,
      slippage * 100,
    );
  }

  /**
   * Quote a withdrawal from a graduated AMM pool.
   *
   * Returns the minimum base (tokens) and quote (SOL) you'd receive for
   * burning `lpAmount` LP tokens at the current reserves. No transaction
   * is built — use `withdrawByLpAmount` to execute.
   *
   * @param mint - Token mint address
   * @param lpAmount - LP tokens to redeem
   * @param slippage - Slippage tolerance as a decimal (0.01 = 1%)
   */
  async quoteWithdraw(
    mint: PublicKey,
    lpAmount: BN,
    slippage: number,
  ): Promise<WithdrawAutocompleteResult> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(
      poolKey,
      PublicKey.default,
    );
    return PUMP_AMM_SDK.withdrawAutoCompleteBaseAndQuoteFromLpToken(
      state,
      lpAmount,
      slippage * 100,
    );
  }

  /**
   * Build instructions to deposit liquidity into a graduated AMM pool,
   * specifying the base token (the graduated token) amount to contribute.
   *
   * The SDK computes the proportional SOL required from current reserves and
   * applies slippage tolerance to both inputs. Includes WSOL wrapping and
   * LP ATA creation if needed.
   *
   * @param mint - Token mint address
   * @param user - Depositor wallet
   * @param baseAmount - Base tokens to deposit (raw units)
   * @param slippage - Slippage tolerance as a decimal (0.01 = 1%)
   */
  async depositByBaseAmount({
    mint,
    user,
    baseAmount,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    baseAmount: BN;
    slippage: number;
  }): Promise<TransactionInstruction[]> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    const { lpToken } = PUMP_AMM_SDK.depositAutocompleteQuoteAndLpTokenFromBase(
      state,
      baseAmount,
      slippage * 100,
    );
    return PUMP_AMM_SDK.depositInstructions(state, lpToken, slippage * 100);
  }

  /**
   * Build instructions to deposit liquidity into a graduated AMM pool,
   * specifying the SOL (quote) amount to contribute.
   *
   * The SDK computes the proportional base tokens required from current
   * reserves and applies slippage tolerance to both inputs. Includes WSOL
   * wrapping and LP ATA creation if needed.
   *
   * @param mint - Token mint address
   * @param user - Depositor wallet
   * @param quoteAmount - SOL to deposit in lamports
   * @param slippage - Slippage tolerance as a decimal (0.01 = 1%)
   */
  async depositByQuoteAmount({
    mint,
    user,
    quoteAmount,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    quoteAmount: BN;
    slippage: number;
  }): Promise<TransactionInstruction[]> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    const { lpToken } = PUMP_AMM_SDK.depositAutocompleteBaseAndLpTokenFromQuote(
      state,
      quoteAmount,
      slippage * 100,
    );
    return PUMP_AMM_SDK.depositInstructions(state, lpToken, slippage * 100);
  }

  /**
   * Build instructions to withdraw liquidity from a graduated AMM pool.
   *
   * Burns lpAmount LP tokens and returns proportional base (tokens) and
   * quote (SOL) to the user's wallet, with WSOL unwrapping included.
   *
   * @param mint - Token mint address
   * @param user - Withdrawer wallet
   * @param lpAmount - LP tokens to redeem
   * @param slippage - Slippage tolerance as a decimal (0.01 = 1%)
   */
  async withdrawByLpAmount({
    mint,
    user,
    lpAmount,
    slippage,
  }: {
    mint: PublicKey;
    user: PublicKey;
    lpAmount: BN;
    slippage: number;
  }): Promise<TransactionInstruction[]> {
    const poolKey = canonicalPumpPoolPda(mint);
    const state = await this.pumpAmmSdk.liquiditySolanaState(poolKey, user);
    return PUMP_AMM_SDK.withdrawInstructions(state, lpAmount, slippage * 100);
  }

  // ─── Token Creation ──────────────────────────────────────────────────

  /**
   * Create a new V2 token (Token-2022). Returns a single instruction.
   *
   * @param mint - Mint keypair public key (must be a fresh, unused address)
   * @param name - Token name (≤32 chars)
   * @param symbol - Token symbol (≤10 chars)
   * @param uri - Off-chain metadata URI
   * @param creator - Creator wallet (receives creator fees)
   * @param user - Payer wallet (signs the tx)
   * @param mayhemMode - Enable mayhem mode mechanics (default: false)
   * @param cashback - Enable cashback rewards on this token (default: false)
   */
  async createV2Instruction({
    mint,
    name,
    symbol,
    uri,
    creator,
    user,
    mayhemMode = false,
    cashback = false,
    creatorFeeBps = new BN(0),
    holderReward = false,
    quoteMint,
  }: {
    mint: PublicKey;
    name: string;
    symbol: string;
    uri: string;
    creator: PublicKey;
    user: PublicKey;
    mayhemMode?: boolean;
    cashback?: boolean;
    creatorFeeBps?: BN;
    holderReward?: boolean;
    /**
     * The curve's quote mint: a `Global` whitelisted mint, a `QuoteControl`
     * mint or a pump coin. Omitted or SOL launches a SOL curve. The token
     * program and, for a pump coin, its quote accounts are resolved here.
     */
    quoteMint?: PublicKey;
  }): Promise<TransactionInstruction> {
    const quote = await this.resolveCreateQuote(quoteMint);
    return PUMP_SDK.createV2Instruction({
      mint,
      name,
      symbol,
      uri,
      creator,
      user,
      mayhemMode,
      cashback,
      creatorFeeBps,
      holderReward,
      ...quote.params,
    });
  }

  /**
   * What `create_v2` needs for `quoteMint` beyond the mint itself: its token
   * program and, for a pump coin listed neither on `Global` nor in
   * `QuoteControl`, its quote accounts and curve. SOL needs nothing.
   */
  private async resolveCreateQuote(quoteMint: PublicKey | undefined): Promise<{
    params: {
      quoteMint?: PublicKey;
      quoteTokenProgram?: PublicKey;
      pumpQuote?: PumpQuoteAccounts;
    };
    quoteControl: QuoteControl | null;
    pumpQuoteCurve?: PumpQuoteCurve;
  }> {
    if (!quoteMint || isLegacyQuoteMint(quoteMint)) {
      return { params: {}, quoteControl: null };
    }
    const [global, quoteControl, quoteTokenProgram] = await Promise.all([
      this.fetchGlobal(),
      this.fetchQuoteControl(),
      this.fetchQuoteTokenProgram(quoteMint),
    ]);
    const listed =
      global.whitelistedQuoteMints.some((mint) => mint.equals(quoteMint)) ||
      (quoteControl?.mints.some(({ mint }) => mint.equals(quoteMint)) ??
        false);
    if (listed) {
      return { params: { quoteMint, quoteTokenProgram }, quoteControl };
    }
    const pumpQuote = await this.fetchPumpQuote(quoteMint, { global });
    if (!pumpQuote) {
      throw new UnsupportedQuoteMintError(quoteMint);
    }
    return {
      params: { quoteMint, quoteTokenProgram, pumpQuote: pumpQuote.accounts },
      quoteControl,
      pumpQuoteCurve: pumpQuote.curve,
    };
  }

  /**
   * Create a V2 token AND buy in a single transaction.
   * Fetches global state internally so the caller doesn't need to.
   *
   * @param mint - Fresh mint public key
   * @param name - Token name
   * @param symbol - Token symbol
   * @param uri - Metadata URI
   * @param creator - Creator wallet
   * @param user - Payer + buyer wallet
   * @param solAmount - SOL to spend on the initial buy (lamports)
   * @param mayhemMode - Enable mayhem mode (default: false)
   * @param cashback - Enable cashback (default: false)
   */
  async createV2AndBuyInstructions({
    mint,
    name,
    symbol,
    uri,
    creator,
    user,
    solAmount,
    mayhemMode = false,
    cashback = false,
    creatorFeeBps = new BN(0),
    holderReward = false,
    quoteMint,
  }: {
    mint: PublicKey;
    name: string;
    symbol: string;
    uri: string;
    creator: PublicKey;
    user: PublicKey;
    solAmount: BN;
    mayhemMode?: boolean;
    cashback?: boolean;
    creatorFeeBps?: BN;
    holderReward?: boolean;
    /**
     * The curve's quote mint (see `createV2Instruction`). On a token quote
     * `solAmount` is the amount of that token the first buy spends, and the
     * buy is a `buy_v3`.
     */
    quoteMint?: PublicKey;
  }): Promise<TransactionInstruction[]> {
    const [global, feeConfig, quote] = await Promise.all([
      this.fetchGlobal(),
      this.fetchFeeConfig(),
      this.resolveCreateQuote(quoteMint),
    ]);

    // Compute expected tokens at the initial bonding curve state. The buy
    // lands in the create's own slot, so a buyer other than `creator` (the
    // curve's `tax_exempt_creator`) pays Pump's block 0 tax when it is on.
    const taxed = !global.block0TaxBps.isZero() && !user.equals(creator);
    const slot = taxed ? await this.connection.getSlot("processed") : 0;
    const initialBc: BondingCurve = {
      ...newBondingCurve(
        global,
        quote.params.quoteMint ?? PublicKey.default,
        quote.quoteControl,
        creatorFeeBps,
        holderReward,
        quote.pumpQuoteCurve,
      ),
      createdAtSlot: new BN(slot),
      taxExemptCreator: creator,
    };
    const trade = taxed ? { slot, user } : undefined;
    const tokensOut = quote.params.quoteMint
      ? getBuyV3TokenAmountFromQuoteAmount({
          global,
          feeConfig,
          mintSupply: global.tokenTotalSupply,
          bondingCurve: initialBc,
          amount: solAmount,
          curveBaseTokenBalance: global.tokenTotalSupply,
          trade,
        })
      : getBuyTokenAmountFromSolAmount({
          global,
          feeConfig,
          mintSupply: global.tokenTotalSupply,
          bondingCurve: initialBc,
          amount: solAmount,
          trade,
        });

    return PUMP_SDK.createV2AndBuyInstructions({
      global,
      mint,
      name,
      symbol,
      uri,
      creator,
      user,
      amount: tokensOut,
      solAmount,
      mayhemMode,
      cashback,
      creatorFeeBps,
      holderReward,
      ...quote.params,
    });
  }

  // ─── Bonding-Curve Migration ─────────────────────────────────────────

  /**
   * Build instructions to migrate a fully-funded bonding curve to a PumpAMM pool.
   * Fetches the global authority and detects the token program automatically.
   *
   * @param mint - Token mint address
   * @param user - Wallet paying for the migration
   */
  async migrateInstructions({
    mint,
    user,
  }: {
    mint: PublicKey;
    user: PublicKey;
  }): Promise<TransactionInstruction[]> {
    const [global, mintInfo] = await Promise.all([
      this.fetchGlobal(),
      this.connection.getAccountInfo(mint),
    ]);
    const tokenProgram = mintInfo?.owner.equals(TOKEN_2022_PROGRAM_ID)
      ? TOKEN_2022_PROGRAM_ID
      : TOKEN_PROGRAM_ID;
    const ix = await PUMP_SDK.migrateInstruction({
      withdrawAuthority: global.withdrawAuthority,
      mint,
      user,
      tokenProgram,
    });
    return [ix];
  }

  // ─── Cashback ────────────────────────────────────────────────────────

  /**
   * Build instructions to claim accumulated cashback for the bonding curve program.
   *
   * @param user - Wallet claiming the cashback
   */
  async claimCashbackInstructions(user: PublicKey): Promise<TransactionInstruction[]> {
    return [await PUMP_SDK.claimCashbackInstruction({ user })];
  }

  /**
   * Build instructions to claim cashback from BOTH bonding curve and AMM programs.
   *
   * @param user - Wallet claiming the cashback
   */
  async claimCashbackBothPrograms(user: PublicKey): Promise<TransactionInstruction[]> {
    const [bcIx, ammIx] = await Promise.all([
      PUMP_SDK.claimCashbackInstruction({ user }),
      PUMP_SDK.ammClaimCashbackInstruction({ user }),
    ]);
    return [bcIx, ammIx];
  }

  // ─── Fee Sharing ─────────────────────────────────────────────────────

  /**
   * Build instructions to create a fee-sharing config for a token.
   * Auto-detects whether the token has graduated and includes the AMM pool
   * if it has.
   *
   * @param mint - Token mint
   * @param creator - Current creator (signer + payer)
   */
  async createFeeSharingConfigInstructions({
    mint,
    creator,
  }: {
    mint: PublicKey;
    creator: PublicKey;
  }): Promise<TransactionInstruction[]> {
    const poolAddress = canonicalPumpPoolPda(mint);
    const poolInfo = await this.connection.getAccountInfo(poolAddress);
    const ix = await PUMP_SDK.createFeeSharingConfig({
      creator,
      mint,
      pool: poolInfo ? poolAddress : null,
    });
    return [ix];
  }

  /**
   * Build instructions to update fee shares for a token's sharing config.
   *
   * Fetches current shareholders from the on-chain config so the caller only
   * needs to supply the new shareholder list.
   *
   * @param mint - Token mint
   * @param authority - Sharing config authority (signer)
   * @param newShareholders - New shareholder list (must sum to 10,000 bps)
   */
  async updateFeeSharesInstructions({
    mint,
    authority,
    newShareholders,
  }: {
    mint: PublicKey;
    authority: PublicKey;
    newShareholders: Array<{ address: PublicKey; shareBps: number }>;
  }): Promise<TransactionInstruction[]> {
    const config = await this.fetchSharingConfig(mint);
    const curShareholders = config.shareholders.map((s) => s.address);
    const ix = await PUMP_SDK.updateFeeShares({
      authority,
      mint,
      currentShareholders: curShareholders,
      newShareholders,
    });
    return [ix];
  }

  // ─── Social Fees ─────────────────────────────────────────────────────

  /**
   * Build instructions to create a social fee PDA (GitHub user-id linked).
   *
   * @param payer - Wallet paying for the PDA rent
   * @param userId - GitHub user ID (numeric, from `api.github.com/users/<name>`)
   * @param platform - Platform enum (only `Platform.GitHub` is currently supported)
   */
  async createSocialFeePdaInstructions({
    payer,
    userId,
    platform,
  }: {
    payer: PublicKey;
    userId: string;
    platform: number;
  }): Promise<TransactionInstruction[]> {
    const ix = await PUMP_SDK.createSocialFeePdaInstruction({
      payer,
      userId,
      platform,
    });
    return [ix];
  }

  /**
   * Build instructions to claim accumulated fees from a social fee PDA.
   * Fetches the on-chain claim authority automatically.
   *
   * @param recipient - Wallet receiving the claimed fees
   * @param userId - GitHub user ID
   * @param platform - Platform enum
   */
  async claimSocialFeePdaInstructions({
    recipient,
    userId,
    platform,
  }: {
    recipient: PublicKey;
    userId: string;
    platform: number;
  }): Promise<TransactionInstruction[]> {
    const feeProgramGlobal = await this.fetchFeeProgramGlobal();
    const ix = await PUMP_SDK.claimSocialFeePdaInstruction({
      recipient,
      socialClaimAuthority: feeProgramGlobal.socialClaimAuthority,
      userId,
      platform,
    });
    return [ix];
  }

  // ─── Creator Management ──────────────────────────────────────────────

  /**
   * Migrate a bonding curve's creator field to match its fee-sharing config.
   * Use this after creating a fee sharing config to align the on-chain creator.
   *
   * @param mint - Token mint
   */
  async migrateBondingCurveCreatorInstructions(
    mint: PublicKey,
  ): Promise<TransactionInstruction[]> {
    return [await PUMP_SDK.migrateBondingCurveCreatorInstruction({ mint })];
  }

  /**
   * Update the Metaplex metadata creator for a graduated token to match
   * the bonding curve's current creator field.
   *
   * @param mint - Token mint
   */
  async setMetaplexCreatorInstructions(
    mint: PublicKey,
  ): Promise<TransactionInstruction[]> {
    return [await PUMP_SDK.setMetaplexCreatorInstruction({ mint })];
  }
}

export type {
  DepositBaseResult,
  DepositQuoteResult,
  WithdrawResult,
  WithdrawAutocompleteResult,
  DepositQuoteAndLpTokenFromBaseResult,
  DepositBaseAndLpTokenFromQuoteResult,
} from "@pump-fun/pump-swap-sdk";

export interface MinimumDistributableFeeResult extends MinimumDistributableFeeEvent {
  isGraduated: boolean;
}

export interface DistributeCreatorFeeResult {
  instructions: TransactionInstruction[];
  isGraduated: boolean;
}

export interface AmmBuyQuote {
  /** Expected tokens received after all AMM fees, in raw token units. */
  tokensOut: BN;
  /** SOL spent (lamports). */
  solSpent: BN;
  /** Protocol + LP + creator fees deducted (lamports). */
  feesLamports: BN;
  /** Pool base token reserve at quote time. */
  poolBaseAmount: BN;
  /** Pool quote (SOL) reserve at quote time. */
  poolQuoteAmount: BN;
}

export interface AmmSellQuote {
  /** Net SOL received after all AMM fees, in lamports. */
  solOut: BN;
  /** Tokens sold (raw units). */
  tokensSold: BN;
  /** Protocol + LP + creator fees deducted (lamports). */
  feesLamports: BN;
  /** Pool base token reserve at quote time. */
  poolBaseAmount: BN;
  /** Pool quote (SOL) reserve at quote time. */
  poolQuoteAmount: BN;
}

export interface SellQuote {
  /** Net SOL received after all fees, in lamports. */
  solOut: BN;
  /** Total fees deducted (protocol + creator), in lamports. */
  feesLamports: BN;
  /** Price impact of the sell in basis points (100 bps = 1%). */
  priceImpactBps: number;
  /** Spot price per token before the sell executes, in lamports. */
  priceBefore: BN;
  /** Spot price per token after the sell executes, in lamports. */
  priceAfter: BN;
  /** Maximum tokens safely sellable in a single instruction without overflow. */
  maxSafeAmount: BN;
  /** True if the requested amount exceeds maxSafeAmount and requires sellChunked. */
  willOverflow: boolean;
}

export interface BuyQuote {
  /** Expected tokens received after all fees, in raw token units. */
  tokensOut: BN;
  /** Total fees deducted (protocol + creator), in lamports. */
  feesLamports: BN;
  /** Price impact of the buy in basis points (100 bps = 1%). */
  priceImpactBps: number;
  /** Spot price per token before the buy executes, in lamports. */
  priceBefore: BN;
  /** Spot price per token after the buy executes, in lamports. */
  priceAfter: BN;
}

export type PumpEvent =
  // ── Pump bonding curve ──────────────────────────────────────────────
  | { type: "trade"; data: TradeEvent }
  | { type: "create"; data: CreateEvent }
  | { type: "complete"; data: CompleteEvent }
  | { type: "completePumpAmmMigration"; data: CompletePumpAmmMigrationEvent }
  | { type: "setCreator"; data: SetCreatorEvent }
  | { type: "collectCreatorFee"; data: CollectCreatorFeeEvent }
  | { type: "claimCashback"; data: ClaimCashbackEvent }
  | { type: "claimTokenIncentives"; data: ClaimTokenIncentivesEvent }
  | { type: "extendAccount"; data: ExtendAccountEvent }
  | { type: "initUserVolumeAccumulator"; data: InitUserVolumeAccumulatorEvent }
  | { type: "syncUserVolumeAccumulator"; data: SyncUserVolumeAccumulatorEvent }
  | { type: "closeUserVolumeAccumulator"; data: CloseUserVolumeAccumulatorEvent }
  | { type: "adminCto"; data: AdminCtoEvent }
  | { type: "distributeFeeToHolders"; data: DistributeFeeToHoldersEvent }
  | { type: "migrateBondingCurveCreator"; data: MigrateBondingCurveCreatorEvent }
  | { type: "distributeCreatorFees"; data: DistributeCreatorFeesEvent }
  | { type: "postCompleteBuy"; data: PostCompleteBuyEvent }
  | { type: "sweepBondingCurveFee"; data: SweepBondingCurveFeeEvent }
  // ── PumpAMM ─────────────────────────────────────────────────────────
  | { type: "ammBuy"; data: AmmBuyEvent }
  | { type: "ammSell"; data: AmmSellEvent }
  | { type: "deposit"; data: DepositEvent }
  | { type: "withdraw"; data: WithdrawEvent }
  | { type: "createPool"; data: CreatePoolEvent }
  | { type: "sweepPoolFee"; data: SweepPoolFeeEvent }
  // ── PumpFees ─────────────────────────────────────────────────────────
  | { type: "createFeeSharingConfig"; data: CreateFeeSharingConfigEvent }
  | { type: "updateFeeShares"; data: UpdateFeeSharesEvent }
  | { type: "resetFeeSharingConfig"; data: ResetFeeSharingConfigEvent }
  | { type: "socialFeePdaCreated"; data: SocialFeePdaCreatedEvent }
  | { type: "socialFeePdaClaimed"; data: SocialFeePdaClaimedEvent }
  // ── PumpAMM extra ────────────────────────────────────────────────────
  | { type: "ammAdminUpdateTokenIncentives"; data: AmmAdminUpdateTokenIncentivesEvent }
  | { type: "ammClaimCashback"; data: AmmClaimCashbackEvent }
  | { type: "ammClaimTokenIncentives"; data: AmmClaimTokenIncentivesEvent }
  | { type: "ammCloseUserVolumeAccumulator"; data: AmmCloseUserVolumeAccumulatorEvent }
  | { type: "ammCollectCoinCreatorFee"; data: AmmCollectCoinCreatorFeeEvent }
  | { type: "ammCreateConfig"; data: AmmCreateConfigEvent }
  | { type: "ammDisable"; data: AmmDisableEvent }
  | { type: "ammExtendAccount"; data: AmmExtendAccountEvent }
  | { type: "ammInitUserVolumeAccumulator"; data: AmmInitUserVolumeAccumulatorEvent }
  | { type: "ammMigratePoolCoinCreator"; data: AmmMigratePoolCoinCreatorEvent }
  | { type: "ammReservedFeeRecipients"; data: AmmReservedFeeRecipientsEvent }
  | { type: "ammSetBondingCurveCoinCreator"; data: AmmSetBondingCurveCoinCreatorEvent }
  | { type: "ammSetMetaplexCoinCreator"; data: AmmSetMetaplexCoinCreatorEvent }
  | { type: "ammSyncUserVolumeAccumulator"; data: AmmSyncUserVolumeAccumulatorEvent }
  | { type: "ammUpdateAdmin"; data: AmmUpdateAdminEvent }
  | { type: "ammUpdateFeeConfig"; data: AmmUpdateFeeConfigEvent }
  // ── PumpFees extra ────────────────────────────────────────────────────
  | { type: "feesInitializeFeeConfig"; data: FeesInitializeFeeConfigEvent }
  | { type: "feesInitializeFeeProgramGlobal"; data: FeesInitializeFeeProgramGlobalEvent }
  | { type: "feesSetAuthority"; data: FeesSetAuthorityEvent }
  | { type: "feesSetClaimRateLimit"; data: FeesSetClaimRateLimitEvent }
  | { type: "feesSetDisableFlags"; data: FeesSetDisableFlagsEvent }
  | { type: "feesSetSocialClaimAuthority"; data: FeesSetSocialClaimAuthorityEvent }
  | { type: "feesUpdateAdmin"; data: FeesUpdateAdminEvent }
  | { type: "feesUpdateFeeConfig"; data: FeesUpdateFeeConfigEvent }
  | { type: "feesUpsertFeeTiers"; data: FeesUpsertFeeTiersEvent };

/**
 * Decode Pump protocol events out of raw program log lines, e.g. from a
 * `connection.onLogs(...)` WebSocket subscription or `tx.meta.logMessages`.
 *
 * Events are routed by their 8-byte anchor discriminator (taken from the
 * IDLs), and the `Program ... invoke`/`success` lines are tracked so a
 * `Program data:` entry is decoded with the table of the program that
 * actually emitted it. That distinction matters: the Pump, PumpAMM, and
 * PumpFees programs share several event NAMES (and therefore
 * discriminators) with different layouts, e.g. `ClaimCashbackEvent`.
 * Lines that are not events, or that belong to other programs, are
 * skipped.
 */
export function parsePumpEventsFromLogs(
  logs: readonly string[],
): PumpEvent[] {
  const events: PumpEvent[] = [];
  const stack: string[] = [];
  for (const log of logs) {
    const invoke = log.match(/^Program ([1-9A-HJ-NP-Za-km-z]{32,44}) invoke \[\d+\]$/);
    if (invoke && invoke[1]) {
      stack.push(invoke[1]);
      continue;
    }
    if (/^Program [1-9A-HJ-NP-Za-km-z]{32,44} (success|failed)/.test(log)) {
      stack.pop();
      continue;
    }
    if (!log.startsWith("Program data: ")) continue;
    const data = Buffer.from(log.slice("Program data: ".length), "base64");
    if (data.length < 8) continue;
    const decoded = decodePumpEventData(data, stack[stack.length - 1]);
    if (decoded) events.push(decoded);
  }
  return events;
}

type EventWrap = (bare: Buffer) => PumpEvent;

interface IdlEventList {
  events?: Array<{ name: string; discriminator: number[] }>;
}

function buildEventTable(
  idl: IdlEventList,
  wrappers: Record<string, EventWrap>,
): Map<string, EventWrap> {
  const table = new Map<string, EventWrap>();
  for (const event of idl.events ?? []) {
    const wrap = wrappers[event.name];
    if (wrap) table.set(Buffer.from(event.discriminator).toString("hex"), wrap);
  }
  return table;
}

const PUMP_EVENT_WRAPPERS: Record<string, EventWrap> = {
  TradeEvent: (d) => ({ type: "trade", data: PUMP_SDK.decodeTradeEvent(d) }),
  CreateEvent: (d) => ({ type: "create", data: PUMP_SDK.decodeCreateEvent(d) }),
  CompleteEvent: (d) => ({ type: "complete", data: PUMP_SDK.decodeCompleteEvent(d) }),
  CompletePumpAmmMigrationEvent: (d) => ({ type: "completePumpAmmMigration", data: PUMP_SDK.decodeCompletePumpAmmMigrationEvent(d) }),
  SetCreatorEvent: (d) => ({ type: "setCreator", data: PUMP_SDK.decodeSetCreatorEvent(d) }),
  CollectCreatorFeeEvent: (d) => ({ type: "collectCreatorFee", data: PUMP_SDK.decodeCollectCreatorFeeEvent(d) }),
  ClaimCashbackEvent: (d) => ({ type: "claimCashback", data: PUMP_SDK.decodeClaimCashbackEvent(d) }),
  ClaimTokenIncentivesEvent: (d) => ({ type: "claimTokenIncentives", data: PUMP_SDK.decodeClaimTokenIncentivesEvent(d) }),
  ExtendAccountEvent: (d) => ({ type: "extendAccount", data: PUMP_SDK.decodeExtendAccountEvent(d) }),
  InitUserVolumeAccumulatorEvent: (d) => ({ type: "initUserVolumeAccumulator", data: PUMP_SDK.decodeInitUserVolumeAccumulatorEvent(d) }),
  SyncUserVolumeAccumulatorEvent: (d) => ({ type: "syncUserVolumeAccumulator", data: PUMP_SDK.decodeSyncUserVolumeAccumulatorEvent(d) }),
  CloseUserVolumeAccumulatorEvent: (d) => ({ type: "closeUserVolumeAccumulator", data: PUMP_SDK.decodeCloseUserVolumeAccumulatorEvent(d) }),
  AdminCtoEvent: (d) => ({ type: "adminCto", data: PUMP_SDK.decodeAdminCtoEvent(d) }),
  DistributeFeeToHoldersEvent: (d) => ({ type: "distributeFeeToHolders", data: PUMP_SDK.decodeDistributeFeeToHoldersEvent(d) }),
  MigrateBondingCurveCreatorEvent: (d) => ({ type: "migrateBondingCurveCreator", data: PUMP_SDK.decodeMigrateBondingCurveCreatorEvent(d) }),
  DistributeCreatorFeesEvent: (d) => ({ type: "distributeCreatorFees", data: PUMP_SDK.decodeDistributeCreatorFeesEvent(d) }),
  PostCompleteBuyEvent: (d) => ({ type: "postCompleteBuy", data: PUMP_SDK.decodePostCompleteBuyEvent(d) }),
  SweepBondingCurveFeeEvent: (d) => ({ type: "sweepBondingCurveFee", data: PUMP_SDK.decodeSweepBondingCurveFeeEvent(d) }),
};

const AMM_EVENT_WRAPPERS: Record<string, EventWrap> = {
  BuyEvent: (d) => ({ type: "ammBuy", data: PUMP_SDK.decodeAmmBuyEvent(d) }),
  SellEvent: (d) => ({ type: "ammSell", data: PUMP_SDK.decodeAmmSellEvent(d) }),
  DepositEvent: (d) => ({ type: "deposit", data: PUMP_SDK.decodeDepositEvent(d) }),
  WithdrawEvent: (d) => ({ type: "withdraw", data: PUMP_SDK.decodeWithdrawEvent(d) }),
  CreatePoolEvent: (d) => ({ type: "createPool", data: PUMP_SDK.decodeCreatePoolEvent(d) }),
  SweepPoolFeeEvent: (d) => ({ type: "sweepPoolFee", data: PUMP_SDK.decodeSweepPoolFeeEvent(d) }),
  AdminUpdateTokenIncentivesEvent: (d) => ({ type: "ammAdminUpdateTokenIncentives", data: PUMP_SDK.decodeAmmAdminUpdateTokenIncentivesEvent(d) }),
  ClaimCashbackEvent: (d) => ({ type: "ammClaimCashback", data: PUMP_SDK.decodeAmmClaimCashbackEvent(d) }),
  ClaimTokenIncentivesEvent: (d) => ({ type: "ammClaimTokenIncentives", data: PUMP_SDK.decodeAmmClaimTokenIncentivesEvent(d) }),
  CloseUserVolumeAccumulatorEvent: (d) => ({ type: "ammCloseUserVolumeAccumulator", data: PUMP_SDK.decodeAmmCloseUserVolumeAccumulatorEvent(d) }),
  CollectCoinCreatorFeeEvent: (d) => ({ type: "ammCollectCoinCreatorFee", data: PUMP_SDK.decodeAmmCollectCoinCreatorFeeEvent(d) }),
  CreateConfigEvent: (d) => ({ type: "ammCreateConfig", data: PUMP_SDK.decodeAmmCreateConfigEvent(d) }),
  DisableEvent: (d) => ({ type: "ammDisable", data: PUMP_SDK.decodeAmmDisableEvent(d) }),
  ExtendAccountEvent: (d) => ({ type: "ammExtendAccount", data: PUMP_SDK.decodeAmmExtendAccountEvent(d) }),
  InitUserVolumeAccumulatorEvent: (d) => ({ type: "ammInitUserVolumeAccumulator", data: PUMP_SDK.decodeAmmInitUserVolumeAccumulatorEvent(d) }),
  MigratePoolCoinCreatorEvent: (d) => ({ type: "ammMigratePoolCoinCreator", data: PUMP_SDK.decodeAmmMigratePoolCoinCreatorEvent(d) }),
  ReservedFeeRecipientsEvent: (d) => ({ type: "ammReservedFeeRecipients", data: PUMP_SDK.decodeAmmReservedFeeRecipientsEvent(d) }),
  SetBondingCurveCoinCreatorEvent: (d) => ({ type: "ammSetBondingCurveCoinCreator", data: PUMP_SDK.decodeAmmSetBondingCurveCoinCreatorEvent(d) }),
  SetMetaplexCoinCreatorEvent: (d) => ({ type: "ammSetMetaplexCoinCreator", data: PUMP_SDK.decodeAmmSetMetaplexCoinCreatorEvent(d) }),
  SyncUserVolumeAccumulatorEvent: (d) => ({ type: "ammSyncUserVolumeAccumulator", data: PUMP_SDK.decodeAmmSyncUserVolumeAccumulatorEvent(d) }),
  UpdateAdminEvent: (d) => ({ type: "ammUpdateAdmin", data: PUMP_SDK.decodeAmmUpdateAdminEvent(d) }),
  UpdateFeeConfigEvent: (d) => ({ type: "ammUpdateFeeConfig", data: PUMP_SDK.decodeAmmUpdateFeeConfigEvent(d) }),
};

const FEES_EVENT_WRAPPERS: Record<string, EventWrap> = {
  CreateFeeSharingConfigEvent: (d) => ({ type: "createFeeSharingConfig", data: PUMP_SDK.decodeCreateFeeSharingConfigEvent(d) }),
  UpdateFeeSharesEvent: (d) => ({ type: "updateFeeShares", data: PUMP_SDK.decodeUpdateFeeSharesEvent(d) }),
  ResetFeeSharingConfigEvent: (d) => ({ type: "resetFeeSharingConfig", data: PUMP_SDK.decodeResetFeeSharingConfigEvent(d) }),
  SocialFeePdaCreated: (d) => ({ type: "socialFeePdaCreated", data: PUMP_SDK.decodeSocialFeePdaCreatedEvent(d) }),
  SocialFeePdaClaimed: (d) => ({ type: "socialFeePdaClaimed", data: PUMP_SDK.decodeSocialFeePdaClaimedEvent(d) }),
  InitializeFeeConfigEvent: (d) => ({ type: "feesInitializeFeeConfig", data: PUMP_SDK.decodeFeesInitializeFeeConfigEvent(d) }),
  InitializeFeeProgramGlobalEvent: (d) => ({ type: "feesInitializeFeeProgramGlobal", data: PUMP_SDK.decodeFeesInitializeFeeProgramGlobalEvent(d) }),
  SetAuthorityEvent: (d) => ({ type: "feesSetAuthority", data: PUMP_SDK.decodeFeesSetAuthorityEvent(d) }),
  SetClaimRateLimitEvent: (d) => ({ type: "feesSetClaimRateLimit", data: PUMP_SDK.decodeFeesSetClaimRateLimitEvent(d) }),
  SetDisableFlagsEvent: (d) => ({ type: "feesSetDisableFlags", data: PUMP_SDK.decodeFeesSetDisableFlagsEvent(d) }),
  SetSocialClaimAuthorityEvent: (d) => ({ type: "feesSetSocialClaimAuthority", data: PUMP_SDK.decodeFeesSetSocialClaimAuthorityEvent(d) }),
  UpdateAdminEvent: (d) => ({ type: "feesUpdateAdmin", data: PUMP_SDK.decodeFeesUpdateAdminEvent(d) }),
  UpdateFeeConfigEvent: (d) => ({ type: "feesUpdateFeeConfig", data: PUMP_SDK.decodeFeesUpdateFeeConfigEvent(d) }),
  UpsertFeeTiersEvent: (d) => ({ type: "feesUpsertFeeTiers", data: PUMP_SDK.decodeFeesUpsertFeeTiersEvent(d) }),
};

const PUMP_EVENT_TABLE = buildEventTable(pumpIdlJson as IdlEventList, PUMP_EVENT_WRAPPERS);
const AMM_EVENT_TABLE = buildEventTable(pumpAmmIdlJson as IdlEventList, AMM_EVENT_WRAPPERS);
const FEES_EVENT_TABLE = buildEventTable(pumpFeesIdlJson as IdlEventList, FEES_EVENT_WRAPPERS);

function tablesFor(programId: string | undefined): Map<string, EventWrap>[] {
  if (programId === PUMP_PROGRAM_ID.toBase58()) return [PUMP_EVENT_TABLE];
  if (programId === PUMP_AMM_PROGRAM_ID.toBase58()) return [AMM_EVENT_TABLE];
  if (programId === PUMP_FEE_PROGRAM_ID.toBase58()) return [FEES_EVENT_TABLE];
  // Unknown or missing context: try all tables, bonding curve first.
  return [PUMP_EVENT_TABLE, AMM_EVENT_TABLE, FEES_EVENT_TABLE];
}

function decodePumpEventData(
  data: Buffer,
  programId?: string,
): PumpEvent | null {
  const discriminator = data.subarray(0, 8).toString("hex");
  const bare = data.subarray(8);
  for (const table of tablesFor(programId)) {
    const wrap = table.get(discriminator);
    if (!wrap) continue;
    try {
      return wrap(bare);
    } catch {
      // Layout mismatch despite a discriminator hit; try the next table.
    }
  }
  return null;
}
