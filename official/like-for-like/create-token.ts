// tokens/create-token, written as its Pinocchio version (official/program-examples tokens/create-token/pinocchio):
// the same instruction data (Borsh name, symbol, uri, decimals; no tag), accounts by position, CPIs, log lines and
// failures, and no other check. Not a way to write a program: it is a measure of the compiler on the Pinocchio
// program's behaviour.
import { type FixedVec, type InstructionBytes, type Pubkey, type u8, MINT_SIZE, ProgramError, fixedVec, instructionData, invokeInstruction, log, pubkey, remainingAccounts, rentExempt, require, u16, u32, u64 } from "typesol";

export const NATIVE_ACCOUNT_WRITES = true;
export const PANIC_ON_OVERFLOW = true;
export const PROGRAM_ERROR_LOG_PREFIX = null;

const SYSTEM = pubkey("11111111111111111111111111111111");
const TOKEN = pubkey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const METADATA = pubkey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
/** The CreateMetadataAccountV3 data's room: 1 + (4 + 32) + (4 + 10) + (4 + 200) + 2 + 3 + 1 + 1. */
const METADATA_DATA_MAX = 262n;

interface Meta {
  pubkey: Pubkey;
  isSigner: boolean;
  isWritable: boolean;
}

/** The end of the Borsh string at `at` (read_borsh_string): InvalidInstructionData when it does not fit. */
function stringEnd(data: InstructionBytes, at: u64): u64 {
  require(data.length >= 4n && at <= data.length - 4n, ProgramError.InvalidInstructionData);
  const end = at + 4n + u64(data.readU32(at));
  require(end <= data.length, ProgramError.InvalidInstructionData);
  return end;
}

/** @fallback */
export function entry(): void {
  log("Instruction: CreateToken");
  const rest = remainingAccounts();
  require(rest.length === 7n, ProgramError.NotEnoughAccountKeys);
  const data = instructionData();
  const nameEnd = stringEnd(data, 0n);
  const symbolEnd = stringEnd(data, nameEnd);
  const uriEnd = stringEnd(data, symbolEnd);
  require(uriEnd < data.length, ProgramError.InvalidInstructionData);
  const decimals = data.readU8(uriEnd);
  const mint = rest.get(0n).key;
  const authority = rest.get(1n).key;
  const payer = rest.get(3n).key;
  const lamports = rentExempt(MINT_SIZE);
  log("Creating mint account");
  const createMetas: FixedVec<Meta, 2> = fixedVec([
    { pubkey: payer, isSigner: true, isWritable: true },
    { pubkey: mint, isSigner: true, isWritable: true },
  ]);
  const create: FixedVec<u8, 52> = fixedVec([]);
  create.pushLE(u32(0n));
  create.pushLE(lamports);
  create.pushLE(u64(MINT_SIZE));
  create.pushKey(TOKEN);
  invokeInstruction(SYSTEM, createMetas, create, rest.slice(0n, 4n));
  log("Initializing mint account");
  const initMetas: FixedVec<Meta, 1> = fixedVec([{ pubkey: mint, isSigner: false, isWritable: true }]);
  const init: FixedVec<u8, 67> = fixedVec([20n, decimals]);
  init.pushKey(authority);
  init.pushLE<u8>(1n);
  init.pushKey(authority);
  invokeInstruction(TOKEN, initMetas, init, rest.slice(0n, 1n));
  log("Creating metadata account");
  // [33] name symbol uri seller_fee creators collection uses is_mutable collection_details, in a 262-byte buffer.
  require(uriEnd + 8n <= METADATA_DATA_MAX, ProgramError.InvalidInstructionData);
  const meta: FixedVec<u8, 262> = fixedVec([33n]);
  meta.pushAll(data.slice(0n, uriEnd));
  meta.pushLE(u16(0n));
  meta.pushLE<u8>(0n);
  meta.pushLE<u8>(0n);
  meta.pushLE<u8>(0n);
  meta.pushLE<u8>(0n);
  meta.pushLE<u8>(0n);
  const metas: FixedVec<Meta, 6> = fixedVec([
    { pubkey: rest.get(2n).key, isSigner: false, isWritable: true },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: authority, isSigner: true, isWritable: false },
    { pubkey: payer, isSigner: true, isWritable: true },
    { pubkey: authority, isSigner: false, isWritable: false },
    { pubkey: rest.get(4n).key, isSigner: false, isWritable: false },
  ]);
  invokeInstruction(METADATA, metas, meta, rest.slice(0n, 5n));
  log("Token mint created successfully");
}
