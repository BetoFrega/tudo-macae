import { expect, test } from "vitest";
import { createBusinessTypeRequests, type BusinessTypeRequestStore } from "../businessTypeRequest";

function setup() {
  const saved: Parameters<BusinessTypeRequestStore["save"]>[0][] = [];
  const store: BusinessTypeRequestStore = {
    businessOwner: async id => id === "boat" ? "taina" : undefined,
    save: async (request) => { saved.push(request); },
    pending: async () => [],
    close: async () => undefined,
  };
  return { saved, requests: createBusinessTypeRequests({ store, now: () => 10 }) };
}

test("keeps the type the owner of a page asks for (TDM-074 v1)", async () => {
  const { saved, requests } = setup();
  await requests.request({ userId: "taina", businessId: "boat", text: "  passeio   de barco " });
  expect(saved).toEqual([{ businessId: "boat", text: "passeio de barco", requestedAt: 10 }]);
});

test("refuses a request for a page of another account or without a name", async () => {
  const { saved, requests } = setup();
  await expect(requests.request({ userId: "paulo", businessId: "boat", text: "passeio" })).rejects.toThrow();
  await expect(requests.request({ userId: "taina", businessId: "boat", text: " a " })).rejects.toThrow();
  await expect(requests.request({ userId: "taina", businessId: "boat", text: "x".repeat(61) })).rejects.toThrow();
  expect(saved).toEqual([]);
});
