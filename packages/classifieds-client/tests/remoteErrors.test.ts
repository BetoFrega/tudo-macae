import { expect, test } from "vitest";
import { BusinessClaimError, type BusinessClaimField, type BusinessClaimOutcome } from "@tudomacae/advertiser-identity/businessClaim";
import { createClassifiedsClient } from "../client";

function refusingClient(code: BusinessClaimOutcome, fieldErrors: Partial<Record<BusinessClaimField, string>>) {
  const body = { error: { message: "x", data: { classifieds: { name: "BusinessClaimError", code, details: { fieldErrors } } } } };
  const request: typeof fetch = async () => Response.json(body, { status: 400, headers: { "x-classifieds-protocol": "1" } });
  return createClassifiedsClient({ origin: "https://api.test", publicOrigin: "https://public.test", request });
}

test.each<[BusinessClaimOutcome, BusinessClaimField]>([["validation", "photos"], ["unavailable", "cnpj"], ["limit", "verification"]])("rebuilds a %s claim error with a %s field message", async (outcome, field) => {
  const error = await refusingClient(outcome, { [field]: "mensagem" }).write("claims.submit", {}).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(BusinessClaimError);
  expect(error).toMatchObject({ outcome, fieldErrors: { [field]: "mensagem" } });
});

test("rebuilds a claim error that carries no field messages", async () => {
  const error = await refusingClient("conflict", {}).write("claims.submit", {}).catch((caught: unknown) => caught);
  expect(error).toMatchObject({ outcome: "conflict", fieldErrors: {} });
});

test("rebuilds the refusal of an owner contesting their own Business", async () => {
  const error = await refusingClient("owner", {}).write("claims.submit", {}).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(BusinessClaimError);
  expect(error).toMatchObject({ outcome: "owner", message: "Esta página já é administrada pela sua conta." });
});
