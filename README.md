# TypeSOL benchmarks

The same Solana programs written with [TypeSOL](https://github.com/typesol-lang/typesol), Anchor, native Rust
(`solana-program`) and Pinocchio, compared on compute units and binary size. Every number here is reproducible: the
TypeSOL compiler comes from npm at the version in `package.json`, its programs from the TypeSOL repository at that
version's tag, and each result records the toolchain it was measured with (`results.json`, `toolchain`).

Two suites:

- **`run.ts`**: counter, vault and escrow, written four ways to the same encoding (Anchor discriminators), account
  layout and checks, so one client drives them all.
- **`official.ts`**: the Anchor, native and Pinocchio versions of
  [solana-developers/program-examples](https://github.com/solana-developers/program-examples), unmodified, next to
  TypeSOL ports of the Anchor versions.

## Running

Requirements: Node 22.12+, git, Rust and Agave 3.1.10 (`cargo-build-sbf`, platform-tools v1.52).

```sh
npm ci
bash scripts/setup.sh        # TypeSOL sources at the tag of the pinned @typesol/cli (vendor/typesol), the Anchor twins,
                             # this repository's native and Pinocchio programs
node run.ts                  # counter, vault, escrow → results.json
bash official/build.sh       # clones program-examples@de09019 and builds every variant unmodified (slow)
node official.ts             # the official examples → results.json (`official`)
node like-for-like.ts        # TypeSOL programs with the official Pinocchio programs' checks → results.json (`likeForLike`)
```

To measure unreleased TypeSOL work, point both scripts at a checkout whose `dist/` is built (its examples, ports and
Anchor twins are used too): `TYPESOL_REPO=../typesol node run.ts`. `results.json` then names that checkout instead of
an npm version. Measure a pull request both ways (before and after) with the same toolchain. What the numbers mean
and what must hold before one is reported: [docs/methodology.md](docs/methodology.md).

`run.ts` sends identical transactions to each one in LiteSVM. All four implementations run at the same program
address, so PDAs and bump searches are identical. The script requires identical final account state, and requires
that the hostile calls (a stranger, an overflow, a withdrawal below rent, a fake maker, an empty offer) are refused. Only then does it report mean
compute units and binary sizes.


Paths in the TypeSOL and Anchor columns are in the TypeSOL repository (`vendor/typesol`).

| Program | TypeSOL | Anchor | Native / Pinocchio |
| --- | --- | --- | --- |
| counter | `examples/counter.ts` | `test/anchor-twins/programs/counter` | `programs/{native,pinocchio}-counter` |
| vault | `examples/vault.ts` | `test/anchor-twins/programs/vault` | `programs/{native,pinocchio}-vault` |
| escrow (SPL Token CPIs) | `examples/escrow.ts` | `test/anchor-twins/programs/escrow` | `programs/{native,pinocchio}-escrow` |

The escrow round trip: `make` creates the offer PDA and moves mint A into a vault the offer owns; `take` pays the maker
in mint B, releases the vault to the taker and closes the vault and the offer; `refund` returns the vault to the maker.
The native and Pinocchio versions build the SPL Token instructions by hand, and the Pinocchio one reads account data
without borrow tracking (`borrow_unchecked`), as hand-tuned Pinocchio programs do. TypeSOL and Anchor also refuse the
same account in two writable slots (Anchor error 2040); the native and Pinocchio versions leave that to the token
program. The native and Pinocchio programs build with this repository's `Cargo.lock` (Pinocchio 0.10.2, solana-program
5.1.0), the Anchor twins with theirs (anchor-lang 1.0.2): the versions `toolchain` records.


## The official examples

`official.ts` compares TypeSOL with programs it did not write: the Anchor, native and Pinocchio versions of
[solana-developers/program-examples](https://github.com/solana-developers/program-examples) at commit `de09019` (MIT,
Solana Foundation), next to the TypeSOL ports of the Anchor versions (`test/ports/` of the TypeSOL repository).

```sh
official/build.sh                     # clones program-examples@de09019 into official/, builds every variant unmodified
node official.ts                                   # all programs; merges `official` into results.json
OFFICIAL_DRY_RUN=1 node official.ts escrow counter # some programs, results.json untouched
```

The ports' sources come from the TypeSOL sources' `test/ports` (or `TYPESOL_PORTS`). Metaplex Token Metadata is loaded
from the ports' `test/programs/mpl_token_metadata.so`.

How the official variants are built (`official/build.sh`): each the way the example's CI builds it, with
`cargo-build-sbf` (Agave platform-tools v1.52). Native and Pinocchio programs build in the repository's root workspace
with its `Cargo.lock`: Pinocchio 0.11.2 and solana-program 4.0.0 (its release profile has no LTO, so these binaries are
larger than the hand-tuned ones in `programs/`); the native cross-program-invocation programs have their own workspace
(solana-program 4.1.0). The Anchor programs build in their `anchor/` workspaces, which ship no `Cargo.lock`:
`anchor-lang = "1.0.2"` resolves to 1.2.1, as it does in the repository's CI. Nothing in the programs is changed; the
build only adds those lock files. `official.toolchain` in results.json records these versions, read from those lock
files (not from this repository's `Cargo.lock`, which pins the `run.ts` programs).

How they are compared: each implementation runs at the Anchor program's declared address in its own LiteSVM, with the
same deterministic wallets, and gets the instructions in its own encoding (the native and Pinocchio versions have their
own instruction layouts and account orders, taken from each example's TypeScript tests). Every program has a scenario in
`official/examples/<name>.ts`: the flows the example's tests exercise, mostly 20 rounds. The observable outcome (decoded
account fields, lamports and token balances, which accounts exist) is normalized and must be the same in all four
implementations, compared field by field where layouts differ; otherwise the program is not reported. A measured
instruction is alone in its transaction. Where the variants split one job differently between client and program (a
TypeSOL `Zeroed` account the client allocates, against Anchor's `init` of a keypair account), the label ends in `(tx)`
and covers the whole transaction for all four. Hostile calls run after the outcome is captured; where implementations
handle them differently it is written in the program's `notes` in results.json.

Caveats:

- The official native and Pinocchio programs are teaching code. Many skip checks that Anchor and TypeSOL make (account
  owner and type, PDA re-derivation, signer checks), take bumps from the client instead of searching them, or log account
  addresses; their numbers include that. Each program's `notes` lists what was observed.
- Several TypeSOL ports are PARTIAL (see each port's header): keypair `init` becomes a client-allocated `Zeroed` account,
  account strings are `FixedString<N>` instead of Borsh strings, bumps passed as arguments, and token or Token-2022
  extension CPIs into accounts created in the same instruction are hand-encoded. Some of these cost compute units: the
  transfer-tokens and escrow ports always call the associated token account program's CreateIdempotent where native
  skips it for an existing account.
- Only instructions all four implement with the same meaning are reported. Not compared: `basics/realloc` (the native
  and Pinocchio versions grow an address record into other record types, not Anchor's message account) and
  `tokens/pda-mint-authority` (native and Pinocchio are a one-shot NFT minter with a separate mint authority PDA, not
  Anchor's PDA mint with repeated mints). `tokens/token-2022/transfer-fee` has no TypeSOL port; the other Token-2022 and
  token examples lack a native or Pinocchio version.
- Binary sizes of cross-program-invocation are the sum of the hand and lever programs.

| Program | Compared | Notes |
| --- | --- | --- |
| account-data | create_address_info (tx) | Pinocchio stores 16-byte fields |
| checking-accounts | check_accounts | native/Pinocchio log account addresses |
| close-account | create_user, close_user | native/Pinocchio keep an empty System account after close |
| counter | increment | native/Pinocchio have no initialize |
| create-account | create_system_account | |
| cross-program-invocation | initialize (tx), pull_lever | |
| favorites | set_favorites (create) | native/Pinocchio cannot update |
| pda-rent-payer | init_rent_vault, create_new_account | native/Pinocchio vault is program-owned |
| processing-instructions | go_to_park | |
| program-derived-addresses | create_page_visits, increment_page_visits | native/Pinocchio take the bump from the client |
| transfer-sol | transfer_sol_with_cpi, transfer_sol_with_program | |
| create-token | create_token_mint | Metaplex metadata CPI |
| escrow | make_offer, take_offer, refund_offer | |
| transfer-tokens | mint_token, transfer_tokens, transfer_tokens (new account) | create_token not compared (Pinocchio creates no metadata) |
| default-account-state | initialize + update_default_state (tx) | native/Pinocchio do both in one instruction |
| mint-close-authority | initialize | close not compared (native/Pinocchio have none) |
| non-transferable | initialize | |

`run.ts` keeps the `official` key when it rewrites results.json.

## Like-for-like: TypeSOL with the Pinocchio programs' checks

The ports in the table above keep the checks of the Anchor programs they port: account owners and types, the PDA
re-derived from a stored bump, the canonical bump searched on chain, Anchor's log lines. Many official Pinocchio
programs make far fewer (a bump taken from the client, no owner or discriminator check), so where a port uses more
compute units than Pinocchio, part of the difference, often most of it, is work the Pinocchio program does not do.

`like-for-like.ts` measures the compiler on the same reduced behaviour. For every official example where the port uses
more compute units than Pinocchio, `official/like-for-like/<example>.ts` is a TypeSOL program written as the Pinocchio
program, read line by line: the same instruction data and accounts by position, the same CPIs and log lines, the same
account bytes, the same failures, and no other check. These are not ports to use and not a recommendation: a program
with fewer checks is less safe. The rows above stay as they are; these are a separate comparison.

```sh
node like-for-like.ts                          # needs official/build.sh's binaries; merges `likeForLike` into results.json
LIKE_FOR_LIKE_DRY_RUN=1 node like-for-like.ts favorites   # some examples, results.json untouched
```

Each program runs against the official Pinocchio binary, each in its own LiteSVM at the same address with the same
wallets: the example's scenario with the Pinocchio encoding, then the calls the Pinocchio program refuses
(`official/like-for-like/rejections.ts`: wrong account counts, missing or short data, wrong or invalid bumps, accounts
that did not sign, are read-only or belong to another program, overflows, existing accounts) and a few edge calls it
accepts. After every transaction both must agree on success or failure, the error, the log lines of a successful
transaction, and the lamports, owner and data of every account the transaction names, byte for byte; otherwise the
example is not reported. One difference is allowed and recorded (`checked.errorsDiffer`): an instruction with more
than 32 accounts fails in both, with NotEnoughAccountKeys in Pinocchio and 5113 in TypeSOL, which refuses more accounts
than its `MAX_ACCOUNTS` (32 by default) before the program runs.

Mean compute units per call, measured with the compiler of the rows above:

| Program | Instruction | TypeSOL port (Anchor's checks) | Pinocchio | TypeSOL like-for-like |
| --- | --- | ---: | ---: | ---: |
| account-data | create_address_info (tx) | 2,153 | 1,418 | 1,570 |
| close-account | create_user | 2,450 | 1,408 | 1,546 |
| close-account | close_user | 712 | 3,659 | 1,060 |
| favorites | set_favorites (create) | 6,514 | 3,021 | 1,956 |
| pda-rent-payer | init_rent_vault | 1,929 | 2,968 | 1,862 |
| pda-rent-payer | create_new_account | 2,124 | 1,780 | 606 |
| program-derived-addresses | create_page_visits | 2,155 | 1,409 | 1,542 |
| program-derived-addresses | increment_page_visits | 481 | 47 | 75 |
| transfer-sol | transfer_sol_with_cpi | 1,269 | 1,233 | 1,299 |
| transfer-sol | transfer_sol_with_program | 104 | 67 | 78 |
| create-token | create_token_mint | 41,110 | 39,076 | 39,102 |
| transfer-tokens | mint_token | 6,489 | 13,179 | 13,534 |
| transfer-tokens | transfer_tokens | 8,390 | 7,259 | 7,619 |
| transfer-tokens | transfer_tokens (new account) | 24,715 | 18,447 | 18,807 |

Binary sizes (KB), port / Pinocchio / like-for-like: account-data 11.1 / 12.7 / 6.8, close-account 14.4 / 15.0 / 8.4,
favorites 23.3 / 23.6 / 7.8, pda-rent-payer 8.8 / 15.8 / 8.2, program-derived-addresses 10.6 / 12.9 / 7.2, transfer-sol
4.7 / 12.5 / 3.8, create-token 15.9 / 17.1 / 12.4, transfer-tokens 28.9 / 13.9 / 14.9.

With the same checks TypeSOL uses fewer compute units than Pinocchio on 4 of these 14 instructions and more on 10:

- Fewer where the Pinocchio program checks a PDA with the runtime's syscalls (`sol_create_program_address`,
  `sol_try_find_program_address`, 1,500 compute units each) and TypeSOL computes the same address with sha256 and a
  curve check: close_user, set_favorites, both pda-rent-payer instructions.
- More by 11 to 360 compute units elsewhere. The difference is in the program's own code, not in the programs it
  calls (`ownCu`: the measured units less those of the programs called, which are the same calls in both): TypeSOL's
  entrypoint, which reads every account into a record, and its CPIs built at run time (`invokeInstruction`, which
  copies the account metas to the heap and makes an account record for each account handed over), where Pinocchio
  builds each CPI on the stack. The token instructions make two CPIs each and show the largest difference. The typed
  CPIs the ports use cost less (transfer_sol_with_cpi: port 1,269, like-for-like 1,299) but check the called program's
  account, which the Pinocchio programs do not.
- mint_token is higher than the port in both Pinocchio and like-for-like: the Pinocchio program calls the associated
  token account program's CreateIdempotent on every mint, the port only when the account is missing.

Not covered: cross-program-invocation. Its Pinocchio lever checks that the instruction's name bytes are UTF-8 and logs
them inside a sentence; TypeSOL cannot turn bytes read at run time into log text, so the same log line cannot be
written. The favorites program ports only the compared instruction: Pinocchio's get_pda logs the account's strings
for the same reason, and the like-for-like program refuses it.

## On mainnet

`mainnet-escrow.ts` runs the official escrow against all four implementations deployed on mainnet-beta: the same
`make_offer` / `take_offer` / `refund_offer` calls, each instruction alone in its transaction, with compute units read
back from the confirmed transactions. `results/mainnet-escrow.json` holds the result (signatures and compute units only).
Running it again costs real SOL (rent and fees) and needs the four programs deployed: `RPC_URL` is a mainnet-beta RPC
endpoint, and `KEYS_DIR` (default `~/.config/typesol/mainnet`) holds `funder.json`, the paying keypair. Keep keys out
of this repository.

## Layout experiment

`layout/` compares one profile account stored five ways (TypeSOL's fixed layout, TypeSOL `@layout borsh`, Anchor with
Borsh and zero-copy, native and Pinocchio with fixed and Borsh layouts). It was used to choose TypeSOL's account
layouts and is kept for reference; its numbers are in `layout/results.json`, not in the main results.

## results.json

| Key | Written by | Holds |
| --- | --- | --- |
| `generated`, `rounds`, `toolchain`, `programs` | `run.ts` | mean compute units per instruction and binary sizes (KB) per implementation |
| `official` (`source`, `toolchain`, `generated`, `programs`) | `official.ts` | the same for each official example, plus `notes`, the hostile `probes` and the error each refusal returned (`probeErrors`) |
| `likeForLike` (`source`, `toolchain`, `generated`, `notCovered`, `programs`) | `like-for-like.ts` | for each covered example: compute units of the port (from `official`), Pinocchio and the like-for-like program (`cu`), the programs' own share (`ownCu`), binary sizes, and what was checked (`checked`) |

`toolchain` names the TypeSOL compiler (`@typesol/cli@<version>`, or a checkout) and how it compiled
(`typesolBuild`: clang, SBPF version, runtime header hash), the Anchor, Pinocchio and solana-program crate versions
the suite's Rust programs were built with, `cargo-build-sbf` with its platform-tools, and Node. Each suite records its
own: the top-level `toolchain` this repository's `Cargo.lock` and the Anchor twins' (`run.ts`), `official.toolchain`
and `likeForLike.toolchain` the lock files of program-examples (a crate whose version differs between examples is
written `4.0.0 (cross-program-invocation: 4.1.0)`; `null` where the suite builds no program with it).

`results/<version>.json` keeps the results of every released compiler (a copy of `results.json` as committed for that
`@typesol/cli` version; `node scripts/archive.ts` writes it, CI checks it), so the numbers can be compared across
releases.

`node scripts/compare.ts <baseline.json> results.json [--official]` lists every number that differs between two
results and exits 1 if any does; CI runs it against the committed file (see docs/methodology.md, Regressions).

## License

MIT (see `LICENSE`). The official examples are cloned at build time from solana-developers/program-examples (MIT,
Solana Foundation); nothing of them is copied here.
