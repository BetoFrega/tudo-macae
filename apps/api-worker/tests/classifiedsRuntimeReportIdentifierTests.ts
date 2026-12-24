import { expect, test } from "vitest";
import { compose, type Queue } from "./contentReportHarness";
import { category, profile, save } from "./classifiedsRuntimeHarness";

test.each(["negócio 1", "n".repeat(212)])("a public Negócio with a legacy identifier is reported, hidden and decided: %s", async (id) => {
  await save({ ...profile(), id }, category("category"));
  const { reader, visitor, admin, persistence } = await compose();
  await visitor.write("reports.submitAnonymous", { submissionId: crypto.randomUUID(), kind: "business", id, category: "spam", text: "Repetido" });
  await reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), kind: "business", id, category: "intimate", name: "Ana", text: "Sou eu na foto" });
  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group).toMatchObject({ id, state: "hidden" });
  expect(await admin.write("reports.close", { kind: "business", id, state: "hidden", reports: group!.reports.map(report => report.id), reason: "Íntima", hide: { rule: "adult", withholdNotice: false } })).toEqual({ closed: 2 });
  expect((await persistence.read("profile", id))?.body.moderation).toMatchObject({ reason: "Íntima" });
});
