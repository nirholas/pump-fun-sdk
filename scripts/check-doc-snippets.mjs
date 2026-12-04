#!/usr/bin/env node
/**
 * Type-check the TypeScript code blocks in the docs against the SDK source.
 *
 * A snippet that calls a method that no longer exists, or passes an argument a
 * builder never took, reads fine and fails the moment someone pastes it. This
 * compiles every ```typescript block with `@nirholas/pump-sdk` mapped to
 * `src/`, so the docs are checked against the code in this repo.
 *
 * Snippets are fragments, so the names they conventionally leave undeclared
 * (`connection`, `wallet`, `mint`, ...) are provided as ambient values. A
 * snippet that declares one itself shadows the ambient one.
 *
 * Run: node scripts/check-doc-snippets.mjs [file ...]
 * With no arguments it checks the quick-start surface: README.md and
 * docs/getting-started.md.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ts = createRequire(import.meta.url)("typescript");

const targets =
  process.argv.length > 2
    ? process.argv.slice(2)
    : ["README.md", join("docs", "getting-started.md")];

const AMBIENT = `
import type { Connection, Keypair, PublicKey } from "@solana/web3.js";
declare global {
  const connection: Connection;
  const wallet: Keypair;
  const mintKeypair: Keypair;
  const mint: PublicKey;
  const tokenMint: PublicKey;
  const user: PublicKey;
  const sdk: import("@nirholas/pump-sdk").OnlinePumpSdk;
  function assert(condition: unknown, message?: string): asserts condition;
}
export {};
`;

/** Virtual file name -> source text. Nothing is written to disk. */
const virtual = new Map([[join(root, ".doc-snippets", "ambient.d.ts"), AMBIENT]]);
/** Virtual file name -> where its first line sits in the document. */
const origin = new Map();

for (const target of targets) {
  const text = readFileSync(join(root, target), "utf8");
  let count = 0;
  for (const block of text.matchAll(/```(?:typescript|ts)\n([\s\S]*?)```/g)) {
    count += 1;
    const name = join(
      root,
      ".doc-snippets",
      `${target.replace(/[^a-z0-9]/gi, "_")}_${count}.ts`,
    );
    // `export {}` makes each snippet its own module, so two snippets that
    // both declare `const sdk` do not collide.
    virtual.set(name, `${block[1]}\nexport {};\n`);
    origin.set(name, {
      target,
      line: text.slice(0, block.index).split("\n").length + 1,
    });
  }
}

const options = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Node10,
  lib: ["lib.es2022.d.ts"],
  types: ["node"],
  strict: true,
  noUncheckedIndexedAccess: true,
  esModuleInterop: true,
  resolveJsonModule: true,
  skipLibCheck: true,
  noEmit: true,
  baseUrl: root,
  paths: { "@nirholas/pump-sdk": ["src/index.ts"] },
};

const host = ts.createCompilerHost(options);
const { fileExists, readFile, getSourceFile } = host;
host.fileExists = (file) => virtual.has(file) || fileExists(file);
host.readFile = (file) => virtual.get(file) ?? readFile(file);
host.getSourceFile = (file, languageVersion, ...rest) =>
  virtual.has(file)
    ? ts.createSourceFile(file, virtual.get(file), languageVersion, true)
    : getSourceFile(file, languageVersion, ...rest);

const program = ts.createProgram([...virtual.keys()], options, host);
const problems = ts
  .getPreEmitDiagnostics(program)
  .filter((diagnostic) => diagnostic.file && origin.has(diagnostic.file.fileName));

for (const diagnostic of problems) {
  const { target, line } = origin.get(diagnostic.file.fileName);
  const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");
  console.error(`${target}:${line + position.line}  TS${diagnostic.code}  ${message}`);
}

if (problems.length > 0) {
  console.error(
    `\n${problems.length} problem(s) in ${origin.size} snippet(s). Fix the snippet, or the SDK if the snippet is right.`,
  );
  process.exit(1);
}
console.log(
  `Doc snippet check passed: ${origin.size} snippets in ${targets.join(", ")} compile against src/.`,
);
