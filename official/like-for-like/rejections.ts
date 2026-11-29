// The calls each official Pinocchio program refuses, read from its source, and a few edge calls it accepts. Run after
// the example's scenario, in both runs (like-for-like.ts): the Pinocchio binary and the like-for-like program must
// fail or succeed alike, with the same error and the same accounts afterwards.
import { type Address, type Instruction, type KeyPairSigner, getAddressDecoder, getAddressEncoder, isOffCurveAddress } from "@solana/kit";
import { createHash } from "node:crypto";
import type { TraceCtx } from "../../like-for-like.ts";
import { ATA_PROGRAM, METADATA, type Meta, SOL, SYSTEM, TOKEN, b, r, w } from "../lib.ts";
import { metadataPda } from "../examples/create-token.ts";

/** An account set directly in the VM (no transaction): owned by the example's program unless `owner` is given. */
function put(c: TraceCtx, address: Address, data: Uint8Array, owner: Address = c.id, lamports = SOL) {
  c.svm.setAccount({ address, data, executable: false, lamports: lamports as never, programAddress: owner, space: BigInt(data.length) });
}

/** A bump for which `seeds` + bump is a point on the curve: create_program_address fails (InvalidSeeds). */
async function onCurveBump(c: TraceCtx, seeds: (string | Address)[]): Promise<number> {
  const enc = getAddressEncoder();
  for (let bump = 255; bump >= 0; bump--) {
    const h = createHash("sha256");
    // Seeds of 32 characters or more are addresses here; shorter ones are text.
    for (const s of seeds) h.update(s.length >= 32 ? Buffer.from(enc.encode(s as Address)) : Buffer.from(s, "utf8"));
    h.update(Buffer.from([bump])).update(Buffer.from(enc.encode(c.id))).update("ProgramDerivedAddress");
    if (!(await isOffCurveAddress(getAddressDecoder().decode(h.digest())))) return bump;
  }
  throw new Error("no on-curve bump");
}

/**
 * More than 32 accounts: Pinocchio's slice pattern fails with NotEnoughAccountKeys, a TypeSOL program with its
 * default MAX_ACCOUNTS with 5113 (`export const MAX_ACCOUNTS = 255n` would match it, at a cost on every call).
 */
const MANY = "more than 32 accounts";
const MANY_WHY =
  "TypeSOL refuses an instruction with more than 32 accounts (its default MAX_ACCOUNTS) with 5113 before the program runs; Pinocchio's slice pattern refuses it with NotEnoughAccountKeys.";
const many = (n = 33): Meta[] => Array.from({ length: n }, () => r(SYSTEM));

const fixed = (n: number, fill = 0x61) => Buffer.alloc(n, fill);

