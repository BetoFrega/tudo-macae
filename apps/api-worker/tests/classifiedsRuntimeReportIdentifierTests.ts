import { expect, test } from "vitest";
import { compose, type Queue } from "./contentReportHarness";
import { adFields, category, ownerActor, profile, save } from "./classifiedsRuntimeHarness";

test.each(["negócio 1", "n".repeat(212)])("a public Negócio with a legacy identifier is reported and decided: %s", async (id) => {
  await save({ ...profile(), id }, category("category"));
  const { reader, visitor, admin, persistence } = await compose();
  await visitor.write("reports.submitAnonymous", { submissionId: crypto.randomUUID(), kind: "business", id, category: "spam", text: "Repetido" });
  await reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), kind: "business", id, category: "intimate", name: "Ana", text: "Sou eu na foto", photos: ["profile-photos/profile/photo.jpg"] });
  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group).toMatchObject({ id, state: "visible" });
  expect(await admin.write("reports.close", { kind: "business", id, state: "visible", reports: group!.reports.map(report => report.id), reason: "Íntima", removePhotos: ["profile-photos/profile/photo.jpg"] })).toEqual({ closed: 2 });
  expect((await persistence.read("profile", id))?.body.withheldPhotos).toEqual(["profile-photos/profile/photo.jpg"]);
});

test("a published Anúncio with an identifier that no Negócio may have is hidden, restored and reported", async () => {
  await save({ ...profile(), body: { ...profile().body, contacts: [{ number: "22999998888", isWhatsapp: true }] } }, category("category"));
  const { reader, visitor, admin, as } = await compose();
  const target = { kind: "ad" as const, id: "__legacy__" };
  const shown = async () => (await visitor.read("ads.read", { id: target.id }) as { id: string } | null)?.id;
  await as(ownerActor).write("ads.create", { ...adFields, id: target.id });
  expect(await shown()).toBe(target.id);
  await admin.write("moderation.hide", { ...target, rule: "illegal", reason: "Cautela" });
  expect(await shown()).toBeUndefined();
  await admin.write("moderation.restore", { ...target, reason: "Nada encontrado" });
  expect(await shown()).toBe(target.id);
  const submissionId = crypto.randomUUID();
  await reader.write("reports.submitIdentified", { submissionId, ...target, category: "spam", name: "Ana", text: "Repetido" });
  expect(await admin.write("reports.close", { ...target, state: "visible", reports: [submissionId], reason: "Nada encontrado" })).toEqual({ closed: 1 });
});
