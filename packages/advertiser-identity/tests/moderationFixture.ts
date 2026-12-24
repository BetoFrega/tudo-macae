import type { ModerationAudit, ModerationNotice, ModerationStore, ModerationTarget } from "../moderation";

export function moderationFixture(target: Partial<ModerationTarget> = {}) {
  const state = {
    target: { title: "Oficina", personal: false, ownerId: "owner", profileId: "oficina", areas: [], ...target } as ModerationTarget | null,
    audits: [] as ModerationAudit[], notices: [] as ModerationNotice[], cleared: [] as string[],
  };
  const store: ModerationStore = {
    async change(_ref, decide) {
      const change = decide(state.target);
      if (!change || !state.target) return null;
      const { moderation: _previous, ...rest } = state.target;
      state.target = { ...rest, ...(change.moderation ? { moderation: change.moderation } : {}) };
      state.audits.push(change.audit);
      return `audit-${state.audits.length}`;
    },
    adsOf: async () => ["ad-1", "ad-2"],
  };
  return { state, dependencies: { store, now: () => 10, released: async () => true, notify: async (notices: ModerationNotice[]) => void state.notices.push(...notices),
    clearPhotos: async ({ id }: { id: string }) => void state.cleared.push(id) } };
}
export const admin = { uid: "admin", admin: true };
export const owner = { uid: "owner", admin: false };
export const golpe = { rule: "misleading" as const, reason: "Golpe" };
export const business = { kind: "business" as const, id: "oficina" };