export const REJECTIONS: Record<string, (c: TraceCtx) => Promise<void>> = {
  async "account-data"(c) {
    const payer = await c.signer(500, 10n * SOL);
    const info = await c.signer(501);
    const record = fixed(51);
    const create = (data: Buffer, accounts: Meta[] = [w(info), w(payer), r(SYSTEM)]) => c.ix(data, accounts);
    await c.reject("no instruction data", payer, create(Buffer.alloc(0)));
    await c.reject("unknown tag 1", payer, create(b.cat(b.u8(1), record)));
    await c.reject("two accounts", payer, create(b.cat(b.u8(0), record), [w(info), w(payer)]));
    await c.reject("four accounts", payer, create(b.cat(b.u8(0), record), [w(info), w(payer), r(SYSTEM), r(SYSTEM)]));
    await c.reject(MANY, payer, create(b.cat(b.u8(0), record), many()), MANY_WHY);
    const unsigned = await c.signer(502, SOL);
    await c.reject("a payer that did not sign", payer, create(b.cat(b.u8(0), record), [w(info), w(unsigned.address), r(SYSTEM)]));
    await c.reject("an address-info account holding lamports", payer, create(b.cat(b.u8(0), record), [w(unsigned.address), w(payer), r(SYSTEM)]));
    await c.reject("another account in the system program's slot", payer, create(b.cat(b.u8(0), record), [w(info), w(payer), r(TOKEN)]));
    await c.reject("a 50-byte record", payer, create(b.cat(b.u8(0), fixed(50))));
    await c.reject("a 52-byte record", payer, create(b.cat(b.u8(0), fixed(52))));
    const notSigning = (await c.signer(503)).address;
    await c.reject("an address-info account that did not sign", payer, create(b.cat(b.u8(0), record), [w(notSigning), w(payer), r(SYSTEM)]));
    await c.edge("any 51 bytes", payer, create(b.cat(b.u8(0), fixed(51, 0xff))));
  },

  async "close-account"(c) {
    const user = await c.signer(500, 10n * SOL);
    const [pda, bump] = await c.pda(["USER", user.address]);
    const name = fixed(16);
    const create = (data: Buffer, accounts: Meta[] = [w(pda), w(user), r(SYSTEM)]) => c.ix(data, accounts);
    const close = (accounts: Meta[] = [w(pda), w(user), r(SYSTEM)]) => c.ix(b.u8(1), accounts);
    await c.reject("no instruction data", user, create(Buffer.alloc(0)));
    await c.reject("unknown tag 2", user, create(b.u8(2)));
    await c.reject("create with two accounts", user, create(b.cat(b.u8(0), b.u8(bump), name), [w(pda), w(user)]));
    await c.reject(MANY, user, create(b.cat(b.u8(0), b.u8(bump), name), many()), MANY_WHY);
    await c.reject("create without the bump byte", user, create(b.u8(0)));
    await c.reject("create with a wrong bump", user, create(b.cat(b.u8(0), b.u8((bump + 255) % 256), name)));
    await c.reject("create with a 15-byte name", user, create(b.cat(b.u8(0), b.u8(bump), fixed(15))));
    await c.reject("create with a 17-byte name", user, create(b.cat(b.u8(0), b.u8(bump), fixed(17))));
    await c.reject("close an account that does not exist", user, close());
    await c.edge("create", user, create(b.cat(b.u8(0), b.u8(bump), name)));
    await c.reject("create an existing account", user, create(b.cat(b.u8(0), b.u8(bump), name)));
    await c.reject("close with two accounts", user, close([w(pda), w(user)]));
    const other = await c.signer(501, SOL);
    await c.reject("close signed by nobody (payer not a signer)", other, close([w(pda), w(user.address), r(SYSTEM)]));
    await c.reject("close another user's account", other, close([w(pda), w(other), r(SYSTEM)]));
    await c.edge("close", user, close());
    await c.edge("close again (already closed: nothing moves)", user, close());
    await c.reject("create again (the closed account keeps the rent of an empty account)", user, create(b.cat(b.u8(0), b.u8(bump), name)));
    await c.reject("close again, assigning the System account to the token program", user, close([w(pda), w(user), r(TOKEN)]));
    // The account is reassigned to whatever the third account is.
    const second = await c.signer(502, 10n * SOL);
    const [pda2, bump2] = await c.pda(["USER", second.address]);
    await c.edge("create another user's account", second, create(b.cat(b.u8(0), b.u8(bump2), name), [w(pda2), w(second), r(SYSTEM)]));
    await c.edge("close it, assigning it to the token program", second, close([w(pda2), w(second), r(TOKEN)]));
  },

  async favorites(c) {
    const user = await c.signer(500, 10n * SOL);
    const [pda, bump] = await c.pda(["favorite", user.address]);
    const record = fixed(80);
    const create = (data: Buffer, accounts: Meta[] = [w(user), w(pda), r(SYSTEM)]) => c.ix(data, accounts);
    await c.reject("no instruction data", user, create(Buffer.alloc(0)));
    await c.reject("unknown tag 3", user, create(b.cat(b.u8(3), b.u8(bump), record)));
    await c.reject("two accounts", user, create(b.cat(b.u8(1), b.u8(bump), record), [w(user), w(pda)]));
    await c.reject(MANY, user, create(b.cat(b.u8(1), b.u8(bump), record), many()), MANY_WHY);
    await c.reject("without the bump byte", user, create(b.u8(1)));
    await c.reject("a bump that gives another address", user, create(b.cat(b.u8(1), b.u8((bump + 255) % 256), record)));
    const curve = await onCurveBump(c, ["favorite", user.address]);
    await c.reject("a bump that gives no program address", user, create(b.cat(b.u8(1), b.u8(curve), record)));
    await c.reject("a 79-byte record", user, create(b.cat(b.u8(1), b.u8(bump), fixed(79))));
    await c.reject("an 81-byte record", user, create(b.cat(b.u8(1), b.u8(bump), fixed(81))));
    const notSigner = await c.signer(501, SOL);
    const [pda2, bump2] = await c.pda(["favorite", notSigner.address]);
    await c.reject("a user that did not sign", user, create(b.cat(b.u8(1), b.u8(bump2), record), [w(notSigner.address), w(pda2), r(SYSTEM)]));
    const funded = await c.signer(502, 10n * SOL);
    const [pda3, bump3] = await c.pda(["favorite", funded.address]);
    put(c, pda3, new Uint8Array(0), SYSTEM, 1_000_000n);
    await c.reject("a PDA that already holds lamports", funded, create(b.cat(b.u8(1), b.u8(bump3), record), [w(funded), w(pda3), r(SYSTEM)]));
    const dataHeld = await c.signer(503, 10n * SOL);
    const [pda4, bump4] = await c.pda(["favorite", dataHeld.address]);
    put(c, pda4, new Uint8Array(1), c.id, 1_000_000n);
    await c.reject("a PDA that already holds data", dataHeld, create(b.cat(b.u8(1), b.u8(bump4), record), [w(dataHeld), w(pda4), r(SYSTEM)]));
    await c.edge("create", user, create(b.cat(b.u8(1), b.u8(bump), fixed(80, 0xfe))));
  },

  async "pda-rent-payer"(c) {
    // The scenario created the vault ["rent_vault"] and twenty accounts.
    const payer = await c.signer(500, 10n * SOL);
    const [vault, bump] = await c.pda(["rent_vault"]);
    const init = (data: Buffer, accounts: Meta[] = [w(vault), w(payer), r(SYSTEM)]) => c.ix(data, accounts);
    const pay = (data: Buffer, fresh: Address, accounts: Meta[] = [w(fresh), w(vault), r(SYSTEM)]) => c.ix(data, accounts);
    const curve = await onCurveBump(c, ["rent_vault"]);
    await c.reject("no instruction data", payer, init(Buffer.alloc(0)));
    await c.reject("unknown tag 2", payer, init(b.u8(2)));
    await c.reject("init with two accounts", payer, init(b.cat(b.u8(0), b.u8(bump), b.u64(1)), [w(vault), w(payer)]));
    await c.reject(MANY, payer, init(b.cat(b.u8(0), b.u8(bump), b.u64(1)), many()), MANY_WHY);
    await c.reject("init without the bump byte", payer, init(b.u8(0)));
    await c.reject("init with a bump that gives another address", payer, init(b.cat(b.u8(0), b.u8((bump + 255) % 256), b.u64(1))));
    await c.reject("init with a bump that gives no program address", payer, init(b.cat(b.u8(0), b.u8(curve), b.u64(1))));
    await c.reject("init with a short amount", payer, init(b.cat(b.u8(0), b.u8(bump), b.u32(1))));
    await c.reject("init with an amount that overflows", payer, init(b.cat(b.u8(0), b.u8(bump), b.u64(2n ** 64n - 1n))));
    await c.reject("init an existing vault", payer, init(b.cat(b.u8(0), b.u8(bump), b.u64(1))));
    const fresh = (await c.signer(501)).address;
    await c.reject("pay with two accounts", payer, pay(b.cat(b.u8(1), b.u8(bump)), fresh, [w(fresh), w(vault)]));
    await c.reject("pay without the bump byte", payer, pay(b.u8(1), fresh));
    await c.reject("pay with a bump that gives another address", payer, pay(b.cat(b.u8(1), b.u8((bump + 255) % 256)), fresh));
    await c.reject("pay with a bump that gives no program address", payer, pay(b.cat(b.u8(1), b.u8(curve)), fresh));
    await c.reject("pay into a read-only account", payer, pay(b.cat(b.u8(1), b.u8(bump)), fresh, [r(fresh), w(vault), r(SYSTEM)]));
    await c.reject("pay from a read-only vault", payer, pay(b.cat(b.u8(1), b.u8(bump)), fresh, [w(fresh), r(vault), r(SYSTEM)]));
    await c.edge("pay into an account that already exists", payer, pay(b.cat(b.u8(1), b.u8(bump)), payer.address, [w(payer), w(vault), r(SYSTEM)]));
    await c.edge("pay the vault into itself", payer, pay(b.cat(b.u8(1), b.u8(bump)), vault, [w(vault), w(vault), r(SYSTEM)]));
    await c.edge("pay with extra data bytes", payer, pay(b.cat(b.u8(1), b.u8(bump), b.u64(5)), fresh));
    // A vault holding less than the rent of an empty account.
    put(c, vault, new Uint8Array(0), c.id, 1000n);
    await c.reject("pay from a vault below the rent", payer, pay(b.cat(b.u8(1), b.u8(bump)), (await c.signer(502)).address));
  },

  async "program-derived-addresses"(c) {
    const payer = await c.signer(500, 10n * SOL);
    const [pda, bump] = await c.pda(["page_visits", payer.address]);
    const create = (data: Buffer, accounts: Meta[] = [w(pda), r(payer.address), w(payer), r(SYSTEM)]) => c.ix(data, accounts);
    const args = b.cat(b.u8(0), b.u32(0), b.u8(bump));
    await c.reject("no instruction data", payer, c.ix(Buffer.alloc(0), [w(pda)]));
    await c.reject("unknown tag 2", payer, c.ix(b.u8(2), [w(pda)]));
    await c.reject("create with three accounts", payer, create(args, [w(pda), r(payer.address), w(payer)]));
    await c.reject("create with five accounts", payer, create(args, [w(pda), r(payer.address), w(payer), r(SYSTEM), r(SYSTEM)]));
    await c.reject(MANY, payer, create(args, many()), MANY_WHY);
    await c.reject("create without the bump byte", payer, create(b.cat(b.u8(0), b.u32(0))));
    await c.reject("create with a wrong bump", payer, create(b.cat(b.u8(0), b.u32(0), b.u8((bump + 1) % 256))));
    await c.reject("create for another user's PDA", payer, create(args, [w(pda), r((await c.signer(501)).address), w(payer), r(SYSTEM)]));
    await c.reject("create with another account in the system program's slot", payer, create(args, [w(pda), r(payer.address), w(payer), r(TOKEN)]));
    await c.edge("create (extra data bytes ignored)", payer, create(b.cat(b.u8(0), b.u32(7), b.u8(bump), b.u64(9))));
    await c.reject("create an existing account", payer, create(args));
    const inc = (account: Address, writable = true) => c.ix(b.u8(1), [writable ? w(account) : r(account)]);
    await c.reject("increment with no account", payer, c.ix(b.u8(1), []));
    await c.reject("increment with two accounts", payer, c.ix(b.u8(1), [w(pda), w(payer)]));
    await c.reject(MANY, payer, c.ix(b.u8(1), many()), MANY_WHY);
    await c.reject("increment a read-only account", payer, inc(pda, false));
    const foreign = (await c.signer(502)).address;
    put(c, foreign, new Uint8Array(8), SYSTEM);
    await c.reject("increment an account of another program", payer, inc(foreign));
    const short = (await c.signer(503)).address;
    put(c, short, new Uint8Array(3));
    await c.reject("increment an account shorter than 4 bytes", payer, inc(short));
    const full = (await c.signer(504)).address;
    put(c, full, Buffer.from(b.u32(0xffffffff)));
    await c.reject("increment past u32::MAX", payer, inc(full));
    const any = (await c.signer(505)).address;
    put(c, any, new Uint8Array(9).fill(3));
    await c.edge("increment any account of the program (no address or size check)", payer, inc(any));
    await c.edge("increment with extra data bytes", payer, c.ix(b.cat(b.u8(1), b.u64(1)), [w(pda)]));
  },

  async "transfer-sol"(c) {
    const payer = await c.signer(500, 10n * SOL);
    const to = (await c.signer(501)).address;
    const owned = await c.signer(502);
    put(c, owned.address, new Uint8Array(0), c.id, 5n * SOL);
    const cpi = (data: Buffer, accounts: Meta[] = [w(payer), w(to), r(SYSTEM)]) => c.ix(data, accounts);
    const direct = (data: Buffer, accounts: Meta[] = [w(owned), w(to)]) => c.ix(data, accounts);
    await c.reject("no instruction data", payer, cpi(Buffer.alloc(0)));
    await c.reject("unknown tag 2", payer, cpi(b.cat(b.u8(2), b.u64(1))));
    await c.reject("cpi with two accounts", payer, cpi(b.cat(b.u8(0), b.u64(1)), [w(payer), w(to)]));
    await c.reject(MANY, payer, cpi(b.cat(b.u8(0), b.u64(1)), many()), MANY_WHY);
    await c.reject("cpi with a short amount", payer, cpi(b.cat(b.u8(0), b.u32(1))));
    await c.reject("cpi of more than the balance", payer, cpi(b.cat(b.u8(0), b.u64(100n * SOL))));
    const unsigned = await c.signer(503, SOL);
    await c.reject("cpi from an account that did not sign", payer, cpi(b.cat(b.u8(0), b.u64(1)), [w(unsigned.address), w(to), r(SYSTEM)]));
    await c.reject("cpi to a read-only recipient", payer, cpi(b.cat(b.u8(0), b.u64(1)), [w(payer), r(to), r(SYSTEM)]));
    await c.reject("cpi with another account in the system program's slot", payer, cpi(b.cat(b.u8(0), b.u64(1)), [w(payer), w(to), r(TOKEN)]));
    await c.edge("cpi with extra data bytes", payer, cpi(b.cat(b.u8(0), b.u64(SOL), b.u64(9))));
    await c.reject("direct with three accounts", payer, direct(b.cat(b.u8(1), b.u64(1)), [w(owned), w(to), r(SYSTEM)]));
    await c.reject("direct with a short amount", payer, direct(b.cat(b.u8(1), b.u32(1))));
    await c.reject("direct of more than the balance", payer, direct(b.cat(b.u8(1), b.u64(6n * SOL))));
    await c.reject("direct from an account the program does not own", payer, direct(b.cat(b.u8(1), b.u64(1)), [w(payer), w(to)]));
    await c.reject("direct to a read-only recipient", payer, direct(b.cat(b.u8(1), b.u64(1)), [w(owned), r(to)]));
    await c.edge("direct to itself", payer, direct(b.cat(b.u8(1), b.u64(1)), [w(owned), w(owned)]));
    await c.edge("direct with extra data bytes", payer, direct(b.cat(b.u8(1), b.u64(SOL), b.u64(9))));
  },

  async "create-token"(c) {
    const payer = await c.signer(500, 10n * SOL);
    const mint = await c.signer(501);
    const metadata = await metadataPda(c, mint.address);
    const str = (s: string | Buffer) => b.str(typeof s === "string" ? s : s.toString("utf8"));
    const args = (name = "Name", symbol = "SYM", uri = "https://example.com/t.json", decimals = 6) => b.cat(str(name), str(symbol), str(uri), b.u8(decimals));
    const accounts = (m: Meta = w(mint), auth: Meta = r(payer.address), meta: Address = metadata): Meta[] => [m, auth, w(meta), w(payer), r(SYSTEM), r(TOKEN), r(METADATA)];
    const ix = (data: Buffer, list: Meta[] = accounts()) => c.ix(data, list);
    await c.reject("six accounts", payer, ix(args(), accounts().slice(0, 6)));
    await c.reject("eight accounts", payer, ix(args(), [...accounts(), r(SYSTEM)]));
    await c.reject(MANY, payer, ix(args(), many()), MANY_WHY);
    await c.reject("no instruction data", payer, ix(Buffer.alloc(0)));
    await c.reject("a name cut short", payer, ix(b.cat(b.u32(10), Buffer.from("abc"))));
    await c.reject("no decimals", payer, ix(b.cat(str("Name"), str("SYM"), str("u"))));
    await c.reject("strings longer than the metadata buffer", payer, ix(args("N".repeat(30), "S".repeat(10), "u".repeat(203))));
    const unsignedMint = (await c.signer(502)).address;
    await c.reject("a mint that did not sign", payer, ix(args(), accounts(w(unsignedMint), r(payer.address), await metadataPda(c, unsignedMint))));
    const stranger = (await c.signer(503)).address;
    await c.reject("a mint authority that did not sign", payer, ix(args(), accounts(w(mint), r(stranger))));
    await c.reject("a name longer than Metaplex allows", payer, ix(args("N".repeat(40))));
    await c.edge("strings that fill the metadata buffer, decimals 0, extra bytes", payer, ix(b.cat(args("N".repeat(32), "S".repeat(10), "u".repeat(200), 0), b.u64(1))));
    await c.reject("an existing mint", payer, ix(args()));
  },

  async "transfer-tokens"(c) {
    const payer = await c.signer(500, 10n * SOL);
    const mint = await c.signer(501);
    const ix = (data: Buffer, accounts: Meta[]): Instruction => c.ix(data, accounts);
    const createAccounts = (m: Meta = w(mint)): Meta[] => [m, r(payer.address), w(payer), r(SYSTEM), r(TOKEN)];
    await c.reject("no instruction data", payer, ix(Buffer.alloc(0), createAccounts()));
    await c.reject("unknown tag 3", payer, ix(b.cat(b.u8(3), b.u8(6)), createAccounts()));
    await c.reject("create with four accounts", payer, ix(b.cat(b.u8(0), b.u8(6)), createAccounts().slice(0, 4)));
    await c.reject(MANY, payer, ix(b.cat(b.u8(0), b.u8(6)), many()), MANY_WHY);
    await c.reject("create without decimals", payer, ix(b.u8(0), createAccounts()));
    const unsigned = (await c.signer(502)).address;
    await c.reject("create a mint that did not sign", payer, ix(b.cat(b.u8(0), b.u8(6)), createAccounts(w(unsigned))));
    await c.edge("create (extra data bytes)", payer, ix(b.cat(b.u8(0), b.u8(6), b.u64(1)), createAccounts()));
    await c.reject("create an existing mint", payer, ix(b.cat(b.u8(0), b.u8(6)), createAccounts()));
    const wallet = (await c.signer(503)).address;
    const ata = await c.ata(wallet, mint.address);
    const mintAccounts = (authority: KeyPairSigner | Address = payer): Meta[] => [w(mint.address), w(ata), r(authority), w(payer), r(wallet), r(SYSTEM), r(TOKEN), r(ATA_PROGRAM)];
    await c.reject("mint with seven accounts", payer, ix(b.cat(b.u8(1), b.u64(5)), mintAccounts().slice(0, 7)));
    await c.reject("mint with a short amount", payer, ix(b.cat(b.u8(1), b.u32(5)), mintAccounts()));
    const stranger = await c.signer(504, SOL);
    await c.reject("mint signed by another wallet", payer, ix(b.cat(b.u8(1), b.u64(5)), mintAccounts(stranger)));
    await c.reject("mint with an authority that did not sign", payer, ix(b.cat(b.u8(1), b.u64(5)), mintAccounts(stranger.address)));
    await c.edge("mint (creates the account; extra data bytes)", payer, ix(b.cat(b.u8(1), b.u64(500), b.u64(9)), mintAccounts()));
    const dest = (await c.signer(505)).address;
    const destAta = await c.ata(dest, mint.address);
    const transferAccounts = (authority: KeyPairSigner): Meta[] => [r(mint.address), w(ata), w(destAta), r(authority), r(dest), w(payer), r(SYSTEM), r(TOKEN), r(ATA_PROGRAM)];
    const owner = await c.signer(503, SOL);
    await c.reject("transfer with eight accounts", payer, ix(b.cat(b.u8(2), b.u64(1)), transferAccounts(owner).slice(0, 8)));
    await c.reject("transfer with a short amount", payer, ix(b.cat(b.u8(2), b.u32(1)), transferAccounts(owner)));
    await c.reject("transfer of more than the balance", payer, ix(b.cat(b.u8(2), b.u64(501)), transferAccounts(owner)));
    await c.reject("transfer signed by another wallet", payer, ix(b.cat(b.u8(2), b.u64(1)), transferAccounts(stranger)));
    await c.edge("transfer (creates the account)", payer, ix(b.cat(b.u8(2), b.u64(100)), transferAccounts(owner)));
    await c.reject("transfer to an account of another mint", payer, ix(b.cat(b.u8(2), b.u64(1)), [r(mint.address), w(ata), w(await c.ata(dest, (await c.signer(506)).address)), r(owner), r(dest), w(payer), r(SYSTEM), r(TOKEN), r(ATA_PROGRAM)]));
  },
};
