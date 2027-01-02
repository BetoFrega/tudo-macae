// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PendingTypeRequestCount } from "./PendingTypeRequestCount";
import { readPendingTypeRequests } from "./pendingTypeRequests";

vi.mock("./pendingTypeRequests", () => ({ readPendingTypeRequests: vi.fn() }));

test("counts the requests that wait, and shows nothing when the read fails", async () => {
  vi.mocked(readPendingTypeRequests).mockResolvedValueOnce([{}] as Awaited<ReturnType<typeof readPendingTypeRequests>>);
  render(await PendingTypeRequestCount());
  expect(screen.getByText("pedido de tipo esperando decisão")).toBeInTheDocument();

  vi.mocked(readPendingTypeRequests).mockRejectedValueOnce(new Error("unavailable"));
  expect(render(await PendingTypeRequestCount()).container).toBeEmptyDOMElement();
});
