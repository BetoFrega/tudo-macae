import { expect, test } from "vitest";
import { BusinessClaimError, type BusinessClaimField, type BusinessClaimOutcome } from "@tudomacae/advertiser-identity/businessClaim";
import { createClassifiedsClient } from "../client";
import { ClassifiedsValidationError } from "../validationDiagnostic";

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

test("rebuilds a validation refusal as a TypeError that carries the server's diagnostic", async () => {
  const diagnostic = { cause: "ZodError", issues: [{ code: "too_small", path: "contacts" }] };
  const body = { error: { message: "Não foi possível concluir a operação de Classificados.", data: { classifieds: { name: "ValidationError", details: { diagnostic } } } } };
  const request: typeof fetch = async () => Response.json(body, { status: 400, headers: { "x-classifieds-protocol": "1" } });
  const error = await createClassifiedsClient({ origin: "https://api.test", publicOrigin: "https://public.test", request }).write("publications.profile", {}).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(TypeError);
  expect(error).toBeInstanceOf(ClassifiedsValidationError);
  expect(error).toMatchObject({ diagnostic });
});

test("rebuilds the refusal of a hide while the release is off", async () => {
  const body = { error: { message: "x", data: { classifieds: { name: "ModerationError", code: "unavailable", details: {} } } } };
  const request: typeof fetch = async () => Response.json(body, { status: 409, headers: { "x-classifieds-protocol": "1" } });
  const client = createClassifiedsClient({ origin: "https://api.test", publicOrigin: "https://public.test", request });
  await expect(client.write("moderation.hide", {})).rejects.toMatchObject({ name: "ModerationError", code: "unavailable" });
});
