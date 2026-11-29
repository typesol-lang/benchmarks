// basics/favorites, written as its Pinocchio version (official/program-examples basics/favorites/pinocchio): the same
// instruction data (1 + bump + an 80-byte record), accounts by position, account bytes and failures, and no other
// check. Not a way to write a program: it is a measure of the compiler on the Pinocchio program's behaviour.
// Instruction 2 (get_pda) is not ported: it logs the account's strings, which TypeSOL cannot turn into log text; this
// program refuses it (InvalidInstructionData). It is not part of the comparison.
import { type FixedVec, type Pubkey, type u8, type u128, ProgramError, createProgramAddress, fixedVec, instructionData, invokeInstruction, panic, programId, pubkey, remainingAccounts, rentExempt, require, storeBorsh, u32, u64 } from "typesol";

export const NATIVE_ACCOUNT_WRITES = true;
export const PANIC_ON_OVERFLOW = true;
export const PROGRAM_ERROR_LOG_PREFIX = null;

const SYSTEM = pubkey("11111111111111111111111111111111");
const LEN = 80n;

interface Meta {
  pubkey: Pubkey;
  isSigner: boolean;
  isWritable: boolean;
}

/** The 80 record bytes (number, color, four hobbies), copied as they are. */
export interface Favorites80 {
  a: u128;
  b: u128;
  c: u128;
  d: u128;
  e: u128;
}

/** @fallback */
export function entry(): void {
  const data = instructionData();
  // split_first().unwrap()
  if (data.length < 1n) panic(null, "src/processor.rs:13:65");
  if (data.readU8(0n) !== 1n) require(false, ProgramError.InvalidInstructionData);
  const rest = remainingAccounts();
  require(rest.length === 3n, ProgramError.NotEnoughAccountKeys);
  const user = rest.get(0n);
  const favorite = rest.get(1n);
  if (data.length < 2n) panic(null, "src/instructions/create_pda.rs:15:16");
  const bump = data.readU8(1n);
  const pda = createProgramAddress(["favorite", user.key, bump], programId());
  require(pda !== null, ProgramError.InvalidSeeds);
  require(favorite.key === pda, ProgramError.IncorrectProgramId);
  require(favorite.dataLen === 0n, ProgramError.AccountAlreadyInitialized);
  const lamports = rentExempt(LEN);
  const metas: FixedVec<Meta, 2> = fixedVec([
    { pubkey: user.key, isSigner: true, isWritable: true },
    { pubkey: favorite.key, isSigner: true, isWritable: true },
  ]);
  const ix: FixedVec<u8, 52> = fixedVec([]);
  ix.pushLE(u32(0n));
  ix.pushLE(lamports);
  ix.pushLE(u64(LEN));
  ix.pushKey(programId());
  invokeInstruction(SYSTEM, metas, ix, rest.slice(0n, 2n), ["favorite", user.key, bump]);
  // copy_from_slice: the record must be exactly the account's 80 bytes.
  if (data.length - 2n !== LEN) panic(null, "src/instructions/create_pda.rs:35:30");
  storeBorsh<Favorites80>(favorite, { a: data.readU128(2n), b: data.readU128(18n), c: data.readU128(34n), d: data.readU128(50n), e: data.readU128(66n) });
}
