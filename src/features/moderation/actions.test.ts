import { beforeEach, expect, test, vi } from "vitest";
import { ModerationError } from "@tudomacae/advertiser-identity/moderation";
import { clearHiddenPhotos, moderate, requestModerationReview } from "./actions";

const mocks = vi.hoisted(() => ({ user: vi.fn(), updateTag: vi.fn(), revalidatePath: vi.fn(), areas: vi.fn(),
  moderation: { hide: vi.fn(), restore: vi.fn(), keep: vi.fn(), clearPhotos: vi.fn(), requestReview: vi.fn() } }));
vi.mock("next/cache", () => ({ updateTag: mocks.updateTag, revalidatePath: mocks.revalidatePath }));
const refuse = vi.hoisted(() => (reason: string) => () => {
  throw new Error(reason);
});
vi.mock("next/navigation", () => ({ forbidden: refuse("forbidden"), unauthorized: refuse("unauthorized") }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers", () => ({ invalidateActivityAreaAdvertisers: mocks.areas }));
vi.mock("@/packages/classifieds-api/moderation", () => ({ moderation: mocks.moderation }));

const areas = [{ categoryId: "category", subcategoryId: "subcategory" }];
const input = { kind: "business", id: "oficina", rule: "misleading", withholdNotice: false, reason: "Golpe" };
beforeEach(() => vi.resetAllMocks());

test("hiding a Negócio refreshes every public page that lists it or its ads", async () => {
  mocks.user.mockResolvedValue({ uid: "admin", isAdmin: true });
  mocks.moderation.hide.mockResolvedValue({ kind: "business", id: "oficina", changed: true, hidden: true, profileId: "oficina", areas, ads: ["ad-1"] });

  await expect(moderate("hide", input)).resolves.toEqual({ success: true });

  expect(mocks.moderation.hide).toHaveBeenCalledWith(input);
  const tags = mocks.updateTag.mock.calls.map(([tag]) => tag as string);
  expect(tags).toEqual(expect.arrayContaining(["ads", "ad-ad-1", "ads-by-profile-oficina", "advertiser-profile-oficina"]));
  expect(mocks.areas).toHaveBeenCalledWith(areas);
});

test("a hide that found the content already hidden repairs the caches and says the reason was not kept", async () => {
  mocks.user.mockResolvedValue({ uid: "admin", isAdmin: true });
  mocks.moderation.hide.mockResolvedValue({ kind: "business", id: "oficina", changed: false, hidden: true, profileId: "oficina", areas, ads: ["ad-1"] });

  await expect(moderate("hide", input)).resolves.toEqual({ success: false, error: "Este conteúdo já estava oculto. O motivo que você escreveu não foi registrado." });

  expect(mocks.updateTag).toHaveBeenCalledWith("ad-ad-1");
});

test("only an administrator moderates, a visitor cannot ask for a review, and invalid input never reaches the use case", async () => {
  mocks.user.mockResolvedValue({ uid: "owner", isAdmin: false });
  await expect(moderate("hide", input)).rejects.toThrow("forbidden");
  mocks.user.mockResolvedValue(null);
  await expect(moderate("hide", input)).rejects.toThrow("unauthorized");
  await expect(requestModerationReview({ kind: "ad", id: "ad-1", message: "Volta" })).rejects.toThrow("unauthorized");
  mocks.user.mockResolvedValue({ uid: "admin", isAdmin: true });
  await expect(moderate("hide", { ...input, reason: " " })).resolves.toEqual({ success: false, error: "Informe o motivo." });
  await expect(moderate("hide", { ...input, rule: undefined })).resolves.toEqual({ success: false, error: "Escolha a regra." });
  await expect(moderate("constructor" as "hide", input)).resolves.toEqual({ success: false, error: "Decisão inválida." });
  expect(mocks.moderation.hide).not.toHaveBeenCalled();
});

test("a review request changes no public page, and a refused one explains why", async () => {
  mocks.user.mockResolvedValue({ uid: "owner", isAdmin: false });
  const request = { kind: "ad", id: "ad-1", message: "Volta" };
  mocks.moderation.requestReview.mockResolvedValueOnce({ kind: "ad", id: "ad-1", changed: true, hidden: true, areas: [], ads: [] })
    .mockRejectedValueOnce(new ModerationError("review-pending"));

  await expect(requestModerationReview(request)).resolves.toEqual({ success: true });
  await expect(requestModerationReview(request)).resolves.toEqual({ success: false, error: "Seu pedido de revisão já está em análise." });
  expect(mocks.updateTag).not.toHaveBeenCalled();
});

test("only an administrator clears cached photos again, and a refusal explains why", async () => {
  const photo = { kind: "ad", id: "ad-1" };
  mocks.user.mockResolvedValue({ uid: "owner", isAdmin: false });
  await expect(clearHiddenPhotos(photo)).rejects.toThrow("forbidden");
  mocks.user.mockResolvedValue(null);
  await expect(clearHiddenPhotos(photo)).rejects.toThrow("unauthorized");
  expect(mocks.moderation.clearPhotos).not.toHaveBeenCalled();

  mocks.user.mockResolvedValue({ uid: "admin", isAdmin: true });
  mocks.moderation.clearPhotos.mockRejectedValueOnce(new ModerationError("not-hidden")).mockResolvedValueOnce(null);
  await expect(clearHiddenPhotos(photo)).resolves.toMatchObject({ success: false, error: expect.stringContaining("não está mais oculta") });
  await expect(clearHiddenPhotos(photo)).resolves.toEqual({ success: true });
});
