import { expect, test } from "vitest";
import { compose, content, type Queue } from "./contentReportHarness";
import { profile, category, save } from "./classifiedsRuntimeHarness";

const withPhoto = (photoPath: string, title = "Negócio") => ({ ...profile(), body: { ...profile().body, title, photoPath } });

test.each(["moderation.restore", "reports.close"])("after %s, the same account hides the Negócio again only once it has a new photo", async (decision) => {
  await save(withPhoto("profile-photos/profile/seen.webp"), category("category"));
  const { persistence, reader, admin } = await compose();
  const report = () => reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto" });
  await report();
  const [group] = await admin.read("reports.open", null) as Queue;
  await admin.write("moderation.restore", { ...content, reason: "A imagem não é íntima" });
  if (decision === "reports.close") await admin.write("reports.close", { ...content, state: "visible", reports: group!.reports.map(({ id }) => id), reason: "Sem indício" });

  const stored = (await persistence.read("profile", "profile"))!;
  await save({ ...stored, body: { ...stored.body, title: "Negócio corrigido" } });
  expect(await report()).toEqual({ hidden: null });
  await save({ ...stored, body: { ...stored.body, photoPath: "profile-photos/profile/new.webp" } });
  expect(await report()).toMatchObject({ hidden: { id: "profile", hidden: true } });
});
