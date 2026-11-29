// tokens/transfer-tokens, written as its Pinocchio version (official/program-examples tokens/transfer-tokens/pinocchio):
// the same instruction data (0 + decimals / 1 + u64 / 2 + u64), accounts by position, CPIs, log lines and failures,
// and no other check. Not a way to write a program: it is a measure of the compiler on the Pinocchio program's
// behaviour.
import { type FixedVec, type Pubkey, type RemainingAccounts, type u8, MINT_SIZE, ProgramError, fixedVec, instructionData, invokeInstruction, log, pubkey, remainingAccounts, rentExempt, require, u32, u64 } from "typesol";

export const NATIVE_ACCOUNT_WRITES = true;
export const PANIC_ON_OVERFLOW = true;
export const PROGRAM_ERROR_LOG_PREFIX = null;

const SYSTEM = pubkey("11111111111111111111111111111111");
const TOKEN = pubkey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA = pubkey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

interface Meta {
  pubkey: Pubkey;
  isSigner: boolean;
  isWritable: boolean;
}

/** @fallback */
export function entry(): void {
  const data = instructionData();
  require(data.length >= 1n, ProgramError.InvalidInstructionData);
  const tag = data.readU8(0n);
  const rest = remainingAccounts();
  if (tag === 0n) {
    log("Instruction: CreateToken");
    require(rest.length === 5n, ProgramError.NotEnoughAccountKeys);
    require(data.length >= 2n, ProgramError.InvalidInstructionData);
    const mint = rest.get(0n);
    const authority = rest.get(1n).key;
    const lamports = rentExempt(MINT_SIZE);
    log("Creating mint account");
    const createMetas: FixedVec<Meta, 2> = fixedVec([
      { pubkey: rest.get(2n).key, isSigner: true, isWritable: true },
      { pubkey: mint.key, isSigner: true, isWritable: true },
    ]);
    const create: FixedVec<u8, 52> = fixedVec([]);
    create.pushLE(u32(0n));
    create.pushLE(lamports);
    create.pushLE(u64(MINT_SIZE));
    create.pushKey(TOKEN);
    invokeInstruction(SYSTEM, createMetas, create, rest.slice(0n, 3n));
    log("Initializing mint account");
    const initMetas: FixedVec<Meta, 1> = fixedVec([{ pubkey: mint.key, isSigner: false, isWritable: true }]);
    const init: FixedVec<u8, 67> = fixedVec([20n, data.readU8(1n)]);
    init.pushKey(authority);
    init.pushLE<u8>(1n);
    init.pushKey(authority);
    invokeInstruction(TOKEN, initMetas, init, rest.slice(0n, 1n));
    log("Mint created successfully");
    return;
  }
  if (tag === 1n) {
    log("Instruction: MintTokens");
    require(rest.length === 8n, ProgramError.NotEnoughAccountKeys);
    require(data.length >= 9n, ProgramError.InvalidInstructionData);
    const mint = rest.get(0n).key;
    const account = rest.get(1n).key;
    log("Creating associated token account if needed");
    createIdempotent(rest, 7n, rest.get(3n).key, account, rest.get(4n).key, mint, rest.get(5n).key, rest.get(6n).key);
    log("Minting tokens");
    const metas: FixedVec<Meta, 3> = fixedVec([
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: rest.get(2n).key, isSigner: true, isWritable: false },
    ]);
    const ix: FixedVec<u8, 9> = fixedVec([7n]);
    ix.pushLE(data.readU64(1n));
    invokeInstruction(TOKEN, metas, ix, rest.slice(0n, 3n));
    log("Tokens minted successfully");
    return;
  }
  if (tag === 2n) {
    log("Instruction: TransferTokens");
    require(rest.length === 9n, ProgramError.NotEnoughAccountKeys);
    require(data.length >= 9n, ProgramError.InvalidInstructionData);
    const destination = rest.get(2n).key;
    log("Creating recipient associated token account if needed");
    createIdempotent(rest, 8n, rest.get(5n).key, destination, rest.get(4n).key, rest.get(0n).key, rest.get(6n).key, rest.get(7n).key);
    log("Transferring tokens");
    const metas: FixedVec<Meta, 3> = fixedVec([
      { pubkey: rest.get(1n).key, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: rest.get(3n).key, isSigner: true, isWritable: false },
    ]);
    const ix: FixedVec<u8, 9> = fixedVec([3n]);
    ix.pushLE(data.readU64(1n));
    invokeInstruction(TOKEN, metas, ix, rest.slice(1n, 4n));
    log("Tokens transferred successfully");
    return;
  }
  require(false, ProgramError.InvalidInstructionData);
}

/** The associated token account program's CreateIdempotent, as pinocchio-associated-token-account builds it; the
 * first `infos` accounts are handed to the runtime (those it needs among them). */
function createIdempotent(rest: RemainingAccounts, infos: u64, funding: Pubkey, account: Pubkey, wallet: Pubkey, mint: Pubkey, system: Pubkey, token: Pubkey): void {
  const metas: FixedVec<Meta, 6> = fixedVec([
    { pubkey: funding, isSigner: true, isWritable: true },
    { pubkey: account, isSigner: false, isWritable: true },
    { pubkey: wallet, isSigner: false, isWritable: false },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: system, isSigner: false, isWritable: false },
    { pubkey: token, isSigner: false, isWritable: false },
  ]);
  const ix: FixedVec<u8, 1> = fixedVec([1n]);
  invokeInstruction(ATA, metas, ix, rest.slice(0n, infos));
}
