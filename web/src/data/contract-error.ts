/** A file broke contract 01 (`contracts/`): wrong shape, dtype, length, key or value. */
export class ContractError extends Error {
  override readonly name = "ContractError";
}
