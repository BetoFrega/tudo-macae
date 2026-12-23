/** Bounded codes for a failed notice; the message is left out because a provider may quote the address in it. */
export function noticeCause(errors: unknown[]) {
  const codes = errors.map(error => (error instanceof Error && error.name !== "Error" ? error.name : "send_failed"));
  return [...new Set(codes)].sort().join(",");
}
