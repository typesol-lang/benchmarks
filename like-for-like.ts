// The like-for-like set: for the official examples where the TypeSOL port uses more compute units than the official
// Pinocchio program, a TypeSOL program (official/like-for-like/<example>.ts) that makes exactly the checks and effects
// of that Pinocchio program: its instruction data, its accounts by position, its account bytes, its failures.
//
// The ports official.ts measures keep the checks of the Anchor originals they port (owner, discriminator, PDA
// re-derivation, the canonical bump searched on chain, Anchor's log lines); these programs do not. They measure the
// compiler's overhead on the same reduced behaviour, not a way to write programs: fewer checks are less safe.
//
// Each program runs against the official Pinocchio binary (official/deploy, built by official/build.sh) on the same
// transactions, each implementation in its own LiteSVM at the same address with the same wallets: the example's
// scenario with the Pinocchio encoding (official/examples/<example>.ts), then the rejections the Pinocchio program
// implements (official/like-for-like/rejections.ts). After every transaction the two runs must agree on success or
// failure, the error, the program's log lines (successful transactions) and every account the transaction names
// (lamports, owner, executable flag and data, byte for byte); otherwise the example is not reported.
//
//   node like-for-like.ts [example ...]        merges `likeForLike` into results.json (see README)
//   LIKE_FOR_LIKE_DRY_RUN=1 node like-for-like.ts
import { type Address, type Instruction, type KeyPairSigner } from "@solana/kit";
import { FailedTransactionMetadata, LiteSVM } from "litesvm";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Ctx, type Example, type Result, SOURCE, canon, officialCrates } from "./official/lib.ts";
import { REJECTIONS } from "./official/like-for-like/rejections.ts";
import { build, toolchain } from "./typesol.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEPLOY = path.join(HERE, "official/deploy");
const SOURCES = path.join(HERE, "official/like-for-like");

/**
 * The examples covered, and those left out with the reason. Every official example where the TypeSOL port used more
 * compute units than Pinocchio on some instruction (results.json, `official`) is in one of the two lists.
 */
const NAMES = ["account-data", "close-account", "favorites", "pda-rent-payer", "program-derived-addresses", "transfer-sol", "create-token", "transfer-tokens"];
export const NOT_COVERED: Record<string, string> = {
  "cross-program-invocation":
    "The Pinocchio lever's switch_power checks that the instruction's name bytes are UTF-8 and logs them inside a sentence (`{name} is pulling the power switch!`); TypeSOL cannot turn run-time bytes into log text, so the same log line cannot be written.",
};

/** What a like-for-like program leaves out of its Pinocchio original, where it leaves anything out. */
const NOTES: Record<string, string> = {
  favorites:
    "Only create_pda (instruction 1, the compared set_favorites) is ported: get_pda (instruction 2) logs the account's strings, which TypeSOL cannot turn into log text, and this program refuses it with InvalidInstructionData.",
};

type Impl = "pinocchio" | "likeForLike";
type Snapshot = Record<string, { lamports: string; owner: string; executable: boolean; data: string } | null>;
type Step = { what: string; ok: boolean; err: string | null; logs: string[] | null; accounts: Snapshot; cu: bigint; calleeCu: bigint };

/** The compute units of the programs a transaction's instructions call (CPIs one level down), from its log lines. */
function calleeUnits(logs: string[]): bigint {
  let depth = 0;
  let sum = 0n;
  for (const l of logs) {
    if (/^Program \w+ invoke \[\d+\]$/.test(l)) depth++;
    const m = /^Program \w+ consumed (\d+) of \d+ compute units$/.exec(l);
    if (m && depth === 2) sum += BigInt(m[1]);
    if (/^Program \w+ (success|failed)/.test(l)) depth--;
  }
  return sum;
}

