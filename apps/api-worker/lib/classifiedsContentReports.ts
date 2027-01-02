import { reportedContentState, createContentReports, type ContentReportNotice } from "@tudomacae/advertiser-identity/contentReport";
import { createDuePhotoRemoval, createPhotoRestoration } from "@tudomacae/advertiser-identity/contentReportPhotos";
import { ModerationError, moderationTargetSchema, type ModerationNotice } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsReadOperation, ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { z } from "zod";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import type { ModerationAccounts, PurgeCachedPhotos } from "./classifiedsModeration";
import { contentReportMails } from "./contentReportMail";
import { recordNoticeFailures } from "./db/classifiedsAdministratorDigest";
import { createClassifiedsContentReportStore } from "./db/classifiedsContentReports";
import { readModerationTarget } from "./db/classifiedsModeration";
import type { OfferingRelease } from "./db/classifiedsPreservedContent";
import { createNoticeDelivery, operationWarning, type NoticeDeliveryDependencies } from "./noticeDelivery";

export interface ContentReportGates {
  /** The `content-reports` release decision; absent keeps new reports closed. */
  reportsReleased?: () => Promise<boolean>;
  /** Spends one anonymous report of the request's network; absent keeps anonymous reports closed. */
  admitReport?: () => Promise<boolean>;
  /** Whether the form's token shows a person; absent keeps new reports closed. */
  humanReporter?: (token: string | undefined) => Promise<boolean>;
}
const challenged = z.object({ challengeToken: z.string().max(2048).optional() });

type Dependencies = ContentReportGates & NoticeDeliveryDependencies & {
  persistence: ClassifiedsPersistence; now(): number; offeringFlag?: OfferingRelease | undefined;
  administratorEmails?: (() => Promise<string[]>) | undefined; moderationAccounts?: ModerationAccounts | undefined;
  /** An identified intimate report may remove photos, which only a released moderation can put back. */
  moderationReleased?: (() => Promise<boolean>) | undefined;
  notifyOwner: (notices: ModerationNotice[]) => Promise<void>;
  purgeCachedPhotos?: PurgeCachedPhotos | undefined;
};

type ScheduledDependencies = NoticeDeliveryDependencies & Pick<Dependencies, "persistence" | "now" | "offeringFlag" | "notifyOwner" | "purgeCachedPhotos">;

/** The origin already refuses a removed photo; this clears what the CDN still holds, and reports what it could not. */
function purging(dependencies: Pick<Dependencies, "purgeCachedPhotos"> & NoticeDeliveryDependencies) {
  const warn = operationWarning(dependencies);
  return async (photos: string[]) => {
    const causes = await (dependencies.purgeCachedPhotos?.(photos) ?? Promise.resolve([])).catch((error: unknown) => [error instanceof Error ? error.name : "unknown"]);
    if (causes.length > 0) warn("content_report_photo_purge_failed", { causeCode: [...new Set(causes)].sort().join(",") });
    return causes;
  };
}

const offeringRelease = (flag: OfferingRelease | undefined): OfferingRelease => async id => await flag?.(id) ?? "unavailable";

/** The scheduled run: takes off the site what identified intimate reports marked and nobody decided in time. Resolves with how many photos. */
export function removeDueReportedPhotos(dependencies: ScheduledDependencies) {
  const store = createClassifiedsContentReportStore(dependencies.persistence, offeringRelease(dependencies.offeringFlag));
  return createDuePhotoRemoval({ store, now: dependencies.now, notifyOwner: dependencies.notifyOwner, purge: purging(dependencies) })();
}

