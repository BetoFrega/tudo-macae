import { strict as assert } from "node:assert";
import type { createAdvertiserProfiles } from "../advertiserProfiles";
import type { AdvertiserProfileData } from "../model";
export async function run(module: {
  createAdvertiserProfiles: typeof createAdvertiserProfiles;
}) {
  let record: AdvertiserProfileData | null = null;
  const profiles = module.createAdvertiserProfiles({
    now: () => 1,
    digest: value => value,
    store: {
      async create(input, validate) {
        await validate({ isActive: async () => true, personalProfileOf: async () => null });
        record = { ...input, id: "profile" };
        return "profile";
      },
      async update(_id, fields, validate) {
        await validate?.({ isActive: async () => true, personalProfileOf: async () => null });
        if (record) record = { ...record, ...fields };
      },
      async classify() {},
      async getById() {
        return record;
      },
      async getByUserId() {
        return record ? [record] : [];
      },
      async getAll() {
        return record ? [record] : [];
      },
      async getByActivityArea() {
        return record ? [record] : [];
      },
      async updateActivityAreas(_id, update) {
        if (record) {
          record = {
            ...record,
            activityAreas: update(record.activityAreas ?? []),
          };
        }
      },
    },
    activityAreaCatalog: {
      async isActive() {
        return true;
      },
    },
  });
  const id = await profiles.create({
    userId: "owner",
    title: "Perfil",
    description: "",
    contacts: [],
  });
  await profiles.update({
    id,
    title: "Editado",
    description: "",
    contacts: [],
  });
  assert.equal((await profiles.read({ id }))?.title, "Editado");
  assert.equal(
    (await profiles.verifyOwnership({ id, userId: "owner" })).id,
    id,
  );
  assert.equal((await profiles.readPublic({ id }))?.title, "Editado");
  assert.equal((await profiles.listForUser("owner")).length, 1);
  assert.equal((await profiles.listAll()).length, 1);
  assert.equal((await profiles.listForActivityArea({ categoryId: "category", subcategoryId: "subcategory" })).length, 0);
  await profiles.removeActivityArea({ categoryId: "category", subcategoryId: "subcategory" });
}
