// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useWhatsappClaim } from "./useWhatsappClaim";

const start = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./actions", () => ({ startWhatsappClaim: start }));
afterEach(() => localStorage.clear());

test("a start whose answer was lost keeps the copy of the draft, which an open request may name (TDM-070 v1)", async () => {
  localStorage.setItem("tudo-macae:page-draft:v1:cafe", JSON.stringify({ description: "Pães" }));
  start.mockResolvedValue({ status: "error", message: "Não foi possível começar agora." });
  const { result } = renderHook(() => useWhatsappClaim({
    businessId: "cafe", accountId: "ana",
    initial: { owner: false, claimable: true, numbers: ["22999990000"], receiver: "552231880088", request: null },
  }));

  await act(async () => result.current.start());

  expect(localStorage.getItem(`tudo-macae:page-draft:v1:cafe:${start.mock.calls[0]?.[2]}`)).toContain("Pães");
});
