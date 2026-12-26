// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ user: vi.fn(), suggest: vi.fn(), categories: vi.fn() }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/features/business/mural/suggestType", () => ({ suggestType: mocks.suggest }));
vi.mock("@/features/categories/actions/getCategories", () => ({ getCategoriesLive: mocks.categories }));

const ask = (body: unknown) => POST(new NextRequest("http://localhost/api/negocios/tipo-sugerido", { method: "POST", body: JSON.stringify(body) }));
const cakes = { categoryId: "food", subcategoryId: "cakes", categoryName: "Comida", name: "Bolos" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ uid: "owner" });
  mocks.categories.mockResolvedValue([{ id: "food", name: "Comida", isActive: true, subcategories: [{ id: "cakes", name: "Bolos", isActive: true }, { id: "old", name: "Antiga", isActive: false }] }]);
});

test("suggests among the active types from the start of the text, and keeps the answer out of caches", async () => {
  mocks.suggest.mockResolvedValue(cakes);
  const response = await ask({ text: ` Bolos caseiros ${"x".repeat(300)}` });

  expect(await response.json()).toEqual({ area: "food:cakes" });
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(mocks.suggest).toHaveBeenCalledWith(`Bolos caseiros ${"x".repeat(185)}`, [cakes], "/crie-sua-pagina/publicar");
});

test("asks nothing of the model without an account or without text", async () => {
  expect((await ask({ text: "  " })).status).toBe(400);
  mocks.user.mockResolvedValue(null);
  expect((await ask({ text: "Bolos" })).status).toBe(401);
  expect(mocks.suggest).not.toHaveBeenCalled();
});
