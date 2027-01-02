import { expect, test, vi } from "vitest";
import { GET } from "@/app/api/negocios/[businessId]/catalogo/route";

const offerings = vi.hoisted(() => ({ available: vi.fn() }));
vi.mock("@/packages/classifieds-api/offerings", () => ({ offeringCatalogAvailable: offerings.available, offeringCatalog: { readPublic: async () => null } }));

test.each([["unavailable", 503], ["disabled", 404], ["enabled", 404]])("with no catalog to show and the flag %s, answers %i", async (decision, status) => {
  offerings.available.mockResolvedValue(decision);
  const response = await GET(new Request("http://test"), { params: Promise.resolve({ businessId: "oficina" }) });
  expect(response.status).toBe(status);
});
