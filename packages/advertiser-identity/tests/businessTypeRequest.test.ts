import { expect, test } from "vitest";
import { createBusinessTypeRequests, type BusinessTypeDecisionPorts, type BusinessTypeRequestStore } from "../businessTypeRequest";

function setup() {
  const saved: Parameters<BusinessTypeRequestStore["save"]>[0][] = [];
  const store: BusinessTypeRequestStore = {
    businessOwner: async id => id === "boat" ? "taina" : undefined,
    save: async request => saved.push(request) === 1,
    pending: async () => [],
    waiting: async () => undefined,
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

const boats = { categoryId: "leisure", subcategoryId: "boats" };
const cakes = { categoryId: "food", subcategoryId: "cakes" };
const tours = { categoryId: "leisure", subcategoryId: "tours" };

function setupDecision(areas: { categoryId: string; subcategoryId: string }[]) {
  const log: unknown[] = [];
  const recorded: unknown[] = [];
  let current = areas;
  const store: BusinessTypeRequestStore = {
    businessOwner: async () => "taina",
    save: async () => true,
    pending: async () => [],
    waiting: async () => ({ businessId: "boat", ownerId: "taina", businessName: "Barco da Tainá", activityAreas: areas, text: "passeio de barco", requestedAt: 10 }),
    close: async () => {
      log.push("closed");
    },
  };
  const decision: BusinessTypeDecisionPorts = {
    types: {
      create: async (input) => {
        log.push(input);
        return boats;
      },
      nameOf: async () => "Passeios",
      isActive: async ({ subcategoryId }) => subcategoryId !== "retired",
      changeOtherNames: async (area, change) => {
        const names = area.subcategoryId === "crowded" ? Array.from({ length: 50 }, (_, index) => `nome ${index}`) : [];
        log.push(`name:${change({ name: "Passeios", otherNames: names }).join()}`);
      },
    },
    changeAreas: async (_, change) => {
      current = change(current);
    },
    notifyOwner: async (notice) => {
      log.push(`mail:${notice.typeName}${notice.changed ? "" : ":unchanged"}`);
    },
    record: async (answer) => {
      recorded.push(answer);
    },
  };
  return { log, recorded, areas: () => current, requests: createBusinessTypeRequests({ store, now: () => 20, decision }) };
}

test("a type the administrator creates replaces the provisional one and the owner is told (TDM-081 v1, TDM-089 v1)", async () => {
  const { log, areas, requests } = setupDecision([cakes]);
  await requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "create", categoryId: "leisure", name: "Passeio de barco" } });
  expect(areas()).toEqual([boats]);
  expect(log).toEqual([{ categoryId: "leisure", name: "Passeio de barco", key: "type-request:boat:10:leisure:Passeio de barco" }, "closed", "mail:Passeio de barco"]);
});

test("a type that exists keeps the requested word as another name (TDM-077 v1)", async () => {
  const { log, areas, requests } = setupDecision([cakes]);
  await requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "existing", ...tours, keepName: true } });
  expect(areas()).toEqual([tours]);
  expect(log).toEqual(["name:passeio de barco", "closed", "mail:Passeios"]);
});

test("a broader type takes the page without the requested word (TDM-078 v1)", async () => {
  const { log, requests } = setupDecision([cakes]);
  await requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "existing", ...tours, keepName: false } });
  expect(log).toEqual(["closed", "mail:Passeios"]);
});

test("tells the owner when the page already has the decided type (TDM-089 v1)", async () => {
  const { log, requests } = setupDecision([tours]);
  await requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "existing", ...tours, keepName: false } });
  expect(log).toEqual(["closed", "mail:Passeios:unchanged"]);
});

test("removes none of several types, and creates nothing for a page with no room", async () => {
  const two = setupDecision([cakes, tours]);
  await two.requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "create", categoryId: "leisure", name: "Barco" } });
  expect(two.areas()).toEqual([cakes, tours, boats]);

  const full = setupDecision([cakes, tours, { categoryId: "food", subcategoryId: "sweets" }]);
  await expect(full.requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "create", categoryId: "leisure", name: "Barco" } })).rejects.toThrow();
  expect(full.log).toEqual([]);
});

test("a page with three types takes an answer that is one of them", async () => {
  const { log, requests } = setupDecision([cakes, tours, { categoryId: "food", subcategoryId: "sweets" }]);
  await requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "existing", ...tours, keepName: false } });
  expect(log).toEqual(["closed", "mail:Passeios:unchanged"]);
});

test("moves no page to an inactive type", async () => {
  const { log, requests } = setupDecision([cakes]);
  await expect(requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "existing", categoryId: "leisure", subcategoryId: "retired", keepName: true } })).rejects.toThrow();
  expect(log).toEqual([]);
});

