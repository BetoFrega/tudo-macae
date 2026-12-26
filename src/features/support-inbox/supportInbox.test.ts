import { expect, test, vi } from "vitest";
import { supportInboxAvailable } from "./supportInbox";

const { visible, workerProcedure } = vi.hoisted(() => ({ visible: vi.fn(async () => true), workerProcedure: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/integrations/support-inbox/visibility", () => ({ supportInboxVisible: visible }));
vi.mock("@/integrations/authentication/authority", () => ({ workerProcedure }));

test("the area needs the release and an API Worker with an inbox, and outlives a failed count", async () => {
  workerProcedure.mockResolvedValueOnce(0).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("offline"));
  expect([await supportInboxAvailable(), await supportInboxAvailable(), await supportInboxAvailable()]).toEqual([true, false, true]);
  visible.mockResolvedValue(false);
  expect(await supportInboxAvailable()).toBe(false);
});
