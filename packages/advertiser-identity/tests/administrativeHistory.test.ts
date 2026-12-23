import { expect, test } from "vitest";
import { administrativeHistoryPageSize, createAdministrativeHistory } from "../administrativeHistory";
import { historyRecord, historySource } from "./administrativeHistoryFixture";

test("merges the sources newest first across pages without repeating or skipping an entry", async () => {
  const decisions = Array.from({ length: 40 }, (_, index) => historyRecord(`d${index}`, 1000 - index * 2));
  const roles = Array.from({ length: 5 }, (_, index) => historyRecord(`r${index}`, 999 - index * 20, "account"));
  const history = createAdministrativeHistory({ sources: { classifieds: historySource(decisions), roles: historySource(roles) },
    accounts: async ids => new Map(ids.filter(id => id === "admin" || id === "target-r0").map(id => [id, { email: `${id}@example.com` }])) });

  const first = await history.read({});
  const second = await history.read({ cursor: first.nextCursor });

  expect(first.items).toHaveLength(administrativeHistoryPageSize);
  expect(second.nextCursor).toBeUndefined();
  const all = [...first.items, ...second.items];
  expect(all.map(item => item.id)).toEqual([...decisions, ...roles].sort((left, right) => right.at - left.at).map(item => item.id));
  expect(all.find(item => item.id === "r0")).toMatchObject({ actor: { email: "admin@example.com" }, account: { email: "target-r0@example.com" } });
  expect(all.find(item => item.id === "r1")).not.toHaveProperty("account");
});

test("refuses a malformed cursor", async () => {
  const history = createAdministrativeHistory({ sources: {}, accounts: async () => new Map() });
  await expect(history.read({ cursor: "%%" })).rejects.toThrow(TypeError);
});
