/** Cloudflare's `EMAIL.send` throws a plain `Error` and names the refusal in `code`, such as `E_DAILY_LIMIT_EXCEEDED`. */
function errorCause(error: unknown) {
  if (!(error instanceof Error)) return "send_failed";
  const code = "code" in error ? error.code : undefined;
  if (typeof code === "string" && /^E_[A-Z_]{1,60}$/u.test(code)) return code;
  return error.name === "Error" ? "send_failed" : error.name;
}

/** Bounded codes for a failed notice; the message is left out because a provider may quote the address in it. */
export function noticeCause(errors: unknown[]) {
  return [...new Set(errors.map(errorCause))].sort().join(",");
}