/** A Ctx that records every transaction: outcome, error, the program's log lines and the accounts it names. */
class TraceCtx extends Ctx {
  readonly steps: Step[] = [];
  readonly errorDiffers: Record<string, string> = {};
  label = "setup";
  override async send(payer: KeyPairSigner, ixs: Instruction | Instruction[]): Promise<Result> {
    const res = await super.send(payer, ixs);
    const list = Array.isArray(ixs) ? ixs : [ixs];
    const keys = new Set<string>([payer.address, ...list.flatMap((ix) => [ix.programAddress, ...(ix.accounts ?? []).map((a) => a.address)])]);
    const accounts: Snapshot = {};
    for (const k of [...keys].sort()) {
      const a = this.svm.getAccount(k as Address);
      accounts[k] = a.exists ? { lamports: String(a.lamports), owner: a.programAddress, executable: a.executable, data: Buffer.from(a.data).toString("hex") } : null;
    }
    const failed = res instanceof FailedTransactionMetadata;
    const raw = failed ? res.meta().logs() : res.logs();
    const logs = raw.filter((l) => !/ consumed \d+ of \d+ compute units$/.test(l));
    this.steps.push({
      what: this.label,
      ok: !failed,
      err: failed ? describe(res.err()) : null,
      // Failing transactions are compared on the error only: a panic's log line names the source location.
      logs: failed ? null : logs,
      accounts,
      cu: failed ? 0n : res.computeUnitsConsumed(),
      calleeCu: failed ? 0n : calleeUnits(raw),
    });
    return res;
  }
  override async call(label: string, payer: KeyPairSigner, ix: Instruction) {
    this.label = label;
    try {
      return await super.call(label, payer, ix);
    } finally {
      this.label = "setup";
    }
  }
  override async callTx(label: string, payer: KeyPairSigner, ixs: Instruction[]) {
    this.label = label;
    try {
      return await super.callTx(label, payer, ixs);
    } finally {
      this.label = "setup";
    }
  }
  override async probe(what: string, payer: KeyPairSigner, ixs: Instruction | Instruction[]) {
    this.label = `probe: ${what}`;
    try {
      return await super.probe(what, payer, ixs);
    } finally {
      this.label = "setup";
    }
  }
  /** An edge call the Pinocchio program accepts (rejections.ts): recorded and compared like the others. */
  async edge(what: string, payer: KeyPairSigner, ixs: Instruction | Instruction[]) {
    this.label = `edge: ${what}`;
    try {
      return await this.send(payer, ixs);
    } finally {
      this.label = "setup";
    }
  }
  /**
   * A call the Pinocchio program refuses (rejections.ts): recorded, and required to fail in both runs with the same
   * error, or, where `errorDiffers` says why, with any error (reported in results.json).
   */
  async reject(what: string, payer: KeyPairSigner, ixs: Instruction | Instruction[], errorDiffers?: string) {
    if (errorDiffers) this.errorDiffers[what] = errorDiffers;
    this.label = `rejection: ${what}`;
    try {
      return await this.send(payer, ixs);
    } finally {
      this.label = "setup";
    }
  }
}
export type { TraceCtx };

