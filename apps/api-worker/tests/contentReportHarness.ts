import { createClassifiedsCapabilities, createClassifiedsPersistence } from "../classifieds";
import { removeDueReportedPhotos } from "../lib/classifiedsContentReports";
import { createModerationNotifier } from "../lib/classifiedsModeration";
import { now, adminActor, classifiedsDatabase } from "./classifiedsRuntimeHarness";

export const reader = { ...adminActor, uid: "reader", admin: false, editor: false, emailVerified: true };
export const accounts = new Map([["owner", { email: "dono@example.com" }], ["reader", { email: "leitora@example.com" }]]);
export const content = { kind: "business" as const, id: "profile" };
export const day = 24 * 60 * 60 * 1000;

export async function compose(gates: { persistence?: ReturnType<typeof createClassifiedsPersistence>; moderationReleased?: () => Promise<boolean>; reportsReleased?: () => Promise<boolean>; admitReport?: () => Promise<boolean>; humanReporter?: () => Promise<boolean>; purgeCachedPhotos?: (paths: string[]) => Promise<string[]>; waitUntil?: (work: Promise<unknown>) => void; offeringFlag?: () => Promise<"enabled" | "disabled" | "unavailable"> } = { reportsReleased: async () => true, admitReport: async () => true }) {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const mails: { to: string; subject: string; text: string }[] = [];
  const lookups: string[][] = [];
  const moderationAccounts = { find: async (ids: string[]) => {
    lookups.push(ids);
    return new Map([...accounts].filter(([id]) => ids.includes(id)));
  }, roleChanges: { read: async () => ({ items: [], more: false }) } };
  /** The scheduled run, `minutes` after every report of these tests. */
  const runAfter = (minutes: number) => {
    const delivery = { persistence, now: () => now + minutes * 60_000, correlationId: crypto.randomUUID(), purgeCachedPhotos: gates.purgeCachedPhotos, sendMail: async (mail: (typeof mails)[number]) => void mails.push(mail), publicOrigin: "https://tudomacae.test", moderationAccounts, administratorEmails: async () => [] };
    return removeDueReportedPhotos({ ...delivery, notifyOwner: createModerationNotifier(delivery) });
  };
  const as = (actor?: typeof reader) => createClassifiedsCapabilities({ persistence, ...(actor ? { actor } : {}), correlationId: crypto.randomUUID(), now: () => now, offeringFlag: async () => "enabled" as const,
    sendMail: async mail => void mails.push(mail), publicOrigin: "https://tudomacae.test", administratorEmails: async () => ["admin@example.com"], moderationReleased: async () => true, humanReporter: async () => true, ...gates,
    moderationAccounts });
  return { persistence, mails, lookups, runAfter, as, visitor: as(), reader: as(reader), admin: as({ ...adminActor, emailVerified: true }) };
}
export type Queue = { id: string; state: string; reports: { id: string; reporter?: unknown }[] }[];
