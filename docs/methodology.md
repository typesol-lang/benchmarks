# Methodology

What a number in `results.json` means, and what it does not.

## What is measured

- **Compute units**: the mean over the scenario's calls of each instruction, each alone in its transaction, in LiteSVM
  (an in-process Solana runtime with the mainnet cost model). `run.ts` runs every scenario for `rounds` rounds.
- **Binary size**: the deployed `.so` in KB (1024 bytes), as built: TypeSOL with its compiler, the Rust programs with
  `cargo-build-sbf` (release profile of their workspace).

## What must hold before a number is reported

- **Same outcome.** After the scenario, the observable state (decoded account fields, lamports and token balances,
  which accounts exist) must be equal in all four implementations, field by field where layouts differ; otherwise the
  program is reported as failed, not measured.
- **Same refusals.** The hostile calls (a stranger signing, an overflow, a withdrawal below rent, a fake maker, an
  empty offer, …) run after the outcome is captured; how each implementation handled them is in `probes`, the error
  each refusal returned in `probeErrors` (`Custom(<code>)` for a program error), and differences are written in the
  program's `notes`.
- **Same addresses.** Every implementation runs at the same program address with the same deterministic wallets, so
  PDAs and bump searches cost the same.

## Fairness notes

- The `run.ts` programs were written for this comparison: the native and Pinocchio versions are hand-tuned (Pinocchio
  reads account data without borrow tracking), and all four make the same checks.
- The official native and Pinocchio programs are teaching code: many skip checks Anchor and TypeSOL make (account owner
  and type, PDA re-derivation, signer checks), take bumps from the client, or log addresses. Their numbers include
  that, and each program's `notes` says what was observed. The like-for-like set (below) measures TypeSOL with the
  Pinocchio programs' own checks.
- Several TypeSOL ports of the official examples are PARTIAL (see the TypeSOL repository's `test/ports/README.md`);
  where that costs compute units it is said in `notes`.

## The like-for-like set

`like-for-like.ts` (results.json `likeForLike`) compares the official Pinocchio programs with TypeSOL programs that
make exactly their checks and effects (`official/like-for-like/`), for the examples where the port of the Anchor
version uses more compute units than Pinocchio. It measures the compiler's overhead on the same reduced behaviour; it
is not a recommendation, and a program with fewer checks is less safe. Its numbers are never mixed into the `official`
rows.

- **Same behaviour, checked per transaction.** The scenario of the example (with the Pinocchio encoding), every
  refusal the Pinocchio source implements and a few accepted edge calls run in both; after each transaction the
  outcome, the error, the log lines of a successful transaction and every account it names (lamports, owner, data)
  must be identical, or the example is not reported. The only allowed difference is listed in
  `checked.errorsDiffer`: more than 32 accounts fail in both, with different errors.
- **The same binaries.** The Pinocchio programs are the official builds (`official/build.sh`); their compute units
  must equal those in `official` (a difference is printed).
- **Own share.** `ownCu` is each measured transaction less the compute units its CPIs report (BPF programs called one
  level down). The System program is a builtin that reports none, so its cost stays in both programs' own share.

## Programs the benchmarks call

The token ports call Metaplex Token Metadata. `scripts/setup.sh` dumps it from mainnet-beta, and `results.json` records
its sha256 (`toolchain.tokenMetadataSha256`): an upgrade of that program changes the compute units of every
implementation's instructions that call it (all four by the same amount), not the comparison.

## Reproducing a published result

Each released compiler's results are in `results/<version>.json`.

Check out this repository at the commit that wrote the result, keep `@typesol/cli` at the version its `toolchain`
names, install the same Agave / platform-tools, and run `scripts/setup.sh` and the suite. LiteSVM's compute-unit model
is deterministic: the same programs give the same numbers.

`toolchain.typesolBuild` records how the TypeSOL programs were compiled: the clang of the platform-tools, the SBPF
version, profiling off, and the sha256 of the runtime header (TypeSOL always compiles at -O2).

## Regressions

The `bench` workflow runs `run.ts` on every push and pull request (and the official examples on demand), then
`scripts/compare.ts` checks the fresh numbers against the committed `results.json`. Any difference in compute units,
binary size or a probe's outcome fails the run, with the differences listed in the job summary. A change that is meant
to move the numbers commits the new `results.json` with it.
