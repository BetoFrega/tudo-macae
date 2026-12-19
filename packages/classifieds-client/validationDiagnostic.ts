import { z } from "zod";

const maxEntries = 5;
const identifier = /^[A-Za-z_$][\w$]{0,59}$/u;

/**
 * Where the API Worker rejected a request as invalid, without values or messages, which may carry
 * user input: Zod issue codes and key paths, or the code frames of a thrown TypeError or RangeError.
 */
export const validationDiagnosticSchema = z.strictObject({
  cause: z.enum(["ZodError", "TypeError", "RangeError"]),
  issues: z.array(z.strictObject({ code: z.string().max(40), path: z.string().max(400) })).max(maxEntries).optional(),
  frames: z.array(z.string().max(200)).max(maxEntries).optional(),
});
export type ValidationDiagnostic = z.infer<typeof validationDiagnosticSchema>;

/** The client's form of the server's `ValidationError`; callers that handle a `TypeError` keep handling it. */
export class ClassifiedsValidationError extends TypeError {
  constructor(message: string, readonly diagnostic: ValidationDiagnostic | undefined) {
    super(message);
  }
}

/** Keeps schema keys and indexes; a key outside identifier shape may be user input and becomes `*`. */
function keyPath(path: readonly PropertyKey[]) {
  return path.map(key => (typeof key === "number" || (typeof key === "string" && identifier.test(key)) ? String(key) : "*")).join(".");
}

/** Function name and file location of each V8 frame; the message line is skipped. */
function codeFrames(stack: string | undefined) {
  return (stack ?? "").split("\n").slice(1).flatMap((line) => {
    const match = line.match(/^\s*at (?:([\w$.<>[\] ]{1,80}) \()?(?:[^()]*\/)?([\w.-]{1,80}:\d+:\d+)\)?$/u);
    return match ? [match[1] ? `${match[1]} ${match[2]}` : match[2]!] : [];
  }).slice(0, maxEntries);
}

/** Built by the API Worker for each `ValidationError` it returns. */
export function validationDiagnostic(error: z.ZodError | TypeError | RangeError): ValidationDiagnostic {
  if (error instanceof z.ZodError) return { cause: "ZodError", issues: error.issues.slice(0, maxEntries).map(issue => ({ code: issue.code, path: keyPath(issue.path) })) };
  return { cause: error instanceof RangeError ? "RangeError" : "TypeError", frames: codeFrames(error.stack) };
}
