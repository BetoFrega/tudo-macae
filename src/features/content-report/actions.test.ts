import { beforeEach, expect, test, vi } from "vitest";
import { submitIdentifiedReport } from "./actions";

const ports = vi.hoisted(() => ({ submitIdentified: vi.fn(), redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ forbidden: vi.fn(), unauthorized: vi.fn(), redirect: ports.redirect }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => ({ isAdmin: false }) }));
vi.mock("@/packages/classifieds-api/contentReports", () => ({ contentReports: { submitIdentified: ports.submitIdentified } }));
beforeEach(() => vi.clearAllMocks());

test.each([
  ["intimate", true, "identificada-fotos"],
  ["intimate", false, "identificada-julgadas"],
  ["fraud", false, "identificada"],
])("a %s report whose photos leave: %s is confirmed as %s, with the form's token", async (category, scheduled, mode) => {
  ports.submitIdentified.mockResolvedValue({ scheduled });
  const photos = category === "intimate" ? ["front"] : [];
  await submitIdentifiedReport({ submissionId: crypto.randomUUID(), kind: "ad", id: "bike", category, name: "Ana", text: "Sou eu", photos, challengeToken: "token" });
  expect(ports.submitIdentified).toHaveBeenCalledWith(expect.objectContaining({ challengeToken: "token" }));
  expect(ports.redirect).toHaveBeenCalledWith(`/denunciar/enviada?forma=${mode}`);
});
