import type { ContentReportNotice, ContentReportStore, StoredContentReport } from "../contentReport";
import type { ModerationAudit, ModerationResult, ModerationTarget } from "../moderation";

export const ad = { kind: "ad" as const, id: "bike" };
export const reader = { uid: "reader", emailVerified: true };

export function contentReportFixture() {
  const state = {
    target: { title: "Bicicleta", ownerId: "owner", personal: false, areas: [] } as ModerationTarget | null,
    reports: [] as StoredContentReport[], notices: [] as ContentReportNotice[], audits: [] as ModerationAudit[],
    hides: [] as string[], admitted: [] as (string | undefined)[], at: 0,
  };
  const store: ContentReportStore = {
    submit: async (_ref, create) => void state.reports.push({ ...create(state.target), id: String(state.reports.length + 1) }),
    ofTarget: async ({ id }) => state.reports.filter(report => report.targetId === id),
    open: async () => state.reports.filter(report => !report.closed).map(report => ({ report, state: "visible" as const })),
    async close(_ref, ids, decide) {
      const { reports, audit } = decide(state.target, state.reports.filter(report => ids.includes(report.id)));
      state.reports = state.reports.map(report => reports.find(({ id }) => id === report.id) ?? report);
      state.audits.push(audit);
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
    notify: async (notices: ContentReportNotice[]) => void state.notices.push(...notices),
  } };
}
