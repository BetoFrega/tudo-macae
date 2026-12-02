import { expect, test } from "vitest";
import { BusinessClaimError, type BusinessClaimField, type BusinessClaimOutcome } from "@tudomacae/advertiser-identity/businessClaim";
import { remoteClassifiedsError } from "../lib/remoteErrors";

const failure = (code: string, fieldErrors: Record<string, string>) => ({
  error: { message: "x", data: { classifieds: { name: "BusinessClaimError", code, details: { fieldErrors } } } },
});

test.each<[BusinessClaimOutcome, BusinessClaimField]>([["validation", "photos"], ["unavailable", "cnpj"], ["limit", "verification"]])("rebuilds a %s claim error with a %s field message", (outcome, field) => {
  const error = remoteClassifiedsError(failure(outcome, { [field]: "mensagem" }));
  expect(error).toBeInstanceOf(BusinessClaimError);
  expect(error).toMatchObject({ outcome, fieldErrors: { [field]: "mensagem" } });
});

test("rebuilds a claim error that carries no field messages", () => {
  expect(remoteClassifiedsError(failure("conflict", {}))).toMatchObject({ outcome: "conflict", fieldErrors: {} });
});
