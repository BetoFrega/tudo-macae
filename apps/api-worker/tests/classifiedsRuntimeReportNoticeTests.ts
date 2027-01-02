import { expect, onTestFinished, test, vi } from "vitest";
import { accounts, compose, content, reader } from "./contentReportHarness";
import { category, profile, save } from "./classifiedsRuntimeHarness";

test("a decision reads the addresses of everyone who reported in one lookup", async () => {
  await save(profile(), category("category"));
  const people = ["ana", "bia", "caio"];
  for (const uid of people) accounts.set(uid, { email: `${uid}@example.com` });
  onTestFinished(() => people.forEach(uid => accounts.delete(uid)));
  const { as, admin, mails, lookups } = await compose();
  const reports = people.map(() => crypto.randomUUID());
  for (const [index, uid] of people.entries()) await as({ ...reader, uid }).write("reports.submitIdentified", { submissionId: reports[index], ...content, category: "spam", name: uid, text: "Repetido" });
  mails.length = lookups.length = 0;
  await admin.write("reports.close", { ...content, state: "visible", reports, reason: "Sem indício" });
  expect(mails.map(({ to }) => to).sort()).toEqual(people.map(uid => `${uid}@example.com`));
  expect(lookups.map(ids => ids.toSorted())).toEqual([people]);
});

test("the administrators hear of an urgent report even when the reporter's address cannot be read", async () => {
  await save(profile(), category("category"));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const find = vi.spyOn(accounts, Symbol.iterator).mockImplementation(() => {
    throw new Error("accounts unavailable");
  });
  onTestFinished(() => [warn, find].forEach(spy => spy.mockRestore()));
  const { reader, mails } = await compose();
  await reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...content, category: "fraud", name: "Ana", text: "Pediu depósito" });
  expect(mails.map(({ to }) => to)).toEqual(["admin@example.com"]);
  expect(warn).toHaveBeenCalledOnce();
});
