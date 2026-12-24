import { beforeEach, expect, test, vi } from "vitest";
import { submitIdentifiedReport } from "./actions";

const ports = vi.hoisted(() => ({ submitIdentified: vi.fn(), redirect: vi.fn(), refreshPublicPages: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ forbidden: vi.fn(), unauthorized: vi.fn(), redirect: ports.redirect }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => ({ isAdmin: false }) }));
vi.mock("@/features/moderation/refreshPublicPages", () => ({ refreshPublicPages: ports.refreshPublicPages }));
vi.mock("@/packages/classifieds-api/contentReports", () => ({ contentReports: { submitIdentified: ports.submitIdentified } }));
beforeEach(() => vi.clearAllMocks());

const hidden = { kind: "ad", id: "bike", changed: true, hidden: true, areas: [], ads: ["bike"] };
test.each([
  ["intimate", hidden, "identificada"],
  ["intimate", null, "identificada-no-ar"],
  ["fraud", null, "identificada"],
])("a %s report that hides %o is confirmed as %s", async (category, result, mode) => {
  ports.submitIdentified.mockResolvedValue({ hidden: result });
  await submitIdentifiedReport({ submissionId: crypto.randomUUID(), kind: "ad", id: "bike", category, name: "Ana", text: "Sou eu" });
  expect(ports.redirect).toHaveBeenCalledWith(`/denunciar/enviada?forma=${mode}`);
  expect(ports.refreshPublicPages).toHaveBeenCalledTimes(result ? 1 : 0);
});
