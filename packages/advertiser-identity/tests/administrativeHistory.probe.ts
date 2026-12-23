import { strict as assert } from "node:assert";
import type { createAdministrativeHistory } from "../administrativeHistory";
import { historyRecord, historySource } from "./administrativeHistoryFixture";

export async function run(module: { createAdministrativeHistory: typeof createAdministrativeHistory }) {
  const history = module.createAdministrativeHistory({ sources: { roles: historySource([historyRecord("a", 1)]) }, accounts: async () => new Map() });
  assert.deepEqual((await history.read(null)).items.map(item => item.id), ["a"]);
}
