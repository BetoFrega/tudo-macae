import { strict as assert } from "node:assert";
import type { createContentReports } from "../contentReport";
import { ad, contentReportFixture, reader } from "./contentReportFixture";

export async function run(module: { createContentReports: typeof createContentReports }) {
  const { state, dependencies } = contentReportFixture();
  const reports = module.createContentReports(dependencies);
  assert.deepEqual(await reports.submitAnonymous({ ...ad, submissionId: "11111111-1111-4111-8111-111111111111", category: "fraud", text: "Pediu sinal e sumiu" }), { scheduled: false });
  assert.equal((await reports.submitIdentified(reader, { ...ad, submissionId: "22222222-2222-4222-8222-222222222222", category: "intimate", name: "Ana", text: "Sou eu na foto", photos: ["front"] })).scheduled, true);
  assert.equal(await reports.countOpen(), 2);
  const [group] = await reports.listOpen();
  assert.equal(group?.reports.length, 2);
  assert.deepEqual(await reports.close({ uid: "admin", admin: true }, { ...ad, reports: group!.reports.map(({ id }) => id), reason: "Confere com o anúncio", state: "visible" }), { closed: 2 });
  assert.equal(await reports.countOpen(), 0);
  assert.deepEqual(state.audits.map(({ operation }) => operation), ["close_reports"]);
}
