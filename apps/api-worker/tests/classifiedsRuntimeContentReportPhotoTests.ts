import { expect, test } from "vitest";
import { compose, content, type Queue } from "./contentReportHarness";
import { profile, category, subcategory, save, now } from "./classifiedsRuntimeHarness";

const own = "profile-photos/profile/own.webp";
const [seen, other] = ["ad-images/ad/seen.webp", "ad-images/ad/other.webp"];
const business = () => ({ ...profile(), body: { ...profile().body, photoPath: own } });
const ad = { kind: "ad", id: "ad", body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Descrição do anúncio.", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", createdAt: now, images: [{ id: "seen", path: seen, order: 0 }, { id: "other", path: other, order: 1 }] } };
const intimate = (photos: string[]) => ({ submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto", photos });

async function reported(photos: string[]) {
  await save(business(), category("category"), subcategory, ad);
  const context = await compose();
  expect(await context.visitor.read("reports.photos", content)).toEqual([own, seen, other]);
  expect(await context.reader.write("reports.submitIdentified", intimate(photos))).toEqual({ scheduled: true });
  const shown = async () => ({
    business: await context.visitor.read("business.read", { id: "profile" }) as { title: string; photoURL?: string } | null,
    ad: (await context.visitor.read("ads.read", { id: "ad" }) as { images: { path: string }[] }).images.map(({ path }) => path),
  });
  return { ...context, shown };
}

test("1h45 after an identified intimate report, only the marked photos leave the pages, and the owner hears where to contest (TDM-020 v3, TDM-053 v2, TDM-045 v1)", async () => {
  const { runAfter, shown, mails, persistence, admin, visitor } = await reported([own, seen]);
  expect(await runAfter(104)).toBe(0);
  expect((await shown()).ad).toEqual([seen, other]);
  mails.length = 0;
  expect(await runAfter(105)).toBe(2);
  const page = await shown();
  expect(page.ad).toEqual([other]);
  expect(page.business).toMatchObject({ title: "Negócio" });
  expect(await visitor.read("reports.photos", content)).toEqual([other]);
  expect(await admin.read("reports.withheld", content)).toEqual([own, seen]);
  expect((await persistence.read("ad", "ad"))?.body.images).toHaveLength(2);
  expect(mails.map(mail => mail.to)).toEqual(["dono@example.com"]);
  expect(mails[0]!.subject).toBe("Retiramos fotos do negócio “Negócio” no Tudo Macaé");
  expect(mails[0]!.text).toContain("peça a revisão escrevendo para privacidade@tudomacae.com.br");
  expect(mails[0]!.text).not.toMatch(/Ana|íntim|leitora/u);
  expect(await runAfter(110)).toBe(0);
});

test("the decision takes off and puts back photo by photo, and an administrator can restore later (TDM-021 v3, TDM-044 v1, TDM-046 v1)", async () => {
  const { runAfter, shown, mails, admin, reader } = await reported([own, seen]);
  await runAfter(105);
  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group).toMatchObject({ state: "visible", withheld: [own, seen] });
  await admin.write("reports.close", { ...content, state: "visible", reports: group!.reports.map(report => report.id), reason: "Só a primeira é íntima", removePhotos: [seen] });
  expect((await shown()).ad).toEqual([other]);
  expect(await admin.read("reports.withheld", content)).toEqual([seen]);
  expect(mails.filter(mail => mail.to === "leitora@example.com").at(-1)!.text).toContain("retiramos fotos do site");
  expect(mails.filter(mail => mail.to === "leitora@example.com").at(-1)!.text).toContain("escreva para privacidade@tudomacae.com.br");
  expect(mails.filter(mail => mail.to === "dono@example.com").at(-1)!.text).toContain("Motivo: Só a primeira é íntima");

  await admin.write("reports.restorePhotos", { ...content, photos: [seen], reason: "Era outra pessoa" });
  expect((await shown()).ad).toEqual([seen, other]);
  expect((await admin.read("moderation.history", {}) as { items: { operation: string }[] }).items.map(item => item.operation)).toContain("restore_photos");

  expect(await reader.write("reports.submitIdentified", intimate([own, seen]))).toEqual({ scheduled: false, staying: [1, 2] });
  expect(await runAfter(1000)).toBe(0);
  expect((await shown()).ad).toEqual([seen, other]);
});

test("a report that an administrator decided removes nothing on its own (TDM-020 v3)", async () => {
  const { runAfter, shown, admin } = await reported([seen]);
  const [group] = await admin.read("reports.open", null) as Queue;
  await admin.write("reports.close", { ...content, state: "visible", reports: group!.reports.map(report => report.id), reason: "Sem indício" });
  expect(await runAfter(200)).toBe(0);
  expect((await shown()).ad).toEqual([seen, other]);
});
