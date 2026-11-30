// basics/pda-rent-payer, written as its Pinocchio version (official/program-examples basics/pda-rent-payer/pinocchio):
// the same instruction data (0 + bump + u64 / 1 + bump), accounts by position, account changes and failures, and no
// other check. Not a way to write a program: it is a measure of the compiler on the Pinocchio program's behaviour.
import { type FixedVec, type Pubkey, type u8, ProgramError, createProgramAddress, fixedVec, instructionData, invokeInstruction, panic, programId, pubkey, remainingAccounts, rentExempt, require, u32, u64 } from "typesol";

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
    const vault = rest.get(0n);
    const payer = rest.get(1n);
    if (data.length < 2n) panic(null, "src/instructions/init_rent_vault.rs:21:16");
    const bump = data.readU8(1n);
    const pda = createProgramAddress(["rent_vault", bump], programId());
    require(pda !== null, ProgramError.InvalidSeeds);
    // assert!
    if (vault.key !== pda) panic(null, "src/instructions/init_rent_vault.rs:26:5");
    if (data.length < 10n) panic(null, "src/instructions/init_rent_vault.rs:31:26");
    const lamports = rentExempt(0n) + data.readU64(2n);
    const metas: FixedVec<Meta, 2> = fixedVec([
      { pubkey: payer.key, isSigner: true, isWritable: true },
      { pubkey: vault.key, isSigner: true, isWritable: true },
    ]);
    const ix: FixedVec<u8, 52> = fixedVec([]);
    ix.pushLE(u32(0n));
    ix.pushLE(lamports);
    ix.pushLE(u64(0n));
    ix.pushKey(programId());
    invokeInstruction(SYSTEM, metas, ix, rest.slice(0n, 2n), ["rent_vault", bump]);
    return;
  }
  if (tag === 1n) {
    require(rest.length === 3n, ProgramError.NotEnoughAccountKeys);
    const fresh = rest.get(0n);
    const vault = rest.get(1n);
    if (data.length < 2n) panic(null, "src/instructions/create_new_account.rs:18:16");
    const pda = createProgramAddress(["rent_vault", data.readU8(1n)], programId());
    require(pda !== null, ProgramError.InvalidSeeds);
    if (vault.key !== pda) panic(null, "src/instructions/create_new_account.rs:23:5");
    const rent = rentExempt(0n);
    vault.lamports = vault.lamports - rent;
    fresh.lamports = fresh.lamports + rent;
    return;
  }
  require(false, ProgramError.InvalidInstructionData);
}
