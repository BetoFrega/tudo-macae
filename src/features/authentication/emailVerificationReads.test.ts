import { beforeEach, expect, test, vi } from "vitest";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import { AdvertiserProfileAccessError } from "@tudomacae/advertiser-identity/advertiserProfiles";
import { AdOperationError } from "@tudomacae/ads/operationError";
const reads = vi.hoisted(() => ({ user: vi.fn(), publications: vi.fn(), profiles: vi.fn(), ownership: vi.fn(), business: vi.fn(), contestOpen: vi.fn() }));
vi.mock("./actions/getCurrentUser", () => ({ getCurrentUser: reads.user }));
vi.mock("@/integrations/authentication/verification", () => ({ readEmailVerification: vi.fn() }));
vi.mock("@/integrations/ads/publication", () => ({ listPublications: reads.publications, readPublication: vi.fn() }));
vi.mock("@/integrations/ads/use-cases/verifyAdOwnershipUseCase", () => ({ verifyAdOwnershipUseCase: reads.ownership }));
vi.mock("@/packages/classifieds-api", async () => ({
  ...await vi.importActual("@tudomacae/advertiser-identity/advertiserProfiles"), getUserAdvertiserProfilesUseCase: reads.profiles, getBusinessUseCase: reads.business,
}));
vi.mock("@/features/business-claim/BusinessContestLink", () => ({ businessContestOpen: reads.contestOpen }));
import { readAccountReminder, verificationContinueUrl, verificationDestination } from "./emailVerificationReads";
beforeEach(() => {
  vi.resetAllMocks();
  reads.user.mockResolvedValue({ uid: "owner", emailVerified: true });
});
test.each([
  new ClassifiedsRequestError("forbidden", crypto.randomUUID()),
  new AdvertiserProfileAccessError("forbidden"),
  new AdOperationError("forbidden", "Unauthorized"),
])("revoked authorization removes the reminder without a false dependency failure", async (error) => {
  reads.publications.mockRejectedValueOnce(error);
  expect(await readAccountReminder()).toBeNull();
  expect(reads.profiles).not.toHaveBeenCalled();
});
test("a qualified dependency failure remains visible to the HTTP boundary", async () => {
  const failure = new ClassifiedsRequestError("unavailable", crypto.randomUUID());
  reads.publications.mockRejectedValueOnce(failure);
  await expect(readAccountReminder()).rejects.toBe(failure);
});
test("the reminder checks contacts from the same selected authority as its pending ad", async () => {
  reads.publications.mockResolvedValueOnce([{ advertiserProfileId: "profile" }]);
  reads.profiles.mockResolvedValueOnce([{ id: "profile", title: "Anunciante", contacts: [{ number: "22999999999" }] }]);
  expect(await readAccountReminder()).toMatchObject({ href: "/minha-conta/anuncios?filter=pending" });
  expect(reads.profiles).toHaveBeenCalledWith("owner");
});
test("verification returns to the editor of an owned Ad only", async () => {
  reads.ownership.mockResolvedValueOnce({ id: "ad-1", userId: "owner" });
  expect(await verificationDestination("owner", { ad: "ad-1" })).toBe("/anuncio/ad-1/editar");
  expect(reads.ownership).toHaveBeenCalledWith({ id: "ad-1", userId: "owner" });
  reads.ownership.mockRejectedValueOnce(new AdOperationError("forbidden", "Unauthorized"));
  expect(await verificationDestination("owner", { ad: "foreign-ad" })).toBe("/minha-conta/anuncios");
  expect(await verificationDestination("owner", { ad: "../ad-1" })).toBe("/minha-conta/anuncios");
  expect(reads.ownership).toHaveBeenCalledTimes(2);
});
test("verification returns to the claim page of an existing Business", async () => {
  const businessId = "AbCdEfGhIjKlMnOpQrSt";
  reads.business.mockImplementation(async ({ id }: { id: string }) => id === businessId ? { id, title: "Golden Tulip Macaé", isClaimable: true } : null);
  expect(await verificationDestination("owner", { claim: businessId })).toBe(`/negocio/${businessId}/golden-tulip-macae/reivindicar`);
  expect(await verificationDestination("owner", { claim: "BbCdEfGhIjKlMnOpQrSt" })).toBe("/minha-conta/anuncios");
});
test("the mailed link keeps only the continuation that resolved", () => {
  vi.stubEnv("PUBLIC_APP_ORIGIN", "https://www.tudomacae.com.br");
  const claim = verificationContinueUrl("/negocio/b/golden-tulip-macae/reivindicar", { claim: "b", ad: "a" });
  expect(claim).toBe("https://www.tudomacae.com.br/minha-conta/verificar-email?claim=b");
  expect(verificationContinueUrl("/minha-conta/anuncios", { claim: "b" })).toBe("https://www.tudomacae.com.br/minha-conta/verificar-email");
  vi.unstubAllEnvs();
});
test("a transferred Business continues to its claim page only while its contest is open", async () => {
  const businessId = "AbCdEfGhIjKlMnOpQrSt";
  reads.business.mockResolvedValue({ id: businessId, title: "Golden Tulip Macaé", isClaimable: false });
  reads.contestOpen.mockResolvedValueOnce(true);
  expect(await verificationDestination("owner", { claim: businessId })).toBe(`/negocio/${businessId}/golden-tulip-macae/reivindicar`);
  reads.contestOpen.mockResolvedValueOnce(false);
  expect(await verificationDestination("owner", { claim: businessId })).toBe("/minha-conta/anuncios");
});
test("a failed claim lookup falls back to the account instead of failing the verification", async () => {
  reads.business.mockRejectedValueOnce(new Error("Classifieds unavailable"));
  expect(await verificationDestination("owner", { claim: "AbCdEfGhIjKlMnOpQrSt" })).toBe("/minha-conta/anuncios");
});
test.each([
  ["ad-AbCdEfGhIjKlMnOpQrSt", "/denunciar?anuncio=AbCdEfGhIjKlMnOpQrSt"],
  ["ad-__legacy__", "/denunciar?anuncio=__legacy__"],
  ["business-negócio 1", "/denunciar?negocio=neg%C3%B3cio%201"],
  [`business-${"n".repeat(212)}`, `/denunciar?negocio=${"n".repeat(212)}`],
])("verification returns to the report form the person was filling: %s", async (report, path) => {
  vi.stubEnv("PUBLIC_APP_ORIGIN", "https://www.tudomacae.com.br");
  const destination = await verificationDestination("owner", { report });
  expect(destination).toBe(path);
  expect(new URL(verificationContinueUrl(destination, { report })!).searchParams.get("report")).toBe(report);
  for (const refused of ["blog-1", "business-__legacy__"]) expect(await verificationDestination("owner", { report: refused })).toBe("/minha-conta/anuncios");
  vi.unstubAllEnvs();
});
