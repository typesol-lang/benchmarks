// basics/program-derived-addresses, written as its Pinocchio version (official/program-examples
// basics/program-derived-addresses/pinocchio): the same instruction data (0 + u32 + bump / 1), accounts by position,
// account bytes and failures, and no other check. Not a way to write a program: it is a measure of the compiler on the
// Pinocchio program's behaviour.
import { type FixedVec, type Pubkey, type u8, ProgramError, fixedVec, instructionData, invokeInstruction, panic, programId, pubkey, readData, remainingAccounts, rentExempt, require, storeBorsh, u32, u64 } from "typesol";

export const NATIVE_ACCOUNT_WRITES = true;
export const PANIC_ON_OVERFLOW = true;
export const PROGRAM_ERROR_LOG_PREFIX = null;

const SYSTEM = pubkey("11111111111111111111111111111111");

interface Meta {
  pubkey: Pubkey;
  isSigner: boolean;
  isWritable: boolean;
}

export interface PageVisits {
  pageVisits: u32;
}

/** @fallback */
export function entry(): void {
  const data = instructionData();
  require(data.length >= 1n, ProgramError.InvalidInstructionData);
  const tag = data.readU8(0n);
  const rest = remainingAccounts();
  if (tag === 0n) {
    require(rest.length === 4n, ProgramError.NotEnoughAccountKeys);
    const lamports = rentExempt(5n);
    if (data.length < 6n) panic(null, "src/instructions/create.rs:24:23");
    const pageVisits = rest.get(0n);
    const metas: FixedVec<Meta, 2> = fixedVec([
      { pubkey: rest.get(2n).key, isSigner: true, isWritable: true },
      { pubkey: pageVisits.key, isSigner: true, isWritable: true },
    ]);
    const ix: FixedVec<u8, 52> = fixedVec([]);
    ix.pushLE(u32(0n));
    ix.pushLE(lamports);
    ix.pushLE(u64(5n));
    ix.pushKey(programId());
    invokeInstruction(SYSTEM, metas, ix, rest.slice(0n, 3n), ["page_visits", rest.get(1n).key, data.readU8(5n)]);
    return;
  }
  if (tag === 1n) {
    require(rest.length === 1n, ProgramError.NotEnoughAccountKeys);
    const page = rest.get(0n);
    // page_visits_bytes[0..4]
    if (page.dataLen < 4n) panic(null, "src/instructions/increment.rs:12:35");
    storeBorsh<PageVisits>(page, { pageVisits: readData<u32>(page, 0n) + 1n });
    return;
  }
  require(false, ProgramError.InvalidInstructionData);
}
