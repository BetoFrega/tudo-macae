const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;

/** Keeps the caller's request or operation ID only when it is a UUID, so no free text reaches the logs. */
export function uuidOrNew(suppliedId: string | null): string {
  return suppliedId && uuidPattern.test(suppliedId) ? suppliedId : crypto.randomUUID();
}

export function failureCategory(error: unknown) {
  if (error instanceof TypeError) return "type_error";
  return error instanceof SyntaxError ? "syntax_error" : "unexpected";
}
