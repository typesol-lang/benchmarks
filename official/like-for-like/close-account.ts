// basics/close-account, written as its Pinocchio version (official/program-examples basics/close-account/pinocchio):
// the same instruction data (0 + bump + a 16-byte name / 1), accounts by position, account bytes and failures, and no
// other check. Not a way to write a program: it is a measure of the compiler on the Pinocchio program's behaviour.
import { type FixedVec, type Pubkey, type u8, type u128, ProgramError, assignOwner, findProgramAddress, fixedVec, instructionData, invokeInstruction, panic, programId, pubkey, remainingAccounts, rentExempt, require, resizeAccount, storeBorsh, u32, u64 } from "typesol";

export const NATIVE_ACCOUNT_WRITES = true;
export const PANIC_ON_OVERFLOW = true;
export const PROGRAM_ERROR_LOG_PREFIX = null;

const SYSTEM = pubkey("11111111111111111111111111111111");
const LEN = 16n;

interface Meta {
  pubkey: Pubkey;
  isSigner: boolean;
  isWritable: boolean;
}

/** The 16 name bytes, copied as they are. */
export interface Name16 {
  name: u128;
}

/** @fallback */
export function entry(): void {
  const data = instructionData();
  require(data.length >= 1n, ProgramError.InvalidInstructionData);
  const tag = data.readU8(0n);
  const rest = remainingAccounts();
  if (tag === 0n) {
    require(rest.length === 3n, ProgramError.NotEnoughAccountKeys);
    const lamports = rentExempt(LEN);
    if (data.length < 2n) panic(null, "src/lib.rs:123:22");
    const target = rest.get(0n);
    const payer = rest.get(1n);
    const metas: FixedVec<Meta, 2> = fixedVec([
      { pubkey: payer.key, isSigner: true, isWritable: true },
      { pubkey: target.key, isSigner: true, isWritable: true },
    ]);
    const ix: FixedVec<u8, 52> = fixedVec([]);
    ix.pushLE(u32(0n));
    ix.pushLE(lamports);
    ix.pushLE(u64(LEN));
    ix.pushKey(programId());
    invokeInstruction(SYSTEM, metas, ix, rest.slice(0n, 2n), ["USER", payer.key, data.readU8(1n)]);
    // copy_from_slice: the name must be exactly the account's 16 bytes.
    if (data.length - 2n !== LEN) panic(null, "src/lib.rs:139:23");
    storeBorsh<Name16>(target, { name: data.readU128(2n) });
    return;
  }
  if (tag === 1n) {
    require(rest.length === 3n, ProgramError.NotEnoughAccountKeys);
    const target = rest.get(0n);
    const payer = rest.get(1n);
    require(payer.isSigner, ProgramError.MissingRequiredSignature);
    require(target.key === findProgramAddress(["USER", payer.key], programId()), ProgramError.IncorrectProgramId);
    const diff = target.lamports - rentExempt(0n);
    target.lamports = target.lamports - diff;
    payer.lamports = payer.lamports + diff;
    resizeAccount(target, 0n);
    assignOwner(target, rest.get(2n).key);
    return;
  }
  require(false, ProgramError.InvalidInstructionData);
}
