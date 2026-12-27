/** Milliseconds from a clock that all threads of this computer share. */
export function clockMs(): number {
  return Number(process.hrtime.bigint()) / 1e6;
}
