// basics/account-data, written as its Pinocchio version (official/program-examples basics/account-data/pinocchio): the
// same instruction data (0 + a 51-byte record), accounts by position, account bytes and failures, and no other check.
// Not a way to write a program: it is a measure of the compiler on the Pinocchio program's behaviour (see README).
import { type FixedVec, type Pubkey, type u8, type u16, type u128, ProgramError, fixedVec, instructionData, invokeInstruction, panic, programId, pubkey, remainingAccounts, rentExempt, require, storeBorsh, u32, u64 } from "typesol";

export const NATIVE_ACCOUNT_WRITES = true;
export const PANIC_ON_OVERFLOW = true;
export const PROGRAM_ERROR_LOG_PREFIX = null;

const SYSTEM = pubkey("11111111111111111111111111111111");
const LEN = 51n;

interface Meta {
  pubkey: Pubkey;
  isSigner: boolean;
  isWritable: boolean;
}

/** The 51 record bytes, copied as they are. */
export interface Record51 {
  a: u128;
  b: u128;
  c: u128;
  d: u16;
  e: u8;
}

/** @fallback */
export function entry(): void {
  const data = instructionData();
  require(data.length >= 1n && data.readU8(0n) === 0n, ProgramError.InvalidInstructionData);
  const rest = remainingAccounts();
  require(rest.length === 3n, ProgramError.NotEnoughAccountKeys);
  const addressInfo = rest.get(0n);
  const payer = rest.get(1n);
  require(payer.isSigner, ProgramError.InvalidAccountOwner);
  require(addressInfo.lamports === 0n, ProgramError.InvalidAccountData);
  require(rest.get(2n).key === SYSTEM, ProgramError.InvalidAccountData);
  require(data.length - 1n >= LEN, ProgramError.InvalidInstructionData);
  const lamports = rentExempt(LEN);
  const metas: FixedVec<Meta, 2> = fixedVec([
    { pubkey: payer.key, isSigner: true, isWritable: true },
    { pubkey: addressInfo.key, isSigner: true, isWritable: true },
  ]);
  const ix: FixedVec<u8, 52> = fixedVec([]);
  ix.pushLE(u32(0n));
  ix.pushLE(lamports);
  ix.pushLE(u64(LEN));
  ix.pushKey(programId());
  invokeInstruction(SYSTEM, metas, ix, rest.slice(0n, 2n));
  // copy_from_slice: the record must be exactly the account's 51 bytes.
  if (data.length - 1n !== LEN) panic(null, "src/lib.rs:71:23");
  storeBorsh<Record51>(addressInfo, { a: data.readU128(1n), b: data.readU128(17n), c: data.readU128(33n), d: data.readU16(49n), e: data.readU8(51n) });
}
