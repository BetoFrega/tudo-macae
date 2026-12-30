import { expect, test } from "vitest";
import { createBusinessTypeRequests, type BusinessTypeRequestStore } from "../businessTypeRequest";

function setup() {
  const saved: Parameters<BusinessTypeRequestStore["save"]>[0][] = [];
  const store: BusinessTypeRequestStore = {
    businessOwner: async id => id === "boat" ? "taina" : undefined,
    save: async request => saved.push(request) === 1,
    pending: async () => [],
    close: async () => undefined,
  };
  const notified: string[] = [];
  const notify = async (text: string) => {
    notified.push(text);
  };
  return { saved, notified, requests: createBusinessTypeRequests({ store, now: () => 10, notify }) };
}

test("keeps the type the owner of a page asks for (TDM-074 v1)", async () => {
  const { saved, notified, requests } = setup();
  await requests.request({ userId: "taina", businessId: "boat", text: "  passeio   de barco " });
  expect(saved).toEqual([{ businessId: "boat", text: "passeio de barco", requestedAt: 10 }]);
  expect(notified).toEqual(["passeio de barco"]);
});

test("announces a request once while it waits (TDM-087 v1)", async () => {
  const { notified, requests } = setup();
  await requests.request({ userId: "taina", businessId: "boat", text: "passeio" });
  await requests.request({ userId: "taina", businessId: "boat", text: "escuna" });
  expect(notified).toEqual(["passeio"]);
});

test("refuses a request for a page of another account or without a name", async () => {
  const { saved, requests } = setup();
  await expect(requests.request({ userId: "paulo", businessId: "boat", text: "passeio" })).rejects.toThrow();
  await expect(requests.request({ userId: "taina", businessId: "boat", text: " a " })).rejects.toThrow();
  await expect(requests.request({ userId: "taina", businessId: "boat", text: "x".repeat(61) })).rejects.toThrow();
  expect(saved).toEqual([]);
});
