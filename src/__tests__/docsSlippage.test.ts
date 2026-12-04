/**
 * The slippage values the docs tell people to pass must mean what the docs
 * say they mean.
 *
 * `buyInstructions` and `sellInstructions` take slippage in percent (5 = 5%).
 * Docs that showed `slippage: 0.05` as "5%" had readers building trades with a
 * 0.05% tolerance, which fail as soon as the price moves. This reads every
 * documented call to those builders and pushes its slippage literal through
 * the real builder.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

import { PUMP_PROGRAM_ID, PUMP_SDK } from "../index";
import { makeBondingCurve, makeGlobal, TEST_CREATOR, TEST_PUBKEY } from "./fixtures";

const ROOT = join(__dirname, "..", "..");
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const MINT = new PublicKey("So11111111111111111111111111111111111111112");

// Upstream mirrors kept verbatim in docs/ are not ours to edit.
const SKIPPED_DOCS = new Set(["solanaappkit.md", "solana-official-llms.txt.md"]);

const markdownIn = (dir: string): string[] =>
  readdirSync(join(ROOT, dir))
    .filter((file) => file.endsWith(".md") && !SKIPPED_DOCS.has(file))
    .map((file) => join(dir, file));

const DOCS = [
  "README.md",
  "SECURITY.md",
  ...markdownIn("docs"),
  ...markdownIn("tutorials"),
];

interface DocumentedSlippage {
  where: string;
  value: number;
  /** The percent the snippet's own comment says the value stands for. */
  claimedPercent: number | undefined;
}

/** Every `slippage: <number>` passed to a percent-unit builder in a code block. */
function documentedSlippages(): DocumentedSlippage[] {
  const found: DocumentedSlippage[] = [];
  for (const doc of DOCS) {
    const text = readFileSync(join(ROOT, doc), "utf8");
    for (const block of text.matchAll(/```(?:typescript|ts)\n([\s\S]*?)```/g)) {
      const code = block[1] ?? "";
      const blockLine = text.slice(0, block.index).split("\n").length + 1;
      for (const call of code.matchAll(
        /\.(?:buyInstructions|sellInstructions)\(\{[\s\S]*?\}\)/g,
      )) {
        const slippage = /slippage:\s*([0-9.]+)\s*,?[ \t]*(?:\/\/([^\n]*))?/.exec(call[0]);
        if (!slippage) continue;
        const line =
          blockLine +
          code.slice(0, (call.index ?? 0) + slippage.index).split("\n").length -
          1;
        const claim = /([0-9.]+)\s*%/.exec(slippage[2] ?? "");
        found.push({
          where: `${doc}:${line}`,
          value: Number(slippage[1]),
          claimedPercent: claim ? Number(claim[1]) : undefined,
        });
      }
    }
  }
  return found;
}

/** The headroom, in basis points, a real curve buy gets for `slippage`. */
async function appliedBuyHeadroomBps(slippage: number): Promise<number> {
  const bondingCurve = makeBondingCurve({ creator: TEST_CREATOR });
  const solAmount = new BN(1_000_000_000);
  const instructions = await PUMP_SDK.buyInstructions({
    global: makeGlobal(),
    bondingCurveAccountInfo: {
      data: Buffer.alloc(300),
      executable: false,
      lamports: 1_000_000,
      owner: PUMP_PROGRAM_ID,
      rentEpoch: 0,
    },
    bondingCurve,
    associatedUserAccountInfo: null,
    mint: MINT,
    user: TEST_PUBKEY,
    amount: new BN(1_000_000),
    solAmount,
    slippage,
    tokenProgram: TOKEN_PROGRAM,
  });
  const buy = instructions.find((ix) => ix.programId.equals(PUMP_PROGRAM_ID));
  if (!buy) throw new Error("buyInstructions built no pump instruction");
  // buy args: discriminator(8) | amount u64 | max_sol_cost u64 | ...
  const maxSolCost = new BN(buy.data.subarray(16, 24), "le");
  return maxSolCost.sub(solAmount).muln(10_000).div(solAmount).toNumber();
}

describe("documented slippage for buyInstructions / sellInstructions", () => {
  const documented = documentedSlippages();

  it("finds the documented calls", () => {
    expect(documented.length).toBeGreaterThanOrEqual(6);
    expect(documented.some((entry) => entry.where.startsWith("README.md"))).toBe(true);
  });

  it("applies each value as the percent its comment claims", async () => {
    const wrong: string[] = [];
    for (const entry of documented) {
      if (entry.claimedPercent === undefined) continue;
      const appliedBps = await appliedBuyHeadroomBps(entry.value);
      if (appliedBps !== Math.round(entry.claimedPercent * 100)) {
        wrong.push(
          `${entry.where}: slippage ${entry.value} is documented as ${entry.claimedPercent}% but the builder applies ${appliedBps / 100}%`,
        );
      }
    }
    expect(wrong).toEqual([]);
  });

  it("never shows a decimal fraction where a percent is expected", () => {
    // 0.1% is the tightest tolerance the docs have any reason to show. A
    // smaller literal is a fraction (0.05 meant as 5%) in a percent slot.
    const fractions = documented
      .filter((entry) => entry.value < 0.1)
      .map((entry) => `${entry.where}: slippage ${entry.value} is ${entry.value}%, not ${entry.value * 100}%`);
    expect(fractions).toEqual([]);
  });
});