export function createClassifiedsContentReports(dependencies: Dependencies) {
  const { persistence, now } = dependencies;
  const accounts = async (ids: string[]) => await dependencies.moderationAccounts?.find(ids) ?? new Map<string, { email: string }>();
  const notify = createNoticeDelivery<ContentReportNotice>(dependencies, {
    event: "content_report_notice",
    mails: contentReportMails,
    recipients(notices) {
      const reporters = [...new Set(notices.flatMap(notice => notice.event === "urgent" ? [] : [notice.accountId]))];
      const administrators = notices.some(({ event }) => event === "urgent") ? dependencies.administratorEmails?.() : undefined;
      const found = reporters.length > 0 ? accounts(reporters) : undefined;
      return async (notice) => {
        if (notice.event === "urgent") return await administrators ?? [];
        const email = (await found)?.get(notice.accountId)?.email;
        if (!email) throw Object.assign(new Error("Reporter has no reachable address"), { name: "ReporterUnreachable" });
        return [email];
      };
    },
    /** The digest says that a notice is missing, never whose. */
    record: notices => recordNoticeFailures(persistence, notices.map(({ kind, id, title, event }) => ({ reported: { kind, id, title }, ...(event === "urgent" ? { audience: "administrators" as const } : { audience: "reporter" as const, moment: event }), at: now() })), () => crypto.randomUUID()),
  });
  const store = createClassifiedsContentReportStore(persistence, offeringRelease(dependencies.offeringFlag));
  const restorePhotos = createPhotoRestoration({ store, now, notifyOwner: dependencies.notifyOwner });
  const released = async () => {
    const [reports, moderation] = await Promise.all([dependencies.reportsReleased?.(), dependencies.moderationReleased?.()]);
    return reports === true && moderation === true;
  };
  const reports = createContentReports({
    store, now, accounts, notify, released, notifyOwner: dependencies.notifyOwner, purge: purging(dependencies),
    // Without a limiter nothing holds back anonymous abuse, so the anonymous form stays closed.
    admit: async () => await dependencies.admitReport?.() === true,
  });
  /** What the public finds of the content and may mark, never a photo of what is off its pages. */
  async function offered(ref: Parameters<typeof store.reportablePhotos>[0]) {
    const content = await readModerationTarget(ref, persistence);
    if (!content || content.target.personal || reportedContentState(content.target) !== "visible") return [];
    const [photos, off] = await Promise.all([store.reportablePhotos(ref), store.withheld(ref)]);
    return photos.filter(photo => !off.includes(photo));
  }
  /** A stored report or decision must reach its notices even when the web client stops waiting for the answer. */
  function outliveRequest<Result>(work: Promise<Result>) {
    dependencies.waitUntil?.(work.catch(() => undefined));
    return work;
  }
  /** Refuses a robot before anything is read or stored. */
  async function fromPerson(input: unknown) {
    if (await dependencies.humanReporter?.(challenged.safeParse(input).data?.challengeToken) !== true) throw new ModerationError("challenge");
  }
  return {
    /** Reads for an administrator; `authorize` throws for anyone else. */
    reads: (authorize: () => unknown): Partial<Record<ClassifiedsReadOperation, (input: unknown) => unknown>> => ({
      /** What the report form offers to mark: public photos only, so anyone may read them. */
      "reports.photos": async input => await released() ? offered(moderationTargetSchema.parse(input)) : [],
      "reports.withheld": (input) => {
        authorize();
        return store.withheld(moderationTargetSchema.parse(input));
      },
      "reports.open": () => {
        authorize();
        return reports.listOpen();
      },
      "reports.count": () => {
        authorize();
        return reports.countOpen();
      },
    }),
    async submitAnonymous(input: unknown) {
      await fromPerson(input);
      return outliveRequest(reports.submitAnonymous(input));
    },
    async write(operation: ClassifiedsWriteOperation, input: unknown, actor: ClassifiedsActor) {
      if (operation === "reports.submitIdentified") {
        await fromPerson(input);
        return outliveRequest(reports.submitIdentified(actor, input));
      }
      if (operation === "reports.close") return outliveRequest(reports.close(actor, input));
      if (operation === "reports.restorePhotos") return outliveRequest(restorePhotos(actor, input));
    },
  };
}