test("answers no request the owner replaced since the administrator read it", async () => {
  const { log, requests } = setupDecision([cakes]);
  await expect(requests.decide({ businessId: "boat", requestedAt: 9, decision: { kind: "existing", ...tours, keepName: true } })).rejects.toThrow();
  expect(log).toEqual([]);
});

test("changes nothing when the type has no room for the requested word", async () => {
  const { log, areas, requests } = setupDecision([cakes]);
  await expect(requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "existing", categoryId: "leisure", subcategoryId: "crowded", keepName: true } })).rejects.toThrow();
  expect(areas()).toEqual([cakes]);
  expect(log).toEqual([]);
});

const unrelated = { closest: { ...cakes, probability: 0.1 }, sameActivity: 0.05, forbidden: 0, specific: 0, badName: 0, categoryId: "leisure" };

function setupAutomatic(judge: () => Promise<typeof unrelated>, released = true, failing: { areas?: boolean } = {}) {
  const log: string[] = [];
  const claimed = new Set<string>();
  let waiting: Parameters<BusinessTypeRequestStore["save"]>[0] | undefined;
  const store: BusinessTypeRequestStore = {
    businessOwner: async () => "taina",
    save: async (request) => {
      waiting = request;
      return true;
    },
    pending: async () => [],
    waiting: async () => waiting && { ...waiting, ownerId: "taina", businessName: "Barco da Tainá", activityAreas: [cakes] },
    close: async () => {
      log.push("closed");
    },
  };
  const requests = createBusinessTypeRequests({
    store, now: () => 10,
    notify: async (text, forbidden) => {
      log.push(`admins:${text}${forbidden ? ":forbidden" : ""}`);
    },
    decision: {
      types: { create: async ({ name }) => (log.push(`create:${name}`), boats), nameOf: async () => "Doces", isActive: async () => true, changeOtherNames: async () => {} },
      changeAreas: async (_, change) => {
        if (failing.areas) throw new Error("unavailable");
        change([cakes]);
      },
      notifyOwner: async () => {
        log.push("owner");
      },
      record: async () => {},
    },
    automatic: {
      released: async () => released, judge,
      defer: work => work(),
      decided: async () => {
        log.push("decided");
      },
      failed: () => log.push("failed"),
      createdTypes: {
        has: async id => claimed.has(id),
        claim: async ({ businessId }) => claimed.size < claimed.add(businessId).size,
        created: async () => {},
        release: async ({ businessId }) => {
          claimed.delete(businessId);
        },
      },
    },
  });
  return { log, request: () => requests.request({ userId: "taina", businessId: "boat", text: "passeio de barco" }) };
}

test("answers a request without an administrator and tells the owner (TDM-075 v1)", async () => {
  const { log, request } = setupAutomatic(async () => unrelated);
  await request();
  expect(log).toEqual(["create:passeio de barco", "closed", "owner", "decided"]);
});

test("asks an administrator to look at the page of a forbidden request (TDM-079 v1)", async () => {
  const { log, request } = setupAutomatic(async () => ({ ...unrelated, forbidden: 0.9 }));
  await request();
  expect(log).toEqual(["admins:passeio de barco:forbidden"]);
});

test("leaves a doubtful request to an administrator (TDM-081 v1)", async () => {
  const { log, request } = setupAutomatic(async () => ({ ...unrelated, sameActivity: 0.5 }));
  await request();
  expect(log).toEqual(["admins:passeio de barco"]);
});

test("leaves the request to an administrator when the model fails", async () => {
  const { log, request } = setupAutomatic(async () => Promise.reject(new Error("unavailable")));
  await request();
  expect(log).toEqual(["failed", "admins:passeio de barco"]);
});

test("asks no model while the release is off", async () => {
  const { log, request } = setupAutomatic(async () => unrelated, false);
  await request();
  expect(log).toEqual(["admins:passeio de barco"]);
});

test("creates one type per page without an administrator, then leaves its requests to one (TDM-092 v1)", async () => {
  const { log, request } = setupAutomatic(async () => unrelated);
  await request();
  log.length = 0;
  await request();
  expect(log).toEqual(["admins:passeio de barco"]);
});

test("keeps who answered, with what, and what the page had", async () => {
  const { recorded, requests } = setupDecision([cakes]);
  await requests.decide({ businessId: "boat", requestedAt: 10, decision: { kind: "create", categoryId: "leisure", name: "Passeio de barco" } });
  expect(recorded).toEqual([{ businessId: "boat", requestedAt: 10, answeredAt: 20, answeredBy: "administrator", text: "passeio de barco", area: boats, createdType: true, previousAreas: [cakes] }]);
});

test("keeps the page's one creation when the answer fails after the type exists (TDM-092 v1)", async () => {
  const failing = { areas: true };
  const { log, request } = setupAutomatic(async () => unrelated, true, failing);
  await request();
  failing.areas = false;
  log.length = 0;
  await request();
  expect(log).toEqual(["admins:passeio de barco"]);
});
