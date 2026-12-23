import { expect, test, vi } from "vitest";
import { createD1ReadGroups } from "../lib/db/d1ReadGroups";

type Run = Parameters<typeof createD1ReadGroups>[0];
const statement = (name: string) => name as unknown as D1PreparedStatement;
const names = (...values: string[]) => values.map(statement);
/** Each statement answers its own name, so a caller that received another read's results would show. */
const echo = () => vi.fn<Run>(async statements => statements as unknown as D1Result[]);

test("reads issued together share one trip, whatever number of awaits precedes each", async () => {
  const run = echo();
  const read = createD1ReadGroups(run, 10);
  const later = async () => {
    await Promise.resolve();
    await Promise.resolve();
    return read(names("c"), "page");
  };

  expect(await Promise.all([read(names("a", "b"), "read"), later()])).toEqual([["a", "b"], ["c"]]);

  expect(run.mock.calls).toEqual([[["a", "b", "c"], "page"]]);
});

test("reads awaited one after another keep their own trips", async () => {
  const run = echo();
  const read = createD1ReadGroups(run, 10);

  expect(await read(names("a"), "read")).toEqual(["a"]);
  expect(await read(names("b"), "read")).toEqual(["b"]);

  expect(run.mock.calls).toEqual([[["a"], "read"], [["b"], "read"]]);
});

test("a group over the statement limit splits between reads, never inside one", async () => {
  const run = echo();
  const read = createD1ReadGroups(run, 5);

  expect(await Promise.all([["a", "b"], ["c", "d"], ["e", "f"]].map(pair => read(names(...pair), "read")))).toEqual([["a", "b"], ["c", "d"], ["e", "f"]]);

  expect(run.mock.calls.map(([statements]) => statements)).toEqual([["a", "b", "c", "d"], ["e", "f"]]);
});

test("a failed trip rejects every read in it and leaves the next one working", async () => {
  const failure = new Error("D1 unavailable");
  const run = echo().mockRejectedValueOnce(failure);
  const read = createD1ReadGroups(run, 10);

  expect(await Promise.allSettled([read(names("a"), "read"), read(names("b"), "read")])).toEqual([
    { status: "rejected", reason: failure }, { status: "rejected", reason: failure },
  ]);
  expect(await read(names("c"), "read")).toEqual(["c"]);
});
