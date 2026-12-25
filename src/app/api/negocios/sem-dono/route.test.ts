import { NextRequest } from "next/server";
import { expect, test, vi } from "vitest";
import { findClaimableBusinessesByNameUseCase } from "@/packages/classifieds-api";
import { GET } from "./route";

vi.mock("@/packages/classifieds-api", () => ({ findClaimableBusinessesByNameUseCase: vi.fn() }));

const get = (nome: string) => GET(new NextRequest(`https://www.test/api/negocios/sem-dono?${new URLSearchParams({ nome })}`));

test("answers with the pages found for the trimmed name, uncached", async () => {
  vi.mocked(findClaimableBusinessesByNameUseCase).mockImplementation(async ({ name }) => [{ id: "page", title: name, activityAreas: [] }]);
  const response = await get(" Sol Pizza ");
  expect(await response.json()).toEqual([{ id: "page", title: "Sol Pizza", activityAreas: [] }]);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});

test.each([" ", "x".repeat(101)])("refuses a missing or oversized name", async (name) => {
  expect((await get(name)).status).toBe(400);
});