function describe(e: unknown): string {
  const s = String(e);
  if (s !== "[object Object]") return s;
  const o = e as Record<string, unknown>;
  const parts = Object.getOwnPropertyNames(Object.getPrototypeOf(o))
    .filter((k) => k !== "constructor" && typeof o[k] === "function" && (o[k] as () => unknown).length === 0)
    .map((k) => {
      try {
        return `${k}=${describe((o[k] as () => unknown).call(o))}`;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  return `${o.constructor?.name ?? "error"}(${parts.join(", ")})`;
}

const builds = new Map<string, string>();
function likeForLikeBuild(name: string, id: string) {
  if (!builds.has(name)) {
    const out = mkdtempSync(path.join(os.tmpdir(), "typesol-like-for-like-"));
    builds.set(name, build(path.join(SOURCES, `${name}.ts`), out, id).soPath);
  }
  return builds.get(name)!;
}

async function runOne(ex: Example, impl: Impl) {
  const svm = new LiteSVM();
  for (const e of ex.extra ?? []) svm.addProgramFromFile(e.id, e.so);
  if (ex.programs.length !== 1) throw new Error(`${ex.name}: one program per example`);
  const p = ex.programs[0];
  const so = impl === "pinocchio" ? path.join(DEPLOY, ex.name, "pinocchio", p.so.pinocchio) : likeForLikeBuild(ex.name, p.id);
  if (!existsSync(so)) throw new Error(`missing ${so}: run official/build.sh`);
  svm.addProgramFromFile(p.id as Address, so);
  // Both runs drive the program with the Pinocchio encoding: the scenario's "pinocchio" branch.
  const c = new TraceCtx("pinocchio", svm, [p.id as Address], []);
  const outcome = canon(await ex.scenario(c));
  const rejections = REJECTIONS[ex.name];
  if (!rejections) throw new Error(`${ex.name}: no rejections listed`);
  await rejections(c);
  return { c, outcome, size: statSync(so).size };
}

const mean = (xs: bigint[]) => Math.round(Number(xs.reduce((a, b) => a + b, 0n)) / xs.length);
const committed = JSON.parse(readFileSync(path.join(HERE, "results.json"), "utf8"));
// Every official example where the port uses more compute units than Pinocchio is covered or listed as not covered.
for (const [n, p] of Object.entries(committed.official?.programs ?? {}) as [string, { cu: Record<string, Record<string, number>> }][])
  if (Object.values(p.cu).some((c) => c.typesol > c.pinocchio) && !NAMES.includes(n) && !(n in NOT_COVERED)) throw new Error(`${n}: the port uses more compute units than Pinocchio; cover it or say why not (NOT_COVERED)`);
const only = process.argv.slice(2);
const programs: Record<string, unknown> = {};
const refused: string[] = [];

for (const name of NAMES) {
  if (only.length && !only.includes(name)) continue;
  const ex = (await import(pathToFileURL(path.join(HERE, `official/examples/${name}.ts`)).href)).default as Example;
  let pin, l4l;
  try {
    pin = await runOne(ex, "pinocchio");
    l4l = await runOne(ex, "likeForLike");
  } catch (e) {
    refused.push(`${name}: ${(e as Error).message.split("\n")[0]}`);
    console.error(`\n${name}: NOT REPORTED, a run failed\n${(e as Error).message}`);
    continue;
  }
  // Transaction by transaction: the same outcome, error, logs and accounts.
  const diffs: string[] = [];
  if (pin.outcome !== l4l.outcome) diffs.push(`scenario outcome: ${pin.outcome} / ${l4l.outcome}`);
  if (pin.c.steps.length !== l4l.c.steps.length) diffs.push(`transactions: ${pin.c.steps.length} / ${l4l.c.steps.length}`);
  pin.c.steps.forEach((a, i) => {
    const b = l4l.c.steps[i];
    if (!b) return;
    const at = `#${i} ${a.what}`;
    const loose = a.what.startsWith("rejection: ") && a.what.slice("rejection: ".length) in pin.c.errorDiffers && !a.ok && !b.ok;
    if (a.ok !== b.ok || (a.err !== b.err && !loose)) diffs.push(`${at}: ${a.ok ? "ok" : a.err} / ${b.ok ? "ok" : b.err}`);
    if (canon(a.logs) !== canon(b.logs)) diffs.push(`${at}: logs\n    ${(a.logs ?? []).join("\n    ")}\n  /\n    ${(b.logs ?? []).join("\n    ")}`);
    if (canon(a.accounts) !== canon(b.accounts)) {
      for (const k of Object.keys(a.accounts)) if (canon(a.accounts[k]) !== canon(b.accounts[k])) diffs.push(`${at}: account ${k}: ${canon(a.accounts[k])} / ${canon(b.accounts[k])}`);
    }
    if (a.what.startsWith("rejection: ") && a.ok) diffs.push(`${at}: the Pinocchio program accepted a call listed as a rejection`);
    if (a.what.startsWith("edge: ") && !a.ok) diffs.push(`${at}: the Pinocchio program refused a call listed as accepted (${a.err})`);
  });
  if (diffs.length) {
    refused.push(`${name}: the like-for-like program and Pinocchio differ`);
    console.error(`\n${name}: NOT REPORTED, the like-for-like program and Pinocchio differ\n  ${diffs.join("\n  ")}`);
    continue;
  }
  // LIKE_FOR_LIKE_VERBOSE=1 lists every compared transaction with its outcome.
  if (process.env.LIKE_FOR_LIKE_VERBOSE) for (const [i, s] of pin.c.steps.entries()) console.log(`  #${i} ${s.what}: ${s.ok ? `ok, ${s.cu} / ${l4l.c.steps[i].cu} CU` : s.err}`);
  const port = committed.official?.programs?.[name];
  const rows: Record<string, Record<string, number>> = {};
  // The program's own share: each measured transaction less the programs it calls (the same calls in both runs).
  const own: Record<string, Record<string, number>> = {};
  const ownOf = (c: TraceCtx, l: string) => mean(c.steps.filter((s) => s.what === l).map((s) => s.cu - s.calleeCu));
  for (const l of ex.labels) {
    const p = mean(pin.c.cu.get(l)!);
    const lfl = mean(l4l.c.cu.get(l)!);
    if (port && port.cu[l].pinocchio !== p) console.error(`${name} ${l}: Pinocchio ${p} CU here, ${port.cu[l].pinocchio} in results.json (official)`);
    rows[l] = { typesolPort: port?.cu[l]?.typesol, pinocchio: p, typesolLikeForLike: lfl };
    own[l] = { pinocchio: ownOf(pin.c, l), typesolLikeForLike: ownOf(l4l.c, l) };
  }
  const steps = pin.c.steps;
  const count = (f: (s: Step) => boolean) => steps.filter(f).length;
  console.log(`\n${name} (${ex.source}; ${steps.length} transactions identical, ${count((s) => s.what.startsWith("rejection: "))} rejections; mean compute units per call)`);
  console.log(["instruction".padEnd(40), "port".padStart(10), "pinocchio".padStart(10), "like-for-like".padStart(14), "  own: pinocchio / like-for-like"].join(" "));
  for (const [l, r] of Object.entries(rows))
    console.log([l.padEnd(40), String(r.typesolPort).padStart(10), String(r.pinocchio).padStart(10), String(r.typesolLikeForLike).padStart(14), `  ${own[l].pinocchio} / ${own[l].typesolLikeForLike}`].join(" "));
  console.log(["binary (KB)".padEnd(40), String(port?.binaryKb?.typesol).padStart(10), (pin.size / 1024).toFixed(1).padStart(10), (l4l.size / 1024).toFixed(1).padStart(14)].join(" "));
  programs[name] = {
    source: ex.source,
    cu: rows,
    // Compute units of the program itself: the measured ones less those of the programs it calls.
    ownCu: own,
    ...(NOTES[name] ? { notes: NOTES[name] } : {}),
    binaryKb: { typesolPort: port?.binaryKb?.typesol, pinocchio: Number((pin.size / 1024).toFixed(1)), typesolLikeForLike: Number((l4l.size / 1024).toFixed(1)) },
    // What was compared: every transaction of the scenario and the rejections, outcome by outcome.
    checked: {
      transactions: steps.length,
      failing: count((s) => !s.ok),
      rejections: Object.fromEntries(steps.filter((s) => s.what.startsWith("rejection: ")).map((s) => [s.what.slice("rejection: ".length), s.err])),
      accepted: steps.filter((s) => s.what.startsWith("edge: ")).map((s) => s.what.slice("edge: ".length)),
      // Refused by both, with different errors: why, and the like-for-like program's error.
      ...(Object.keys(pin.c.errorDiffers).length
        ? {
            errorsDiffer: Object.fromEntries(
              Object.entries(pin.c.errorDiffers).map(([what, why]) => [what, { why, likeForLike: l4l.c.steps.find((s) => s.what === `rejection: ${what}`)?.err ?? null }]),
            ),
          }
        : {}),
    },
  };
}

if (refused.length) console.error(`\nnot reported:\n  ${refused.join("\n  ")}`);
for (const [n, why] of Object.entries(NOT_COVERED)) console.log(`\n${n}: not covered. ${why}`);
if (process.env.LIKE_FOR_LIKE_DRY_RUN) process.exit(refused.length ? 1 : 0);
const file = path.join(HERE, "results.json");
const report = JSON.parse(readFileSync(file, "utf8"));
const keep = only.length ? (report.likeForLike?.programs ?? {}) : {};
report.likeForLike = {
  source: SOURCE,
  // Only TypeSOL and the official Pinocchio binaries run here: no Anchor or solana-program crate is involved.
  toolchain: toolchain({ ...officialCrates(NAMES.map((n) => committed.official?.programs?.[n]?.source ?? n)), anchorLang: null, solanaProgram: null }),
  generated: new Date().toISOString(),
  notCovered: NOT_COVERED,
  programs: Object.fromEntries(NAMES.filter((n) => n in { ...keep, ...programs }).map((n) => [n, { ...keep, ...programs }[n]])),
};
writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
if (refused.length) process.exitCode = 1;
