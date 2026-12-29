import { reportedContent, type ContentReportNotice, type ContentReportStore, type StoredContentReport } from "../contentReport";
import type { ModerationAudit, ModerationNotice, ModerationResult, ModerationTarget } from "../moderation";

export const ad = { kind: "ad" as const, id: "bike" };
export const reader = { uid: "reader", emailVerified: true };

export function contentReportFixture() {
  const state = {
    target: { title: "Bicicleta", ownerId: "owner", personal: false, areas: [] } as ModerationTarget | null,
    reports: [] as StoredContentReport[], notices: [] as ContentReportNotice[], audits: [] as ModerationAudit[], ownerNotices: [] as ModerationNotice[],
    hides: [] as string[], admitted: [] as (string | undefined)[], at: 0, restoredAt: undefined as number | undefined,
    photos: ["front"], restoredPhotos: ["front"],
  };
  const store: ContentReportStore = {
    async submit(_ref, id, create) {
      const stored = state.reports.find(report => report.id === id);
      if (!stored) state.reports.push({ ...create(state.target), id });
      return stored ?? null;
    },
    restorations: async (_ref, since) => (state.restoredAt !== undefined && state.restoredAt >= since ? [state.restoredPhotos] : []),
    photos: async () => state.photos,
    ofTarget: async ({ id }) => state.reports.filter(report => report.targetId === id),
    countOpen: async () => state.reports.filter(report => !report.closed).length,
    open: async () => state.reports.filter(report => !report.closed).map(report => ({ report, ...reportedContent(state.target) })),
    closeBatches: async (_ref, ids) => Array.from({ length: Math.ceil(ids.length / 2) }, (_, index) => ids.slice(index * 2, index * 2 + 2)),
    async close(_ref, ids, decide) {
      const { reports, moderation, audit } = decide(state.target, state.reports.filter(report => ids.includes(report.id)));
      state.reports = state.reports.map(report => reports.find(({ id }) => id === report.id) ?? report);
      if (moderation) state.target!.moderation = moderation;
      if (audit) state.audits.push(audit);
      return audit ? `audit-${state.audits.length}` : null;
    },
  };
  return { state, dependencies: {
    store, now: () => ++state.at, released: async () => true,
    admit: async (accountId?: string) => {
      state.admitted.push(accountId);
      return true;
    },
    hide: async ({ kind, id }: { kind: "business" | "ad"; id: string }): Promise<ModerationResult> => {
      state.hides.push(id);
      return { kind, id, changed: true, hidden: true, areas: [], ads: [id] };
    },
    accounts: async (ids: string[]) => new Map(ids.map(id => [id, { email: `${id}@example.com` }])),
    notifyOwner: async (notices: ModerationNotice[]) => void state.ownerNotices.push(...notices),
    notify: async (notices: ContentReportNotice[]) => void state.notices.push(...notices),
  } };
}
