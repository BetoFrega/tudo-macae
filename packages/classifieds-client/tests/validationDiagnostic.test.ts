import { expect, test } from "vitest";
import { z } from "zod";
import { validationDiagnostic } from "../validationDiagnostic";

test("a Zod refusal names each failing key path and issue code without the values", () => {
  const refusal = z.object({ contacts: z.array(z.object({ number: z.string().regex(/^\d{10,11}$/u) })), notes: z.record(z.string(), z.number()) })
    .safeParse({ contacts: [{ number: "Ana 2299" }], notes: { "Ana Souza": "x" } }).error!;
  const diagnostic = validationDiagnostic(refusal);
  expect(diagnostic).toEqual({ cause: "ZodError", issues: [{ code: "invalid_format", path: "contacts.0.number" }, { code: "invalid_type", path: "notes.*" }] });
  expect(JSON.stringify(diagnostic)).not.toMatch(/Ana/u);
});

test("a thrown TypeError keeps its code frames and leaves its message out", () => {
  const error = new TypeError("Contato Ana 22999999999 inválido.");
  error.stack = [
    "TypeError: Contato Ana 22999999999 inválido.",
    "    at command (file:///bundle/index.js:120:11)",
    "    at async Object.transact (index.js:340:7)",
    "    at index.js:500:3",
  ].join("\n");
  const diagnostic = validationDiagnostic(error);
  expect(diagnostic).toEqual({ cause: "TypeError", frames: ["command index.js:120:11", "async Object.transact index.js:340:7", "index.js:500:3"] });
  expect(JSON.stringify(diagnostic)).not.toMatch(/Ana|2299/u);
});

test("a RangeError is named as such", () => {
  expect(validationDiagnostic(new RangeError("x"))).toMatchObject({ cause: "RangeError" });
});
