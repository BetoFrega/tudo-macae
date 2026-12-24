import { beforeEach, expect, test, vi } from "vitest";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import { ClassifiedsValidationError } from "@tudomacae/classifieds-client/validationDiagnostic";
import { AdOperationError } from "@tudomacae/ads/operationError";
import { personalProfileExistsMessage } from "@tudomacae/ads/publicationDrafts";
import { readPublication, savePublicationProfile as persistProfile } from "@/integrations/ads/publication";
import { savePublicationProfile } from "./publication";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: vi.fn(async () => ({ uid: "owner" })) }));
vi.mock("../../../integrations/ads/pendingPublicationTransitions", () => ({ pendingPublicationTransitions: {} }));
vi.mock("@/integrations/ads/publication", async () => {
  const { publicationProfileInput } = await import("@tudomacae/ads/validation");
  return {
    publicationProfileInput,
    savePublicationProfile: vi.fn(async () => "profile"),
    readPublication: vi.fn(async () => ({ categoryId: "bikes", subcategoryId: "used" })),
  };
});

const input = { publicationId: "publication-1", title: "Ana", contacts: [{ number: "22999999999", isWhatsapp: true }], identityType: "personal" as const, declareActivityArea: true };
let lines: Record<string, unknown>[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  lines = [];
  vi.spyOn(console, "error").mockImplementation((line: string) => {
    lines.push(JSON.parse(line) as Record<string, unknown>);
  });
});

test("a Classifieds failure after the profile is written is logged with its stage and request id", async () => {
  vi.mocked(readPublication).mockRejectedValueOnce(new ClassifiedsRequestError("unavailable", "request-1"));
  const result = await savePublicationProfile(input);
  expect(result).toMatchObject({ success: false, error: expect.stringMatching(/^Não foi possível concluir esta etapa\. Tente novamente\. Código: [\da-f-]{36}$/u) });
  expect(lines).toEqual([expect.objectContaining({
    event: "ads.pending_publication.mutation_failed", operation: "save_profile", stage: "after_write",
    requestId: "request-1", code: "unavailable", serverReportedFailure: false,
    operationId: (result as { error: string }).error.split("Código: ")[1],
  })]);
});

test("a failed profile write is logged at the write stage", async () => {
  vi.mocked(persistProfile).mockRejectedValueOnce(new ClassifiedsRequestError("incompatible", "request-2", true));
  await savePublicationProfile(input);
  expect(lines).toEqual([expect.objectContaining({ stage: "write", requestId: "request-2", code: "incompatible", serverReportedFailure: true })]);
});

test("a write the API Worker rejects as invalid is logged with where it failed", async () => {
  const diagnostic = { cause: "TypeError" as const, frames: ["command index.js:120:11"] };
  vi.mocked(persistProfile).mockRejectedValueOnce(new ClassifiedsValidationError("Não foi possível concluir a operação de Classificados.", diagnostic));
  await savePublicationProfile(input);
  expect(lines).toEqual([expect.objectContaining({ stage: "write", cause: "TypeError", validation: diagnostic })]);
});

test("a domain refusal keeps its message and logs nothing", async () => {
  vi.mocked(persistProfile).mockRejectedValueOnce(new AdOperationError("conflict", personalProfileExistsMessage));
  await expect(savePublicationProfile(input)).resolves.toEqual({ success: false, error: personalProfileExistsMessage });
  expect(lines).toEqual([]);
});
