import { describe, expect, test } from "vitest";
import {
  BusinessCatalogCursorError,
  createBusinessCatalog,
  normalizeBusinessName,
} from "../business";
import { fixture, foodArea, healthArea, profile } from "./businessCatalogFixtures";

describe("business catalog listing", () => {
  test("normalizes Brazilian names for prefix search", () => {
    expect(normalizeBusinessName("  Café   COM ÁRTE  ")).toBe("cafe com arte");
  });

  test("lists eligible businesses using only public fields", async () => {
    const { userId: _claimableOwner, ...claimable } = profile("a", "Água Viva");
    const { userId: _orphanOwner, ...orphan } = profile("orphan", "Órfão");
    const { catalog } = fixture([
      profile("z", "Zênite"),
      {
        ...claimable,
        claimable: true,
        source: { url: "https://example.com/agua", checkedAt: 1 },
      },
      profile("blank", "   "),
      profile("contactless", "Sem contato", { contacts: [] }),
      profile("inactive", "Área inativa", {
        activityAreas: [{ categoryId: "food", subcategoryId: "inactive" }],
      }),
      orphan,
    ]);

    const page = await catalog.list({});

    expect(page.items.map(item => item.title).sort()).toEqual(["Zênite", "Água Viva"]);
    const water = page.items.find(item => item.id === "a");
    expect(water).toEqual({
      id: "a",
      title: "Água Viva",
      description: "Descrição de Água Viva",
      contacts: [{ number: "22999999999", isWhatsapp: true }],
      activityAreas: [foodArea],
      isClaimable: true,
    });
    expect(water).not.toHaveProperty("source");
    expect(water).not.toHaveProperty("userId");
  });

  test("keeps name and exact activity browsing as distinct query modes", async () => {
    const { catalog, calls } = fixture([
      profile("cafe", "Café com Arte"),
      profile("clinic", "Clínica Central", { activityAreas: [healthArea] }),
    ]);

    await expect(catalog.list({ namePrefix: "  CAFE " })).resolves.toMatchObject({
      items: [{ id: "cafe" }],
    });
    await expect(catalog.list({ activityArea: healthArea })).resolves.toMatchObject({
      items: [{ id: "clinic" }],
    });
    await expect(catalog.list({ namePrefix: "caf", activityArea: foodArea }))
      .rejects.toThrow("Escolha busca por nome ou área de atuação");
    expect(calls).toContainEqual(expect.objectContaining({ normalizedNamePrefix: "cafe" }));
    expect(calls).toContainEqual(expect.objectContaining({ activityArea: healthArea }));
  });
  test("defaults to 20, caps at 50 and binds the opaque cursor to the query", async () => {
    const records = Array.from({ length: 55 }, (_, index) =>
      profile(`id-${String(index).padStart(2, "0")}`, `Negócio ${String(index).padStart(2, "0")}`));
    const { catalog, calls } = fixture(records);

    const first = await catalog.list({ namePrefix: "negocio", limit: 999 });
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).toEqual(expect.any(String));
    expect(calls[0]).toEqual(expect.objectContaining({ limit: 50 }));

    const next = await catalog.list({ namePrefix: "negócio", cursor: first.nextCursor! });
    expect(next.items.map(item => item.id)).toEqual([
      "id-50", "id-51", "id-52", "id-53", "id-54",
    ]);
    await expect(catalog.list({ namePrefix: "outra", cursor: first.nextCursor! }))
      .rejects.toBeInstanceOf(BusinessCatalogCursorError);
  });

  test("fills a bounded page past ineligible candidates", async () => {
    const ineligible = Array.from({ length: 20 }, (_, index) =>
      profile(`ineligible-${index}`, `Negócio A ${index}`, { contacts: [] }));
    const eligible = Array.from({ length: 20 }, (_, index) =>
      profile(`eligible-${index}`, `Negócio B ${index}`));
    const { catalog, calls } = fixture([...ineligible, ...eligible]);

    const page = await catalog.list({ namePrefix: "negocio", limit: 20 });

    expect(page.items).toHaveLength(20);
    expect(page.items.every(item => item.id.startsWith("eligible-"))).toBe(true);
    expect(calls).toHaveLength(2);
  });

  test("continues from the persisted ordering key during normalization migration", async () => {
    const calls: unknown[] = [];
    const firstProfile = profile("first", "Café Antigo");
    const catalog = createBusinessCatalog({
      activityAreas: { isActive: async () => true },
      store: {
        async getById() { return null; },
        async listCandidates(input) {
          calls.push(input);
          if (input.after) return { items: [] };
          return {
            items: [{
              profile: firstProfile,
              position: { normalizedTitle: "café antigo", id: firstProfile.id },
            }],
            next: { normalizedTitle: "café antigo", id: firstProfile.id },
          };
        },
      },
    });

    const first = await catalog.list({ namePrefix: "cafe", limit: 1 });
    await catalog.list({ namePrefix: "cafe", limit: 1, cursor: first.nextCursor! });

    expect(calls[1]).toEqual(expect.objectContaining({
      after: { normalizedTitle: "café antigo", id: firstProfile.id },
    }));
  });
});

