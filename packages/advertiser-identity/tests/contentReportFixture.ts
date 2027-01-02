import { reportedContent, type ContentReportNotice, type ContentReportStore, type StoredContentReport } from "../contentReport";
import type { ModerationAudit, ModerationNotice, ModerationTarget } from "../moderation";

export const ad = { kind: "ad" as const, id: "bike" };
export const reader = { uid: "reader", emailVerified: true };
export const minute = 60 * 1000;

export function contentReportFixture() {
  const state = {
    target: { title: "Bicicleta", ownerId: "owner", personal: false, areas: [] } as ModerationTarget | null,
    reports: [] as StoredContentReport[], notices: [] as ContentReportNotice[], audits: [] as ModerationAudit[], ownerNotices: [] as ModerationNotice[],
    purged: [] as string[], causes: [] as string[], admissions: 0, at: 0,
    photos: ["front", "back"], withheld: [] as string[], restored: [] as { photos: string[]; at: number }[],
  };
  const change = (remove: string[], show: string[]) => {
    state.withheld = [...new Set([...state.withheld, ...remove])].filter(photo => !show.includes(photo));
  };
  const audited = (audit: ModerationAudit) => `audit-${state.audits.push(audit)}`;
  const replace = (report: StoredContentReport) => {
    state.reports = state.reports.map(stored => (stored.id === report.id ? report : stored));
  };
  const store: ContentReportStore = {
    async submit(_ref, id, create) {
      const stored = state.reports.find(report => report.id === id);
      if (!stored) state.reports.push({ ...create(state.target), id });
      return stored ?? null;
    },
    reportingSince: async accountId => state.reports.find(report => report.reporter?.accountId === accountId && report.category === "intimate")?.createdAt,
    keptPhotos: async accountId => state.reports.filter(report => report.reporter?.accountId === accountId && report.category === "intimate").flatMap(report => report.closed?.kept ?? []),
    restoredPhotos: async since => state.restored.filter(({ at }) => at >= since).flatMap(({ photos }) => photos),
    photos: async () => state.photos,
    reportablePhotos: async () => state.photos,
    withheld: async () => state.withheld,
    ofTarget: async ({ id }) => state.reports.filter(report => report.targetId === id),
    queuePurge: async () => {},
    purgeDone: async () => {},
    queuedPurges: async () => [],
    openReports: async () => state.reports.filter(report => !report.closed),
    countOpen: async () => state.reports.filter(report => !report.closed).length,
    open: async () => state.reports.filter(report => !report.closed).map(report => ({ report, ...reportedContent(state.target), withheld: state.withheld })),
    async withhold(reportId, choose, audit, at) {
      const report = state.reports.find(({ id }) => id === reportId)!;
      if (report.closed || report.withheldAt !== undefined) return null;
      const photos = await choose(store, state.withheld);
      if (photos.length === 0) return null;
      change(photos, []);
      replace({ ...report, withheldAt: at });
      const about = { kind: report.targetKind, id: report.targetId };
      return { about, target: state.target!, photos, auditId: audited(audit(about, state.target!, photos)) };
    },
    // One commit fits every photo here.
    async withholdPending() {},
    async markPurged(reportId, at) {
      replace({ ...state.reports.find(({ id }) => id === reportId)!, purgedAt: at });
    },
    async show(_ref, photos, audit) {
      const shown = photos.filter(photo => state.withheld.includes(photo));
      if (shown.length === 0) return null;
      change([], shown);
      state.restored.push({ photos: shown, at: state.at });
      return { target: state.target!, auditId: audited(audit(state.target!, shown)) };
    },
    closeBatches: async ({ id }, ids) => ({
      batches: Array.from({ length: Math.ceil(ids.length / 2) }, (_, index) => ids.slice(index * 2, index * 2 + 2)),
      reports: state.reports.filter(report => report.targetId === id),
    }),
    async close(_ref, ids, decide) {
      const { reports, remove, show, audit } = decide(state.target, state.reports.filter(report => ids.includes(report.id)));
      reports.forEach(replace);
      change(remove, show);
      return audit ? audited(audit) : null;
    },
  };
  return { state, dependencies: {
    store, now: () => ++state.at, released: async () => true,
    admit: async () => ++state.admissions > 0,
    accounts: async (ids: string[]) => new Map(ids.map(id => [id, { email: `${id}@example.com` }])),
    notifyOwner: async (notices: ModerationNotice[]) => void state.ownerNotices.push(...notices),
    notify: async (notices: ContentReportNotice[]) => void state.notices.push(...notices),
    purge: async (photos: string[]) => {
      state.purged.push(...photos);
      return state.causes;
    },
  } };
}
