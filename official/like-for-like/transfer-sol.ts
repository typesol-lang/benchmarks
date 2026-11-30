// basics/transfer-sol, written as its Pinocchio version (official/program-examples basics/transfer-sol/pinocchio): the
// same instruction data (0 or 1 + u64), accounts by position, account changes and failures, and no other check. Not a
// way to write a program: it is a measure of the compiler on the Pinocchio program's behaviour.
import { type FixedVec, type Pubkey, type u8, ProgramError, fixedVec, instructionData, invokeInstruction, panic, pubkey, remainingAccounts, require, u32 } from "typesol";

export const NATIVE_ACCOUNT_WRITES = true;
export const PANIC_ON_OVERFLOW = true;
export const PROGRAM_ERROR_LOG_PREFIX = null;

const SYSTEM = pubkey("11111111111111111111111111111111");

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
    require(rest.length === 3n, ProgramError.NotEnoughAccountKeys);
    if (data.length < 9n) panic(null, "src/lib.rs:82:38");
    const payer = rest.get(0n);
    const metas: FixedVec<Meta, 2> = fixedVec([
      { pubkey: payer.key, isSigner: true, isWritable: true },
      { pubkey: rest.get(1n).key, isSigner: false, isWritable: true },
    ]);
    const ix: FixedVec<u8, 12> = fixedVec([]);
    ix.pushLE(u32(2n));
    ix.pushLE(data.readU64(1n));
    invokeInstruction(SYSTEM, metas, ix, rest.slice(0n, 2n));
    return;
  }
  if (tag === 1n) {
    require(rest.length === 2n, ProgramError.NotEnoughAccountKeys);
    const payer = rest.get(0n);
    const recipient = rest.get(1n);
    require(payer.isSigner, ProgramError.MissingRequiredSignature);
    if (data.length < 9n) panic(null, "src/lib.rs:100:38");
    const amount = data.readU64(1n);
    payer.lamports = payer.lamports - amount;
    recipient.lamports = recipient.lamports + amount;
    return;
  }
  require(false, ProgramError.InvalidInstructionData);
}