test("complete business listing checks each area once across pages and refreshes on the next listing", async () => {
  let checks = 0;
  let active = true;
  const records = Array.from({ length: 105 }, (_, index) => profile(`profile-${index}`, `Business ${index}`));
  const { catalog } = fixture(records, async () => {
    checks += 1;
    return active;
  });
  const result = await catalog.listAll();
  expect(result).toHaveLength(105);
  expect(new Set(result.map(item => item.id)).size).toBe(105);
  expect(checks).toBe(1);
  active = false;
  expect(await catalog.listAll()).toEqual([]);
  expect(checks).toBe(2);
});

describe("business catalog browsing order", () => {
  const day = Date.parse("2026-12-18T12:00:00-03:00");

  function complete(id: string, title: string) {
    return profile(id, title, { photoURL: `https://images.test/${id}.webp` });
  }

  function browsing(records: Parameters<typeof fixture>[0], now: () => number) {
    return fixture(records, undefined, now).catalog;
  }

  test("puts complete pages before the rest, whatever their names", async () => {
    const { userId: _owner, ...unclaimed } = profile("claimable", "Aaa Bolos");
    const records = [
      profile("no-photo", "123 Lanches"),
      profile("no-whatsapp", "Abc Doces", {
        photoURL: "https://images.test/abc.webp",
        contacts: [{ number: "2227590000", isWhatsapp: false }],
      }),
      {
        ...unclaimed,
        claimable: true as const,
        source: { url: "https://example.com/aaa", checkedAt: 1 },
        photoURL: "https://images.test/aaa.webp",
      },
      complete("zeta", "Zeta Bolos"),
      complete("yara", "Yara Trilhas"),
    ];
    const catalog = browsing(records, () => day);

    const page = await catalog.list({});

    expect(page.items.slice(0, 2).map(item => item.id).sort()).toEqual(["yara", "zeta"]);
    expect(page.items.slice(2).map(item => item.id).sort())
      .toEqual(["claimable", "no-photo", "no-whatsapp"]);
  });

  test("keeps one order per day and draws another order the next day", async () => {
    const records = Array.from({ length: 12 }, (_, index) =>
      complete(`b-${index}`, `Negócio ${String(index).padStart(2, "0")}`));
    let now = day;
    const catalog = browsing(records, () => now);

    const first = (await catalog.list({})).items.map(item => item.id);
    const repeated = (await catalog.list({})).items.map(item => item.id);
    now = day + 24 * 60 * 60 * 1000;
    const nextDay = (await catalog.list({})).items.map(item => item.id);

    expect(repeated).toEqual(first);
    expect(nextDay).not.toEqual(first);
    expect([...nextDay].sort()).toEqual([...first].sort());
  });

  test("pages through the day of the first page without repeating or skipping", async () => {
    const records = Array.from({ length: 45 }, (_, index) =>
      profile(`b-${String(index).padStart(2, "0")}`, `Negócio ${index}`));
    let now = day;
    const catalog = browsing(records, () => now);

    const first = await catalog.list({ limit: 20 });
    now = day + 24 * 60 * 60 * 1000;
    const second = await catalog.list({ limit: 20, cursor: first.nextCursor! });
    const third = await catalog.list({ limit: 20, cursor: second.nextCursor! });

    const seen = [...first.items, ...second.items, ...third.items].map(item => item.id);
    expect(third.nextCursor).toBeUndefined();
    expect(new Set(seen).size).toBe(45);
    await expect(catalog.list({ categoryId: "food", cursor: first.nextCursor! }))
      .rejects.toBeInstanceOf(BusinessCatalogCursorError);
  });

  test("keeps the page boundary when a business already shown leaves the list", async () => {
    const records = Array.from({ length: 30 }, (_, index) =>
      profile(`b-${String(index).padStart(2, "0")}`, `Negócio ${index}`));
    const catalog = browsing(records, () => day);

    const first = await catalog.list({ limit: 10 });
    records.splice(records.findIndex(record => record.id === first.items[0]!.id), 1);
    const rest: string[] = [];
    let cursor = first.nextCursor;
    while (cursor) {
      const page = await catalog.list({ limit: 10, cursor });
      rest.push(...page.items.map(item => item.id));
      cursor = page.nextCursor;
    }

    const shown = first.items.map(item => item.id);
    expect(rest.filter(id => shown.includes(id))).toEqual([]);
    expect(rest).toHaveLength(20);
  });

  test("checks every activity area of a catalog read in flight at once", async () => {
    const areas = Array.from({ length: 3 }, (_, index) => ({ categoryId: "food", subcategoryId: `area-${index}` }));
    const pending: Array<() => void> = [];
    // A check answers only once every area has been asked, so a read that awaits them in turn never ends.
    const isActive = (_area: { categoryId: string; subcategoryId: string }) => new Promise<boolean>((resolve) => {
      pending.push(() => resolve(true));
      if (pending.length === areas.length) pending.forEach(release => release());
    });
    const { catalog } = fixture(areas.map((area, index) => profile(`p${index}`, `Negócio ${index}`, { activityAreas: [area] })), isActive);

    const page = await Promise.race([
      catalog.list({}),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("area checks ran one at a time")), 1_000)),
    ]);

    expect(page.items.map(item => item.id).sort()).toEqual(["p0", "p1", "p2"]);
  });
});
