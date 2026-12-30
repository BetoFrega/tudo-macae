import { beforeEach, expect, test, vi } from "vitest";
import { ownerCatalog } from "./ownerCatalog";

const offerings = vi.hoisted(() => ({ available: vi.fn(), readManagement: vi.fn() }));
vi.mock("@/packages/classifieds-api/offerings", () => ({ offeringCatalogAvailable: offerings.available, offeringCatalog: { readManagement: offerings.readManagement } }));

vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => ({ uid: "owner" }) }));

beforeEach(() => {
  offerings.available.mockResolvedValue("enabled");
  offerings.readManagement.mockResolvedValue({ withdrawn: false, items: [{ id: "a", visible: true }, { id: "b", visible: false }] });
});

test("leads the owner to the catalog with registered and visible item counts", async () => {
  await expect(ownerCatalog("oficina")).resolves.toEqual({ href: "/minha-conta/negocios/oficina/catalogo", items: 2, published: 1 });
});

test("counts nothing as published while the catalog is withdrawn (TDM-091 v1)", async () => {
  offerings.readManagement.mockResolvedValue({ withdrawn: true, items: [{ id: "a", visible: true }] });
  await expect(ownerCatalog("oficina")).resolves.toMatchObject({ items: 1, published: 0 });
});

test("still leads there when the items cannot be read", async () => {
  offerings.readManagement.mockRejectedValue(new Error("unavailable"));
  await expect(ownerCatalog("oficina")).resolves.toEqual({ href: "/minha-conta/negocios/oficina/catalogo", items: undefined });
});

test.each(["disabled", "unavailable"])("offers nothing while the catalog is %s", async (decision) => {
  offerings.available.mockResolvedValue(decision);
  await expect(ownerCatalog("oficina")).resolves.toBeUndefined();
});
