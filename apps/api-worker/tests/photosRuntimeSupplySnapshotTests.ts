import { expect, test } from "vitest";
import { supplySnapshotColumns } from "@tudomacae/advertiser-identity/supplySnapshot";
import { now, runtime, options, call, readRecord } from "./photosRuntimeHarness";

// 1_800_000_000_000 is 2027-01-15T08:00Z, 05:00 in Macaé.
const snapshotKey = "classifieds-supply/date=2027-01-15/supply.csv";
async function schedule(qualification: string, scheduledTime = now, fault = "") {
  Object.assign(options!.workers![0]!.config.env!, { QUALIFICATION: { type: "json", value: qualification }, MAINTENANCE_FAULT: { type: "json", value: fault } });
  await runtime.setOptions(options);
  return await (await runtime.getWorker()).scheduled({ scheduledTime: new Date(scheduledTime) });
}
const exports = () => runtime.getR2Bucket("PDM_EXPORTS");

test("the production hourly run writes the day's supply snapshot without personal data, once per day", async () => {
  // The seed owner holds the editor role, so its Identidade and Anúncio read as internal supply.
  await (await runtime.getD1Database("AUTHENTICATION_DB")).prepare("INSERT INTO user (id,name,email,createdAt,updatedAt,claims) VALUES ('owner','','owner@example.com',0,0,'{\"editor\":true}')").run();
  expect(await schedule("production")).toMatchObject({ outcome: "ok" });
  const snapshot = await (await exports()).get(snapshotKey);
  const csv = await snapshot!.text();
  const [header, ...rows] = csv.trimEnd().split("\n");
  expect(header).toBe(supplySnapshotColumns.join(","));
  expect(rows).toEqual([
    `2027-01-15,ad,ad,active,pending,false,,,,,,categoria,subcategoria,${now},${now},true`,
    `2027-01-15,identity,profile,,,false,,true,false,true,false,,,${now},${now},true`,
  ]);
  // The seed account id "owner" is also a substring of the has_owner header, so the exact rows above prove its absence.
  for (const personal of ["Perfil", "Anúncio", "Descrição", "22999998888", "owner@example.com", "editor"]) expect(csv).not.toContain(personal);

  expect((await call({ action: "save", records: [{ kind: "ad", id: "later", body: { userId: "owner", status: "active", createdAt: now } }] })).error).toBeUndefined();
  expect(await schedule("production", now + 60 * 60_000)).toMatchObject({ outcome: "ok" });
  expect(await (await (await exports()).get(snapshotKey))!.text()).toBe(csv);
  expect((await (await exports()).list()).objects.map(object => object.key)).toEqual([snapshotKey]);
});

test("a failing supply snapshot still expires audits and the run reports failure", async () => {
  expect((await call({ action: "save", records: [{ kind: "audit", id: "audit-expired", body: { expiresAt: now } }] })).error).toBeUndefined();
  expect(await schedule("d1", now, "supply")).toMatchObject({ outcome: "exception" });
  expect(await readRecord("audit", "audit-expired")).toBeNull();
});

test("the production hourly run checks for the administrators' digest from 8h in Macaé", async () => {
  const eight = now + 3 * 60 * 60_000;
  expect(await schedule("production", eight - 1)).toMatchObject({ outcome: "ok" });
  expect(await readRecord("operation", "daily", "administrator_digest")).toBeNull();
  expect(await schedule("production", eight)).toMatchObject({ outcome: "ok" });
  // The last five minutes stay for the next digest.
  expect(await readRecord("operation", "daily", "administrator_digest")).toMatchObject({ body: { checkedThrough: eight - 5 * 60_000 } });
});
