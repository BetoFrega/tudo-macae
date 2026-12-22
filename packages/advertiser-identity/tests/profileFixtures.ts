import { createAdvertiserProfiles } from "../advertiserProfiles";
import type { AdvertiserProfileData } from "../model";
import { createHash } from "node:crypto";

export function profileFixture(options: { identityTypes?: boolean } = {}) {
  const records = new Map<string, AdvertiserProfileData>();
  let clock = 1000;
  let activityAreasAreActive = true;
  const identitiesCreated: { actorId: string; identityId: string; identityType?: string; referredBy?: string }[] = [];
  const referralsIgnored: { reason: string }[] = [];
  const creationRequests = new Map<string, { userId?: string | undefined; requestDigest: string }>();
  const context = () => ({
    isActive: async () => activityAreasAreActive,
    ...(options.identityTypes === false
      ? {}
      : {
          personalProfileOf: async (userId: string) => [...records.values()]
            .find(record => record.userId === userId && record.identityType === "personal")?.id ?? null,
        }),
  });
  const profiles = createAdvertiserProfiles({
    now: () => clock,
    digest: value => createHash("sha256").update(value).digest("hex"),
    recordIdentityCreated: input => identitiesCreated.push(input),
    referralIgnored: input => referralsIgnored.push(input),
    activityAreaCatalog: { isActive: async () => activityAreasAreActive },
    store: {
      async create(record, validate, replay) {
        const id = replay?.id ?? `profile-${records.size}`;
        const operation = creationRequests.get(id);
        if (replay?.decide(operation ? { ...operation, profileExists: records.has(id) } : null) === "replay") return id;
        await validate(context());
        records.set(id, { ...record, id });
        if (replay) creationRequests.set(id, { userId: record.userId, requestDigest: replay.requestDigest });
        return id;
      },
      async update(id, fields, validate, expectedRevision) {
        await validate?.(context());
        const record = records.get(id);
        if (!record) throw new Error("missing");
        const currentRevision = record.revision ?? 1;
        if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
          throw new Error(`O Perfil de anunciante mudou antes da operação. Revisão atual: ${currentRevision}.`);
        }
        records.set(id, { ...record, ...fields, revision: currentRevision + 1 });
      },
      async classify(id, decide) {
        const record = records.get(id) ?? null;
        const decision = await decide(record, context());
        if (record && decision) records.set(id, { ...record, ...decision, revision: (record.revision ?? 1) + 1 });
      },
      async getById(id) {
        return records.get(id) ?? null;
      },
      async getByUserId(userId) {
        return [...records.values()].filter(
          record => record.userId === userId,
        );
      },
      async getAll() {
        return [...records.values()].sort((a, b) => b.createdAt - a.createdAt);
      },
      async getByActivityArea(area) {
        return [...records.values()].filter(profile =>
          profile.activityAreas?.some(candidate =>
            candidate.categoryId === area.categoryId
            && candidate.subcategoryId === area.subcategoryId,
          ),
        );
      },
      async updateActivityAreas(id, update) {
        const record = records.get(id);
        if (!record) return;
        records.set(id, {
          ...record,
          activityAreas: update(record.activityAreas ?? []),
        });
      },
    },
  });
  return {
    profiles,
    seedRecord: (record: AdvertiserProfileData) => records.set(record.id, record),
    removeRecord: (id: string) => records.delete(id),
    identitiesCreated,
    referralsIgnored,
    setTime: (time: number) => {
      clock = time;
    },
    setActivityAreasAreActive: (isActive: boolean) => {
      activityAreasAreActive = isActive;
    },
  };
}
